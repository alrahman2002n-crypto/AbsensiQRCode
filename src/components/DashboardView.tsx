import React, { useEffect, useState } from 'react';
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import { AlertTriangle, BookOpen, CalendarClock, CheckCircle2, Clock, GraduationCap, MessageSquare, Users } from 'lucide-react';
import { apiFetch } from '../api';
import type { AbsensiRecord, JadwalPelajaran, WhatsAppLog } from '../types';

ChartJS.register(CategoryScale, LinearScale, BarElement, PointElement, LineElement, ArcElement, Tooltip, Legend, Filler);

interface DashboardData {
  today: string;
  dayName: string;
  totals: {
    siswaAktif: number;
    guruAktif: number;
    kelasAktif: number;
    sesiHariIni: number;
  };
  counts: {
    hadir: number;
    terlambat: number;
    izin: number;
    sakit: number;
    tidakHadir: number;
    belumPulang: number;
  };
  byClass: Array<{ kelas: string; total: number; hadir: number; persen: number }>;
  bySubject: Array<{ mapel: string; hadir: number; tidakHadir: number }>;
  weeklyTrend: Array<{ tanggal: string; hadir: number; persen: number }>;
  schedulesToday: JadwalPelajaran[];
  pendingCheckout: AbsensiRecord[];
  recentScans: AbsensiRecord[];
}

