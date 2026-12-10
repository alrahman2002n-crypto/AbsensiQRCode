import React, { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { Calendar, Download, FileSpreadsheet, Printer, RefreshCw } from 'lucide-react';
import { apiFetch, notifySuccess } from '../api';
import type { AbsensiRecord, Guru, Kelas, MataPelajaran, Pengaturan, RekapBulanan, Siswa } from '../types';

const REPORT_TYPES = [
  { id: 'harian', label: '1. Laporan Absensi Harian' },
  { id: 'persiswa', label: '2. Laporan Absensi per Siswa' },
  { id: 'perkelas', label: '3. Laporan Absensi per Kelas' },
  { id: 'permapel', label: '4. Laporan Absensi per Mata Pelajaran' },
  { id: 'perguru', label: '5. Laporan Absensi per Guru' },
  { id: 'terlambat', label: '6. Laporan Keterlambatan' },
  { id: 'belumpulang', label: '7. Laporan Belum Absen Pulang' },
  { id: 'bulanan', label: '8. Rekapitulasi Kehadiran Bulanan' },
  { id: 'semester', label: '9. Rekapitulasi Kehadiran Semester' },
  { id: 'persentase', label: '10. Persentase Kehadiran Setiap Siswa' },
];

export const ReportsView: React.FC<{ mode: 'history' | 'reports' }> = ({ mode }) => {
  const [reportType, setReportType] = useState('harian');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [kelas, setKelas] = useState('');
  const [mapel, setMapel] = useState('');
  const [guru, setGuru] = useState('');
  const [siswaId, setSiswaId] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [records, setRecords] = useState<AbsensiRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [recapRows, setRecapRows] = useState<RekapBulanan[]>([]);
  const [settings, setSettings] = useState<Pengaturan | null>(null);
  const [kelasList, setKelasList] = useState<Kelas[]>([]);
  const [mapelList, setMapelList] = useState<MataPelajaran[]>([]);
  const [guruList, setGuruList] = useState<Guru[]>([]);
  const [siswaList, setSiswaList] = useState<Siswa[]>([]);

  useEffect(() => {
    Promise.all([
      apiFetch<{ success: boolean; settings: Pengaturan; kelas: Kelas[]; mapel: MataPelajaran[]; guru: Guru[] }>('/api/master'),
      apiFetch<{ success: boolean; rows: Siswa[] }>('/api/students?pageSize=500'),
    ]).then(([m, s]) => {
      if (m.success) {
        setSettings(m.settings);
        setKelasList(m.kelas);
        setMapelList(m.mapel);
        setGuruList(m.guru);
      }
      if (s.success) setSiswaList(s.rows);
    });
  }, []);

  const fetchHistory = async () => {
    let effectiveStatus = status;
    if (mode === 'reports') {
      if (reportType === 'terlambat') effectiveStatus = 'Terlambat';
      else if (reportType === 'belumpulang') effectiveStatus = 'Hadir Tidak Lengkap';
    }

    const qs = new URLSearchParams({
      startDate: reportType === 'bulanan' ? `${month}-01` : startDate,
      endDate: reportType === 'bulanan' ? `${month}-31` : endDate,
      kelas,
      mapel,
      guru,
      siswaId,
      status: effectiveStatus,
      search,
      page: String(page),
      pageSize: mode === 'reports' ? '500' : '15',
    });

    const res = await apiFetch<{ success: boolean; total: number; rows: AbsensiRecord[] }>(`/api/attendance/history?${qs.toString()}`);
    if (res.success) {
      setRecords(res.rows);
      setTotal(res.total);
    }
  };

  const generateRecapNow = async () => {
    const res = await apiFetch<{ success: boolean; rows: RekapBulanan[] }>('/api/recap/monthly', {
      method: 'POST',
      body: JSON.stringify({ month }),
    });
    if (res.success) {
      setRecapRows(res.rows);
      await notifySuccess('Rekap Bulanan Diperbarui', `Rekapitulasi kehadiran bulan ${month} berhasil dihitung.`);
    }
  };

  useEffect(() => {
    fetchHistory();
    if (reportType === 'bulanan' || reportType === 'persentase' || reportType === 'semester') {
      apiFetch<{ success: boolean; rows: RekapBulanan[] }>(`/api/recap/monthly?month=${encodeURIComponent(month)}`).then((r) => {
        if (r.success && r.rows.length > 0) setRecapRows(r.rows);
        else generateRecapSilently();
      });
    }
  }, [mode, reportType, startDate, endDate, month, kelas, mapel, guru, siswaId, status, search, page]);

  const generateRecapSilently = async () => {
    const res = await apiFetch<{ success: boolean; rows: RekapBulanan[] }>('/api/recap/monthly', {
      method: 'POST',
      body: JSON.stringify({ month }),
    });
    if (res.success) setRecapRows(res.rows);
  };

  const exportToExcel = () => {
    const isSummaryMode = mode === 'reports' && (reportType === 'bulanan' || reportType === 'persentase' || reportType === 'semester');
    const dataToExport = isSummaryMode ? recapRows : records;
    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, isSummaryMode ? 'Rekap Kehadiran' : 'Detail Absensi');
    XLSX.writeFile(wb, `Laporan_Absensi_${reportType}_${month}.xlsx`);
  };

  const isSummaryView = mode === 'reports' && (reportType === 'bulanan' || reportType === 'persentase' || reportType === 'semester');

  return (
    <div className="space-y-6">
      {/* Filter Controls (hidden when printing) */}
      <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {mode === 'history' ? 'Riwayat Absensi Pelajaran' : 'Laporan & Rekapitulasi Kehadiran'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Filter data sesuai tanggal, kelas, mapel, guru, atau ekspor ke Excel dan PDF ber-kop sekolah.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isSummaryView && (
              <button
                onClick={generateRecapNow}
                className="px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Hitung Ulang Rekap Bulanan
              </button>
            )}
            <button
              onClick={exportToExcel}
              className="px-3.5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Ekspor Excel (.xlsx)
            </button>
            <button
              onClick={() => window.print()}
              className="px-3.5 py-2 text-xs font-semibold bg-[#0F294A] hover:bg-slate-800 text-white rounded-lg flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" /> Cetak / Download PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          {mode === 'reports' && (
            <div>
              <label className="block text-slate-500 mb-1">Jenis Laporan</label>
              <select
                value={reportType}
                onChange={(e) => setReportType(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {REPORT_TYPES.map((rt) => (
                  <option key={rt.id} value={rt.id}>{rt.label}</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-slate-500 mb-1">Dari Tanggal</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Sampai Tanggal</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Bulan (Rekap)</label>
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-full pl-8 pr-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg" />
            </div>
          </div>

          <div>
            <label className="block text-slate-500 mb-1">Kelas</label>
            <select value={kelas} onChange={(e) => setKelas(e.target.value)} className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg">
              <option value="">Semua Kelas</option>
              {kelasList.map((k) => <option key={k.idKelas} value={k.namaKelas}>{k.namaKelas}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Mata Pelajaran</label>
            <select value={mapel} onChange={(e) => setMapel(e.target.value)} className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg">
              <option value="">Semua Mapel</option>
              {mapelList.map((m) => <option key={m.idMapel} value={m.namaMapel}>{m.namaMapel}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Guru</label>
            <select value={guru} onChange={(e) => setGuru(e.target.value)} className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg">
              <option value="">Semua Guru</option>
              {guruList.map((g) => <option key={g.idGuru} value={g.namaGuru}>{g.namaGuru}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-slate-500 mb-1">Siswa / Cari</label>
            <select value={siswaId} onChange={(e) => setSiswaId(e.target.value)} className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg">
              <option value="">Semua Siswa</option>
              {siswaList.map((s) => <option key={s.idSiswa} value={s.idSiswa}>{s.namaSiswa} ({s.kelas})</option>)}
            </select>
          </div>
        </div>
      </div>

      {/* Printable A4 Sheet with Kop Sekolah & Signature */}
      <div className="print-a4-report bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
        {/* Kop Surat */}
        <div className="border-b-2 border-slate-900 dark:border-slate-600 pb-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <img
              src={settings?.logoSekolah || '/src/assets/images/school_crest_logo_1796808595024.jpg'}
              alt="Logo Sekolah"
              className="w-14 h-14 object-contain bg-white rounded p-0.5 border border-slate-200"
              referrerPolicy="no-referrer"
            />
            <div>
              <h3 className="font-display text-lg font-bold uppercase tracking-wide text-slate-900 dark:text-white">
                {settings?.namaSekolah || 'SMP Negeri 1 Nusantara'}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">{settings?.alamat}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                NPSN: {settings?.npsn} · Tahun Pelajaran {settings?.tahunPelajaran} · Semester {settings?.semester}
              </p>
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs font-bold text-[#0F294A] dark:text-emerald-400 uppercase">
              {mode === 'history' ? 'Riwayat Absensi Siswa' : REPORT_TYPES.find((r) => r.id === reportType)?.label}
            </div>
            <div className="text-[11px] text-slate-500 font-mono mt-0.5">
              Tanggal Cetak: {new Date().toLocaleDateString('id-ID')}
            </div>
          </div>
        </div>

        {/* Table */}
        {isSummaryView ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                  <th className="p-2.5 text-left border border-slate-200 dark:border-slate-700">NIS</th>
                  <th className="p-2.5 text-left border border-slate-200 dark:border-slate-700">Nama Siswa</th>
                  <th className="p-2.5 text-left border border-slate-200 dark:border-slate-700">Kelas</th>
                  <th className="p-2.5 text-right border border-slate-200 dark:border-slate-700">Total Sesi</th>
                  <th className="p-2.5 text-right border border-slate-200 dark:border-slate-700">Hadir Lengkap</th>
                  <th className="p-2.5 text-right border border-slate-200 dark:border-slate-700">Terlambat</th>
                  <th className="p-2.5 text-right border border-slate-200 dark:border-slate-700">Tdk Lengkap</th>
                  <th className="p-2.5 text-right border border-slate-200 dark:border-slate-700">Izin/Sakit</th>
                  <th className="p-2.5 text-right border border-slate-200 dark:border-slate-700">Tidak Hadir</th>
                  <th className="p-2.5 text-right border border-slate-200 dark:border-slate-700">% Hadir</th>
                </tr>
              </thead>
              <tbody>
                {recapRows.map((r) => (
                  <tr key={r.idRekap}>
                    <td className="p-2 font-mono border border-slate-200 dark:border-slate-700">{r.nis}</td>
                    <td className="p-2 font-medium border border-slate-200 dark:border-slate-700">{r.namaSiswa}</td>
                    <td className="p-2 border border-slate-200 dark:border-slate-700">{r.namaKelas}</td>
                    <td className="p-2 text-right font-mono tabular-nums border border-slate-200 dark:border-slate-700">{r.totalSesi}</td>
                    <td className="p-2 text-right font-mono tabular-nums border border-slate-200 dark:border-slate-700">{r.hadirLengkap}</td>
                    <td className="p-2 text-right font-mono tabular-nums border border-slate-200 dark:border-slate-700">{r.terlambat}</td>
                    <td className="p-2 text-right font-mono tabular-nums border border-slate-200 dark:border-slate-700">{r.hadirTidakLengkap}</td>
                    <td className="p-2 text-right font-mono tabular-nums border border-slate-200 dark:border-slate-700">{r.izin + r.sakit}</td>
                    <td className="p-2 text-right font-mono tabular-nums border border-slate-200 dark:border-slate-700">{r.tidakHadir}</td>
                    <td className="p-2 text-right font-mono font-bold tabular-nums border border-slate-200 dark:border-slate-700 text-emerald-700 dark:text-emerald-400">
                      {r.persentaseKehadiran}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                  <th className="p-2 text-left border border-slate-200 dark:border-slate-700">Tanggal</th>
                  <th className="p-2 text-left border border-slate-200 dark:border-slate-700">NIS</th>
                  <th className="p-2 text-left border border-slate-200 dark:border-slate-700">Nama Siswa</th>
                  <th className="p-2 text-left border border-slate-200 dark:border-slate-700">Kelas · Mapel</th>
                  <th className="p-2 text-left border border-slate-200 dark:border-slate-700">Absensi Masuk</th>
                  <th className="p-2 text-left border border-slate-200 dark:border-slate-700">Absensi Pulang</th>
                  <th className="p-2 text-left border border-slate-200 dark:border-slate-700">Status Akhir</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.idAbsensi}>
                    <td className="p-2 font-mono tabular-nums border border-slate-200 dark:border-slate-700">{r.tanggal}</td>
                    <td className="p-2 font-mono tabular-nums border border-slate-200 dark:border-slate-700">{r.nis}</td>
                    <td className="p-2 font-medium border border-slate-200 dark:border-slate-700">{r.namaSiswa}</td>
                    <td className="p-2 border border-slate-200 dark:border-slate-700">{r.namaKelas} · {r.mataPelajaran}</td>
                    <td className="p-2 font-mono border border-slate-200 dark:border-slate-700">{r.waktuScanMasuk} ({r.statusMasuk})</td>
                    <td className="p-2 font-mono border border-slate-200 dark:border-slate-700">{r.waktuScanPulang} ({r.statusPulang})</td>
                    <td className="p-2 font-semibold border border-slate-200 dark:border-slate-700">{r.statusAkhir}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {mode === 'history' && (
          <div className="no-print flex items-center justify-between text-xs text-slate-500">
            <span>Menampilkan {records.length} dari {total} record · Halaman {page}</span>
            <div className="flex gap-2">
              <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 border rounded disabled:opacity-40">Prev</button>
              <button disabled={page * 15 >= total} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 border rounded disabled:opacity-40">Next</button>
            </div>
          </div>
        )}

        {/* Signature Block */}
        <div className="pt-6 flex justify-end">
          <div className="text-xs text-center w-64 space-y-14">
            <div>
              <div>Mengetahui,</div>
              <div>Kepala Sekolah</div>
            </div>
            <div>
              <div className="font-bold underline">{settings?.kepalaSekolah || 'Drs. H. Ahmad Fauzi, M.Pd.'}</div>
              <div className="text-[11px] text-slate-500">NPSN {settings?.npsn}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
