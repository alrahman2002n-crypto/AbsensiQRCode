import React, { useEffect, useState } from 'react';
import { Monitor, RefreshCw } from 'lucide-react';
import { apiFetch } from '../api';
import type { AbsensiRecord, JadwalPelajaran } from '../types';

interface MonitoringPayload {
  success: boolean;
  unchanged?: boolean;
  hash: string;
  jamDigital: string;
  tanggal: string;
  sekolah?: string;
  jadwal?: JadwalPelajaran;
  summary?: {
    total: number;
    sudahMasuk: number;
    sudahPulang: number;
    belumAbsen: number;
  };
  records?: AbsensiRecord[];
}

export const MonitoringView: React.FC = () => {
  const [schedules, setSchedules] = useState<JadwalPelajaran[]>([]);
  const [selectedJadwalId, setSelectedJadwalId] = useState('');
  const [jamDigital, setJamDigital] = useState('--:--:--');
  const [tanggal, setTanggal] = useState('');
  const [sekolah, setSekolah] = useState('SMP Negeri 1 Nusantara');
  const [activeJadwal, setActiveJadwal] = useState<JadwalPelajaran | null>(null);
  const [summary, setSummary] = useState({ total: 0, sudahMasuk: 0, sudahPulang: 0, belumAbsen: 0 });
  const [records, setRecords] = useState<AbsensiRecord[]>([]);
  const [lastHash, setLastHash] = useState('');

  useEffect(() => {
    apiFetch<{ success: boolean; jadwal: JadwalPelajaran[] }>('/api/master').then((res) => {
      if (res.success && res.jadwal.length > 0) {
        setSchedules(res.jadwal);
        setSelectedJadwalId(res.jadwal[0].idJadwal);
      }
    });
  }, []);

  useEffect(() => {
    if (!selectedJadwalId) return;
    let active = true;

    const poll = async (forceReset = false) => {
      const h = forceReset ? '' : lastHash;
      const res = await apiFetch<MonitoringPayload>(
        `/api/monitoring?jadwalId=${encodeURIComponent(selectedJadwalId)}&hash=${encodeURIComponent(h)}`,
      );
      if (!active || !res.success) return;
      setJamDigital(res.jamDigital);
      setTanggal(res.tanggal);
      if (res.unchanged) return;
      setLastHash(res.hash);
      if (res.sekolah) setSekolah(res.sekolah);
      if (res.jadwal) setActiveJadwal(res.jadwal);
      if (res.summary) setSummary(res.summary);
      if (res.records) setRecords(res.records);
    };

    poll(true);
    const timer = setInterval(() => poll(false), 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selectedJadwalId]);

  return (
    <div className="space-y-6">
      <div className="bg-[#0F294A] text-white rounded-2xl p-6 sm:p-8 flex flex-wrap items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-2 text-xs text-emerald-300 font-semibold">
            <Monitor className="w-4 h-4" />
            <span>LAYAR MONITORING KEHADIRAN REAL-TIME</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold mt-1">{sekolah}</h2>
          {activeJadwal && (
            <p className="text-sm text-slate-200 mt-1">
              Kelas {activeJadwal.namaKelas} · {activeJadwal.mataPelajaran} · {activeJadwal.namaGuru} ({activeJadwal.jamMulai}–{activeJadwal.jamSelesai})
            </p>
          )}
        </div>

        <div className="text-right">
          <div className="font-mono text-4xl sm:text-5xl font-bold tabular-nums tracking-tight text-emerald-300">
            {jamDigital}
          </div>
          <div className="text-xs text-slate-300 mt-1 font-mono">{tanggal} · Polling Efisien 4s (Hash Delta)</div>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex items-center gap-3 flex-1 min-w-[260px]">
          <label className="text-xs font-medium text-slate-500 whitespace-nowrap">Sesi Dipantau:</label>
          <select
            value={selectedJadwalId}
            onChange={(e) => {
              setLastHash('');
              setSelectedJadwalId(e.target.value);
            }}
            className="flex-1 max-w-md px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
          >
            {schedules.map((j) => (
              <option key={j.idJadwal} value={j.idJadwal}>
                {j.hari} · {j.jamMulai}–{j.jamSelesai} · {j.namaKelas} · {j.mataPelajaran}
              </option>
            ))}
          </select>
        </div>
        <button
          onClick={() => setLastHash('')}
          className="px-3.5 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Muat Ulang
        </button>
      </div>

      {/* 4 Live Counters */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Jumlah Siswa Sesi</div>
          <div className="text-3xl font-display font-bold tabular-nums mt-1">{summary.total}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Sudah Absen Masuk</div>
          <div className="text-3xl font-display font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">{summary.sudahMasuk}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Sudah Absen Pulang</div>
          <div className="text-3xl font-display font-bold tabular-nums text-blue-600 dark:text-blue-400 mt-1">{summary.sudahPulang}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Belum Absen</div>
          <div className="text-3xl font-display font-bold tabular-nums text-amber-600 dark:text-amber-400 mt-1">{summary.belumAbsen}</div>
        </div>
      </div>

      {/* Live Roster */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <th className="py-2.5 px-3 text-left">NIS</th>
              <th className="py-2.5 px-3 text-left">Nama Siswa</th>
              <th className="py-2.5 px-3 text-left">Scan Masuk</th>
              <th className="py-2.5 px-3 text-left">Scan Pulang</th>
              <th className="py-2.5 px-3 text-left">Status Akhir</th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.idAbsensi} className="border-b border-slate-100 dark:border-slate-800/70">
                <td className="py-2.5 px-3 font-mono text-xs tabular-nums">{r.nis}</td>
                <td className="py-2.5 px-3 font-semibold">{r.namaSiswa}</td>
                <td className="py-2.5 px-3 font-mono text-xs tabular-nums">
                  {r.waktuScanMasuk} · {r.statusMasuk}
                </td>
                <td className="py-2.5 px-3 font-mono text-xs tabular-nums">
                  {r.waktuScanPulang} · {r.statusPulang}
                </td>
                <td className="py-2.5 px-3 font-semibold text-xs">{r.statusAkhir}</td>
              </tr>
            ))}
            {records.length === 0 && (
              <tr>
                <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                  Belum ada data absensi untuk sesi ini hari ini. Buka sesi di menu Absensi Masuk untuk menginisialisasi daftar siswa.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