interface DashboardViewProps {
  onOpenSession: (jadwalId: string, mode: 'MASUK' | 'PULANG') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onOpenSession }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [waLogs, setWaLogs] = useState<WhatsAppLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      const [dashRes, waRes] = await Promise.all([
        apiFetch<DashboardData & { success: boolean }>('/api/dashboard'),
        apiFetch<{ success: boolean; logs: WhatsAppLog[] }>('/api/whatsapp-logs'),
      ]);
      if (active) {
        if (dashRes.success) setData(dashRes);
        if (waRes.success) setWaLogs(waRes.logs || []);
        setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  if (loading || !data) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
        ))}
      </div>
    );
  }

  const { totals, counts } = data;

  const todayBarData = {
    labels: ['Hadir', 'Terlambat', 'Izin', 'Sakit', 'Tidak Hadir', 'Belum Pulang'],
    datasets: [
      {
        label: 'Jumlah Siswa',
        data: [counts.hadir, counts.terlambat, counts.izin, counts.sakit, counts.tidakHadir, counts.belumPulang],
        backgroundColor: ['#059669', '#D97706', '#2563EB', '#0284C7', '#DC2626', '#6D28D9'],
        borderRadius: 6,
      },
    ],
  };

  const classDoughnutData = {
    labels: data.byClass.map((c) => `${c.kelas} (${c.persen}%)`),
    datasets: [
      {
        data: data.byClass.map((c) => c.hadir || 0),
        backgroundColor: ['#0F294A', '#059669', '#0284C7', '#D97706'],
        borderWidth: 0,
      },
    ],
  };

  const trendLineData = {
    labels: data.weeklyTrend.map((w) => w.tanggal.slice(5)),
    datasets: [
      {
        label: 'Persentase Kehadiran (%)',
        data: data.weeklyTrend.map((w) => w.persen),
        borderColor: '#059669',
        backgroundColor: 'rgba(5, 150, 105, 0.12)',
        fill: true,
        tension: 0.35,
      },
    ],
  };

  const subjectBarData = {
    labels: data.bySubject.map((s) => s.mapel),
    datasets: [
      {
        label: 'Hadir / Terlambat',
        data: data.bySubject.map((s) => s.hadir),
        backgroundColor: '#0F294A',
        borderRadius: 4,
      },
      {
        label: 'Belum / Tidak Hadir',
        data: data.bySubject.map((s) => s.tidakHadir),
        backgroundColor: '#CBD5E1',
        borderRadius: 4,
      },
    ],
  };

  return (
    <div className="space-y-6">
      {/* Top 4 KPI summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total Siswa Aktif</span>
            <GraduationCap className="w-4 h-4 text-[#0F294A] dark:text-emerald-400" />
          </div>
          <div className="mt-2 text-3xl font-display font-bold tabular-nums text-slate-900 dark:text-white">
            {totals.siswaAktif}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {totals.kelasAktif} Rombongan Belajar · {totals.guruAktif} Guru
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Sesi Pelajaran Hari Ini</span>
            <CalendarClock className="w-4 h-4 text-[#0F294A] dark:text-emerald-400" />
          </div>
          <div className="mt-2 text-3xl font-display font-bold tabular-nums text-slate-900 dark:text-white">
            {totals.sesiHariIni}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {data.dayName} · <span className="font-mono">{data.today}</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Hadir &amp; Terlambat Hari Ini</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-3xl font-display font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {counts.hadir + counts.terlambat}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {counts.hadir} Tepat Waktu · {counts.terlambat} Terlambat · {counts.izin + counts.sakit} Izin/Sakit
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Belum Absen Pulang</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-3xl font-display font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {counts.belumPulang}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {counts.tidakHadir} Tidak Hadir Tercatat
          </div>
        </div>
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Kehadiran Siswa Hari Ini</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Distribusi status masuk dan status pulang sesi aktif</p>
            </div>
          </div>
          <div className="h-64">
            <Bar
              data={todayBarData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
              }}
            />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white mb-1">Persentase per Kelas</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">Proporsi kehadiran aktif per rombel</p>
          <div className="h-56 flex items-center justify-center">
            <Doughnut
              data={classDoughnutData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
              }}
            />
          </div>
        </div>
      </div>

      {/* Secondary Charts: Weekly Trend & Per Subject */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white mb-1">Tren Kehadiran Mingguan</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">Persentase kehadiran siswa lintas sesi pelajaran</p>
          <div className="h-56">
            <Line
              data={trendLineData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { min: 0, max: 100 } },
                plugins: { legend: { display: false } },
              }}
            />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white mb-1">Kehadiran per Mata Pelajaran</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">Perbandingan siswa hadir terhadap belum/tidak hadir</p>
          <div className="h-56">
            <Bar
              data={subjectBarData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
                plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
              }}
            />
          </div>
        </div>
      </div>

      {/* Today's Schedule + Pending Checkout Warning + WA Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Jadwal Pelajaran Hari Ini */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#0F294A] dark:text-emerald-400" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Jadwal Pelajaran Hari Ini</h2>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">{data.dayName}, {data.today}</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3 text-left font-medium">Jam</th>
                  <th className="py-2.5 px-3 text-left font-medium">Kelas</th>
                  <th className="py-2.5 px-3 text-left font-medium">Mata Pelajaran</th>
                  <th className="py-2.5 px-3 text-left font-medium">Guru</th>
                  <th className="py-2.5 px-3 text-right font-medium">Aksi Sesi</th>
                </tr>
              </thead>
              <tbody>
                {data.schedulesToday.map((j) => (
                  <tr key={j.idJadwal} className="border-b border-slate-100 dark:border-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">{j.jamMulai}–{j.jamSelesai}</td>
                    <td className="py-2.5 px-3 font-semibold">{j.namaKelas}</td>
                    <td className="py-2.5 px-3">{j.mataPelajaran}</td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{j.namaGuru}</td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                      <button
                        onClick={() => onOpenSession(j.idJadwal, 'MASUK')}
                        className="px-2.5 py-1 rounded-md bg-[#0F294A] hover:bg-slate-800 text-white text-[11px] font-medium whitespace-nowrap"
                      >
                        Absen Masuk
                      </button>
                      <button
                        onClick={() => onOpenSession(j.idJadwal, 'PULANG')}
                        className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium whitespace-nowrap"
                      >
                        Absen Pulang
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Peringatan Belum Pulang & Log WhatsApp */}
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center gap-2 mb-3">
              <Clock className="w-4 h-4 text-amber-600" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">Peringatan Belum Absen Pulang</h2>
            </div>
            {data.pendingCheckout.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Semua siswa yang masuk sudah melengkapi absensi pulang.</p>
            ) : (
              <div className="space-y-2">
                {data.pendingCheckout.slice(0, 5).map((p) => (
                  <div key={p.idAbsensi} className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{p.namaSiswa}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{p.namaKelas} · {p.mataPelajaran}</div>
                    </div>
                    <span className="text-[11px] font-mono text-amber-700 dark:text-amber-300 shrink-0">Masuk {p.waktuScanMasuk}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center gap-2 mb-3">
              <MessageSquare className="w-4 h-4 text-emerald-600" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">Notifikasi WhatsApp Terbaru</h2>
            </div>
            {waLogs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Belum ada notifikasi WhatsApp terkirim hari ini.</p>
            ) : (
              <div className="space-y-2.5 max-h-48 overflow-y-auto">
                {waLogs.slice(0, 4).map((w) => (
                  <div key={w.id} className="text-xs border-b border-slate-100 dark:border-slate-800 pb-2 last:border-0">
                    <div className="flex items-center justify-between font-medium text-slate-800 dark:text-slate-200">
                      <span>{w.siswa}</span>
                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400">{w.statusKirim}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">{w.pesan}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Recent Scans Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex items-center gap-2 mb-4">
          <Users className="w-4 h-4 text-[#0F294A] dark:text-emerald-400" />
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Absensi Terbaru Hari Ini</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 px-3 text-left font-medium">NIS</th>
                <th className="py-2 px-3 text-left font-medium">Nama Siswa</th>
                <th className="py-2 px-3 text-left font-medium">Kelas · Mapel</th>
                <th className="py-2 px-3 text-left font-medium">Scan Masuk</th>
                <th className="py-2 px-3 text-left font-medium">Scan Pulang</th>
                <th className="py-2 px-3 text-left font-medium">Status Akhir</th>
              </tr>
            </thead>
            <tbody>
              {data.recentScans.map((r) => (
                <tr key={r.idAbsensi} className="border-b border-slate-100 dark:border-slate-800/70">
                  <td className="py-2.5 px-3 font-mono tabular-nums">{r.nis}</td>
                  <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">{r.namaSiswa}</td>
                  <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">{r.namaKelas} · {r.mataPelajaran}</td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">{r.waktuScanMasuk} ({r.statusMasuk})</td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">{r.waktuScanPulang} ({r.statusPulang})</td>
                  <td className="py-2.5 px-3 font-semibold">{r.statusAkhir}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
