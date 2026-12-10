import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx';
import { Download, Eye, Plus, QrCode, RefreshCw, Search, Trash2, Upload } from 'lucide-react';
import { apiFetch, notifyError, notifySuccess } from '../api';
import type { Guru, JadwalPelajaran, Kelas, MataPelajaran, Siswa } from '../types';

export type MasterTab = 'siswa' | 'guru' | 'kelas' | 'mapel' | 'jadwal';

interface MasterDataViewProps {
  activeTab: MasterTab;
  readOnly?: boolean;
}

export const MasterDataView: React.FC<MasterDataViewProps> = ({ activeTab, readOnly = false }) => {
  const [students, setStudents] = useState<Siswa[]>([]);
  const [totalStudents, setTotalStudents] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filterKelas, setFilterKelas] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  const [guru, setGuru] = useState<Guru[]>([]);
  const [kelas, setKelas] = useState<Kelas[]>([]);
  const [mapel, setMapel] = useState<MataPelajaran[]>([]);
  const [jadwal, setJadwal] = useState<JadwalPelajaran[]>([]);

  const loadMaster = async () => {
    const res = await apiFetch<{
      success: boolean;
      guru: Guru[];
      kelas: Kelas[];
      mapel: MataPelajaran[];
      jadwal: JadwalPelajaran[];
    }>('/api/master');
    if (res.success) {
      setGuru(res.guru);
      setKelas(res.kelas);
      setMapel(res.mapel);
      setJadwal(res.jadwal);
    }
  };

  const loadStudents = async (targetPage = page) => {
    const qs = new URLSearchParams({
      search,
      kelas: filterKelas,
      status: filterStatus,
      page: String(targetPage),
      pageSize: '10',
    });
    const res = await apiFetch<{ success: boolean; total: number; rows: Siswa[] }>(`/api/students?${qs.toString()}`);
    if (res.success) {
      setStudents(res.rows);
      setTotalStudents(res.total);
    }
  };

  useEffect(() => {
    loadMaster();
  }, []);

  useEffect(() => {
    if (activeTab === 'siswa') {
      loadStudents(page);
    }
  }, [activeTab, page, search, filterKelas, filterStatus]);

  // ==================== SISWA ACTIONS ====================
  const openStudentModal = async (edit?: Siswa) => {
    const kelasOpts = kelas
      .map((k) => `<option value="${k.namaKelas}" ${(edit?.kelas || '') === k.namaKelas ? 'selected' : ''}>${k.namaKelas}</option>`)
      .join('');

    const res = await Swal.fire({
      title: edit ? 'Ubah Data Siswa' : 'Tambah Siswa Baru',
      width: 560,
      html: `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;text-align:left;font-size:13px;">
          <div><label>NIS *</label><input id="sw-nis" class="swal2-input" style="width:100%;margin:4px 0;" value="${edit?.nis || ''}" /></div>
          <div><label>NISN</label><input id="sw-nisn" class="swal2-input" style="width:100%;margin:4px 0;" value="${edit?.nisn || ''}" /></div>
          <div style="grid-column:span 2;"><label>Nama Lengkap *</label><input id="sw-nama" class="swal2-input" style="width:100%;margin:4px 0;" value="${edit?.namaSiswa || ''}" /></div>
          <div><label>Jenis Kelamin</label><select id="sw-jk" class="swal2-select" style="width:100%;margin:4px 0;"><option value="L" ${edit?.jenisKelamin === 'L' ? 'selected' : ''}>Laki-laki</option><option value="P" ${edit?.jenisKelamin === 'P' ? 'selected' : ''}>Perempuan</option></select></div>
          <div><label>Kelas *</label><select id="sw-kelas" class="swal2-select" style="width:100%;margin:4px 0;">${kelasOpts}</select></div>
          <div><label>No. HP Orang Tua (WA)</label><input id="sw-hp" class="swal2-input" style="width:100%;margin:4px 0;" placeholder="62812..." value="${edit?.hpOrangTua || ''}" /></div>
          <div><label>Status</label><select id="sw-status" class="swal2-select" style="width:100%;margin:4px 0;"><option value="Aktif" ${edit?.statusSiswa === 'Aktif' ? 'selected' : ''}>Aktif</option><option value="Nonaktif" ${edit?.statusSiswa === 'Nonaktif' ? 'selected' : ''}>Nonaktif</option></select></div>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: 'Simpan',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#0F294A',
      preConfirm: () => ({
        idSiswa: edit?.idSiswa,
        nis: (document.getElementById('sw-nis') as HTMLInputElement).value.trim(),
        nisn: (document.getElementById('sw-nisn') as HTMLInputElement).value.trim(),
        namaSiswa: (document.getElementById('sw-nama') as HTMLInputElement).value.trim(),
        jenisKelamin: (document.getElementById('sw-jk') as HTMLSelectElement).value,
        kelas: (document.getElementById('sw-kelas') as HTMLSelectElement).value,
        hpOrangTua: (document.getElementById('sw-hp') as HTMLInputElement).value.trim(),
        statusSiswa: (document.getElementById('sw-status') as HTMLSelectElement).value,
      }),
    });

    if (res.isConfirmed && res.value) {
      const apiRes = await apiFetch<{ success: boolean; message?: string }>('/api/students', {
        method: 'POST',
        body: JSON.stringify(res.value),
      });
      if (apiRes.success) {
        await notifySuccess('Tersimpan', 'Data siswa beserta Token QR berhasil disimpan.');
        loadStudents(1);
      } else {
        await notifyError('Gagal', apiRes.message);
      }
    }
  };

  const showStudentDetailQr = async (s: Siswa) => {
    const qrDataUrl = await QRCode.toDataURL(s.tokenQr, { width: 200, margin: 1 });
    await Swal.fire({
      title: s.namaSiswa,
      html: `
        <div style="display:flex;flex-direction:column;align-items:center;gap:10px;font-size:13px;">
          <img src="${qrDataUrl}" alt="QR Code Siswa" style="width:180px;height:180px;border:1px solid #e2e8f0;padding:8px;border-radius:8px;background:#fff;" />
          <div style="font-family:monospace;font-size:12px;color:#0F294A;font-weight:700;">${s.tokenQr}</div>
          <div>NIS: <b>${s.nis}</b> · NISN: <b>${s.nisn || '-'}</b> · Kelas: <b>${s.kelas}</b></div>
          <div style="color:#64748b;">HP Orang Tua: ${s.hpOrangTua || '-'}</div>
        </div>
      `,
      confirmButtonColor: '#0F294A',
    });
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws);
    const res = await apiFetch<{ success: boolean; imported: number }>('/api/students/import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
    if (res.success) {
      await notifySuccess('Import Berhasil', `${res.imported} data siswa berhasil diimpor dan dibuatkan Token QR.`);
      loadStudents(1);
    }
    e.target.value = '';
  };

  const handleExportStudentsExcel = async () => {
    const res = await apiFetch<{ success: boolean; rows: Siswa[] }>('/api/students?pageSize=500');
    if (res.success) {
      const ws = XLSX.utils.json_to_sheet(res.rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Data Siswa');
      XLSX.writeFile(wb, 'Data_Siswa_AbsenQR.xlsx');
    }
  };

  // ==================== GURU / KELAS / MAPEL / JADWAL MODALS ====================
  const openGuruModal = async (edit?: Guru) => {
    const res = await Swal.fire({
      title: edit ? 'Ubah Data Guru' : 'Tambah Guru',
      html: `
        <div style="text-align:left;font-size:13px;">
          <label>NIP *</label><input id="g-nip" class="swal2-input" style="width:100%;margin:4px 0 10px;" value="${edit?.nip || ''}" />
          <label>Nama Guru *</label><input id="g-nama" class="swal2-input" style="width:100%;margin:4px 0 10px;" value="${edit?.namaGuru || ''}" />
          <label>Email</label><input id="g-email" class="swal2-input" style="width:100%;margin:4px 0 10px;" value="${edit?.email || ''}" />
          <label>Nomor HP</label><input id="g-hp" class="swal2-input" style="width:100%;margin:4px 0;" value="${edit?.nomorHp || ''}" />
        </div>
      `,
      showCancelButton: true,
      confirmButtonColor: '#0F294A',
      preConfirm: () => ({
        idGuru: edit?.idGuru,
        nip: (document.getElementById('g-nip') as HTMLInputElement).value.trim(),
        namaGuru: (document.getElementById('g-nama') as HTMLInputElement).value.trim(),
        email: (document.getElementById('g-email') as HTMLInputElement).value.trim(),
        nomorHp: (document.getElementById('g-hp') as HTMLInputElement).value.trim(),
      }),
    });
    if (res.isConfirmed && res.value) {
      const r = await apiFetch<{ success: boolean; message?: string }>('/api/teachers', {
        method: 'POST',
        body: JSON.stringify(res.value),
      });
      if (r.success) {
        await notifySuccess('Tersimpan', 'Data guru disimpan.');
        loadMaster();
      } else await notifyError('Gagal', r.message);
    }
  };

  const openKelasModal = async (edit?: Kelas) => {
    const guruOpts = guru
      .map((g) => `<option value="${g.namaGuru}" ${edit?.waliKelas === g.namaGuru ? 'selected' : ''}>${g.namaGuru}</option>`)
      .join('');
    const res = await Swal.fire({
      title: edit ? 'Ubah Kelas' : 'Tambah Kelas',
      html: `
        <div style="text-align:left;font-size:13px;">
          <label>Tingkat *</label><input id="k-tingkat" class="swal2-input" style="width:100%;margin:4px 0 10px;" placeholder="VII / VIII / IX" value="${edit?.tingkat || 'VII'}" />
          <label>Nama Kelas *</label><input id="k-nama" class="swal2-input" style="width:100%;margin:4px 0 10px;" placeholder="VII A" value="${edit?.namaKelas || ''}" />
          <label>Wali Kelas</label><select id="k-wali" class="swal2-select" style="width:100%;margin:4px 0;">${guruOpts}</select>
        </div>
      `,
      showCancelButton: true,
      confirmButtonColor: '#0F294A',
      preConfirm: () => ({
        idKelas: edit?.idKelas,
        tingkat: (document.getElementById('k-tingkat') as HTMLInputElement).value.trim(),
        namaKelas: (document.getElementById('k-nama') as HTMLInputElement).value.trim(),
        waliKelas: (document.getElementById('k-wali') as HTMLSelectElement).value,
      }),
    });
    if (res.isConfirmed && res.value) {
      const r = await apiFetch<{ success: boolean; message?: string }>('/api/classes', {
        method: 'POST',
        body: JSON.stringify(res.value),
      });
      if (r.success) {
        await notifySuccess('Tersimpan', 'Data kelas disimpan.');
        loadMaster();
      } else await notifyError('Gagal', r.message);
    }
  };

  const openMapelModal = async (edit?: MataPelajaran) => {
    const res = await Swal.fire({
      title: edit ? 'Ubah Mata Pelajaran' : 'Tambah Mata Pelajaran',
      html: `
        <div style="text-align:left;font-size:13px;">
          <label>Kode Mapel *</label><input id="m-kode" class="swal2-input" style="width:100%;margin:4px 0 10px;" placeholder="MTK" value="${edit?.kodeMapel || ''}" />
          <label>Nama Mata Pelajaran *</label><input id="m-nama" class="swal2-input" style="width:100%;margin:4px 0 10px;" value="${edit?.namaMapel || ''}" />
          <label>KKM</label><input id="m-kkm" type="number" class="swal2-input" style="width:100%;margin:4px 0;" value="${edit?.kkm || 75}" />
        </div>
      `,
      showCancelButton: true,
      confirmButtonColor: '#0F294A',
      preConfirm: () => ({
        idMapel: edit?.idMapel,
        kodeMapel: (document.getElementById('m-kode') as HTMLInputElement).value.trim(),
        namaMapel: (document.getElementById('m-nama') as HTMLInputElement).value.trim(),
        kkm: Number((document.getElementById('m-kkm') as HTMLInputElement).value || 75),
      }),
    });
    if (res.isConfirmed && res.value) {
      const r = await apiFetch<{ success: boolean; message?: string }>('/api/subjects', {
        method: 'POST',
        body: JSON.stringify(res.value),
      });
      if (r.success) {
        await notifySuccess('Tersimpan', 'Mata pelajaran disimpan.');
        loadMaster();
      } else await notifyError('Gagal', r.message);
    }
  };

  const openJadwalModal = async (edit?: JadwalPelajaran) => {
    const hariOpts = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
      .map((h) => `<option value="${h}" ${edit?.hari === h ? 'selected' : ''}>${h}</option>`)
      .join('');
    const kelasOpts = kelas
      .map((k) => `<option value="${k.idKelas}" ${edit?.idKelas === k.idKelas ? 'selected' : ''}>${k.namaKelas}</option>`)
      .join('');
    const mapelOpts = mapel
      .map((m) => `<option value="${m.idMapel}" ${edit?.idMapel === m.idMapel ? 'selected' : ''}>${m.namaMapel}</option>`)
      .join('');
    const guruOpts = guru
      .map((g) => `<option value="${g.idGuru}" ${edit?.idGuru === g.idGuru ? 'selected' : ''}>${g.namaGuru}</option>`)
      .join('');

    const res = await Swal.fire({
      title: edit ? 'Ubah Jadwal Pelajaran' : 'Tambah Jadwal Pelajaran',
      width: 560,
      html: `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;text-align:left;font-size:13px;">
          <div><label>Hari</label><select id="j-hari" class="swal2-select" style="width:100%;margin:4px 0;">${hariOpts}</select></div>
          <div><label>Kelas</label><select id="j-kelas" class="swal2-select" style="width:100%;margin:4px 0;">${kelasOpts}</select></div>
          <div><label>Mata Pelajaran</label><select id="j-mapel" class="swal2-select" style="width:100%;margin:4px 0;">${mapelOpts}</select></div>
          <div><label>Guru Pengampu</label><select id="j-guru" class="swal2-select" style="width:100%;margin:4px 0;">${guruOpts}</select></div>
          <div><label>Jam Mulai</label><input id="j-mulai" type="time" class="swal2-input" style="width:100%;margin:4px 0;" value="${edit?.jamMulai || '07:00'}" /></div>
          <div><label>Jam Selesai</label><input id="j-selesai" type="time" class="swal2-input" style="width:100%;margin:4px 0;" value="${edit?.jamSelesai || '09:00'}" /></div>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: 'Simpan & Validasi Bentrok',
      confirmButtonColor: '#0F294A',
      preConfirm: () => ({
        idJadwal: edit?.idJadwal,
        hari: (document.getElementById('j-hari') as HTMLSelectElement).value,
        idKelas: (document.getElementById('j-kelas') as HTMLSelectElement).value,
        idMapel: (document.getElementById('j-mapel') as HTMLSelectElement).value,
        idGuru: (document.getElementById('j-guru') as HTMLSelectElement).value,
        jamMulai: (document.getElementById('j-mulai') as HTMLInputElement).value,
        jamSelesai: (document.getElementById('j-selesai') as HTMLInputElement).value,
      }),
    });

    if (res.isConfirmed && res.value) {
      const apiRes = await apiFetch<{ success: boolean; message?: string }>('/api/schedules', {
        method: 'POST',
        body: JSON.stringify(res.value),
      });
      if (apiRes.success) {
        await notifySuccess('Jadwal Tersimpan', 'Tidak ditemukan bentrok guru maupun kelas.');
        loadMaster();
      } else {
        await notifyError('Jadwal Bentrok / Ditolak', apiRes.message);
      }
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      {activeTab === 'siswa' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Cari NIS / NISN / Nama..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <select
                value={filterKelas}
                onChange={(e) => {
                  setFilterKelas(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="">Semua Kelas</option>
                {kelas.map((k) => (
                  <option key={k.idKelas} value={k.namaKelas}>{k.namaKelas}</option>
                ))}
              </select>
              <select
                value={filterStatus}
                onChange={(e) => {
                  setFilterStatus(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="">Semua Status</option>
                <option value="Aktif">Aktif</option>
                <option value="Nonaktif">Nonaktif</option>
              </select>
            </div>

            {!readOnly && (
              <div className="flex flex-wrap gap-2">
                <label className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" /> Import Excel
                  <input type="file" accept=".xlsx,.xls,.csv" onChange={handleImportExcel} className="hidden" />
                </label>
                <button
                  onClick={handleExportStudentsExcel}
                  className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Export Excel
                </button>
                <button
                  onClick={async () => {
                    const r = await apiFetch<{ success: boolean; count: number }>('/api/students/regenerate-bulk', {
                      method: 'POST',
                      body: JSON.stringify({ forceAll: true }),
                    });
                    if (r.success) {
                      await notifySuccess('QR Massal Diperbarui', `${r.count} token QR siswa berhasil diperbarui.`);
                      loadStudents(page);
                    }
                  }}
                  className="px-3 py-2 text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-1.5"
                >
                  <QrCode className="w-3.5 h-3.5" /> Generate QR Massal
                </button>
                <button
                  onClick={() => openStudentModal()}
                  className="px-3.5 py-2 text-xs font-semibold bg-[#0F294A] hover:bg-slate-800 text-white rounded-lg flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Tambah Siswa
                </button>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2.5 px-3 text-left">NIS / NISN</th>
                  <th className="py-2.5 px-3 text-left">Nama Siswa</th>
                  <th className="py-2.5 px-3 text-left">Kelas</th>
                  <th className="py-2.5 px-3 text-left">HP Orang Tua</th>
                  <th className="py-2.5 px-3 text-left">Token QR</th>
                  <th className="py-2.5 px-3 text-left">Status</th>
                  <th className="py-2.5 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.idSiswa} className="border-b border-slate-100 dark:border-slate-800/70">
                    <td className="py-2.5 px-3 font-mono tabular-nums">
                      <div>{s.nis}</div>
                      <div className="text-[10px] text-slate-400">{s.nisn || '-'}</div>
                    </td>
                    <td className="py-2.5 px-3 font-medium">{s.namaSiswa}</td>
                    <td className="py-2.5 px-3">{s.kelas}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums">{s.hpOrangTua || '-'}</td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">{s.tokenQr}</td>
                    <td className="py-2.5 px-3">{s.statusSiswa}</td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-2">
                      <button onClick={() => showStudentDetailQr(s)} className="text-[#0F294A] dark:text-emerald-400 hover:underline inline-flex items-center gap-1">
                        <Eye className="w-3.5 h-3.5" /> QR
                      </button>
                      {!readOnly && (
                        <>
                          <button onClick={() => openStudentModal(s)} className="text-blue-600 hover:underline">Ubah</button>
                          <button
                            onClick={async () => {
                              await apiFetch(`/api/students/${s.idSiswa}/regenerate-qr`, { method: 'POST' });
                              loadStudents(page);
                            }}
                            className="text-emerald-600 hover:underline inline-flex items-center gap-0.5"
                          >
                            <RefreshCw className="w-3 h-3" /> Reset QR
                          </button>
                          <button
                            onClick={async () => {
                              await apiFetch(`/api/students/${s.idSiswa}`, { method: 'DELETE' });
                              loadStudents(page);
                            }}
                            className="text-rose-600 hover:underline"
                          >
                            Hapus
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500 pt-2">
            <span>Total {totalStudents} siswa · Halaman {page}</span>
            <div className="flex gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 border border-slate-300 dark:border-slate-700 rounded disabled:opacity-40"
              >
                Sebelumnya
              </button>
              <button
                disabled={page * 10 >= totalStudents}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 border border-slate-300 dark:border-slate-700 rounded disabled:opacity-40"
              >
                Berikutnya
              </button>
            </div>
          </div>
        </>
      )}

      {activeTab === 'guru' && (
        <>
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold">Data Guru</h3>
            {!readOnly && (
              <button onClick={() => openGuruModal()} className="px-3.5 py-2 text-xs font-semibold bg-[#0F294A] text-white rounded-lg flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" /> Tambah Guru
              </button>
            )}
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 px-3 text-left">NIP</th>
                <th className="py-2.5 px-3 text-left">Nama Guru</th>
                <th className="py-2.5 px-3 text-left">Email</th>
                <th className="py-2.5 px-3 text-left">Nomor HP</th>
                <th className="py-2.5 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {guru.map((g) => (
                <tr key={g.idGuru} className="border-b border-slate-100 dark:border-slate-800/70">
                  <td className="py-2.5 px-3 font-mono">{g.nip}</td>
                  <td className="py-2.5 px-3 font-medium">{g.namaGuru}</td>
                  <td className="py-2.5 px-3">{g.email}</td>
                  <td className="py-2.5 px-3 font-mono">{g.nomorHp}</td>
                  <td className="py-2.5 px-3 text-right space-x-2">
                    {!readOnly && (
                      <>
                        <button onClick={() => openGuruModal(g)} className="text-blue-600 hover:underline">Ubah</button>
                        <button onClick={async () => { await apiFetch(`/api/teachers/${g.idGuru}`, { method: 'DELETE' }); loadMaster(); }} className="text-rose-600 hover:underline">Hapus</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {activeTab === 'kelas' && (
        <>
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold">Data Kelas &amp; Wali Kelas</h3>
            {!readOnly && (
              <button onClick={() => openKelasModal()} className="px-3.5 py-2 text-xs font-semibold bg-[#0F294A] text-white rounded-lg flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" /> Tambah Kelas
              </button>
            )}
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 px-3 text-left">Tingkat</th>
                <th className="py-2.5 px-3 text-left">Nama Kelas</th>
                <th className="py-2.5 px-3 text-left">Wali Kelas</th>
                <th className="py-2.5 px-3 text-left">Tahun Pelajaran</th>
                <th className="py-2.5 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {kelas.map((k) => (
                <tr key={k.idKelas} className="border-b border-slate-100 dark:border-slate-800/70">
                  <td className="py-2.5 px-3">{k.tingkat}</td>
                  <td className="py-2.5 px-3 font-semibold">{k.namaKelas}</td>
                  <td className="py-2.5 px-3">{k.waliKelas}</td>
                  <td className="py-2.5 px-3 font-mono">{k.tahunPelajaran}</td>
                  <td className="py-2.5 px-3 text-right space-x-2">
                    {!readOnly && (
                      <>
                        <button onClick={() => openKelasModal(k)} className="text-blue-600 hover:underline">Ubah</button>
                        <button onClick={async () => { await apiFetch(`/api/classes/${k.idKelas}`, { method: 'DELETE' }); loadMaster(); }} className="text-rose-600 hover:underline">Hapus</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {activeTab === 'mapel' && (
        <>
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold">Mata Pelajaran</h3>
            {!readOnly && (
              <button onClick={() => openMapelModal()} className="px-3.5 py-2 text-xs font-semibold bg-[#0F294A] text-white rounded-lg flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" /> Tambah Mapel
              </button>
            )}
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 px-3 text-left">Kode</th>
                <th className="py-2.5 px-3 text-left">Nama Mata Pelajaran</th>
                <th className="py-2.5 px-3 text-left">KKM</th>
                <th className="py-2.5 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {mapel.map((m) => (
                <tr key={m.idMapel} className="border-b border-slate-100 dark:border-slate-800/70">
                  <td className="py-2.5 px-3 font-mono font-semibold">{m.kodeMapel}</td>
                  <td className="py-2.5 px-3">{m.namaMapel}</td>
                  <td className="py-2.5 px-3 font-mono">{m.kkm}</td>
                  <td className="py-2.5 px-3 text-right space-x-2">
                    {!readOnly && (
                      <>
                        <button onClick={() => openMapelModal(m)} className="text-blue-600 hover:underline">Ubah</button>
                        <button onClick={async () => { await apiFetch(`/api/subjects/${m.idMapel}`, { method: 'DELETE' }); loadMaster(); }} className="text-rose-600 hover:underline">Hapus</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {activeTab === 'jadwal' && (
        <>
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold">Jadwal Pelajaran</h3>
              <p className="text-xs text-slate-500">Dilengkapi validasi otomatis bentrok jadwal guru dan kelas.</p>
            </div>
            {!readOnly && (
              <button onClick={() => openJadwalModal()} className="px-3.5 py-2 text-xs font-semibold bg-[#0F294A] text-white rounded-lg flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" /> Tambah Jadwal
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2.5 px-3 text-left">Hari</th>
                  <th className="py-2.5 px-3 text-left">Jam</th>
                  <th className="py-2.5 px-3 text-left">Kelas</th>
                  <th className="py-2.5 px-3 text-left">Mata Pelajaran</th>
                  <th className="py-2.5 px-3 text-left">Guru</th>
                  <th className="py-2.5 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {jadwal.map((j) => (
                  <tr key={j.idJadwal} className="border-b border-slate-100 dark:border-slate-800/70">
                    <td className="py-2.5 px-3 font-medium">{j.hari}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums">{j.jamMulai}–{j.jamSelesai}</td>
                    <td className="py-2.5 px-3 font-semibold">{j.namaKelas}</td>
                    <td className="py-2.5 px-3">{j.mataPelajaran}</td>
                    <td className="py-2.5 px-3">{j.namaGuru}</td>
                    <td className="py-2.5 px-3 text-right space-x-2">
                      {!readOnly && (
                        <>
                          <button onClick={() => openJadwalModal(j)} className="text-blue-600 hover:underline">Ubah</button>
                          <button onClick={async () => { await apiFetch(`/api/schedules/${j.idJadwal}`, { method: 'DELETE' }); loadMaster(); }} className="text-rose-600 hover:underline inline-flex items-center gap-0.5"><Trash2 className="w-3 h-3" /> Hapus</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
