import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  Code2,
  CreditCard,
  FileText,
  GraduationCap,
  History,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Monitor,
  Moon,
  QrCode,
  School,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { apiFetch, clearOfflineQueue, getAuthToken, getOfflineQueue, notifySuccess, setAuthToken } from './api';
import { AdminSystemView } from './components/AdminSystemView';
import { AttendanceSessionView } from './components/AttendanceSessionView';
import { CardPrintView } from './components/CardPrintView';
import { DashboardView } from './components/DashboardView';
import { LoginView } from './components/LoginView';
import { MasterDataView } from './components/MasterDataView';
import { MonitoringView } from './components/MonitoringView';
import { ReportsView } from './components/ReportsView';
import type { AuthUser, UserRole } from './types';

type RouteKey =
  | 'dashboard'
  | 'siswa'
  | 'guru'
  | 'kelas'
  | 'mapel'
  | 'jadwal'
  | 'absen-masuk'
  | 'absen-pulang'
  | 'mobile-scan'
  | 'monitoring'
  | 'riwayat'
  | 'kartu'
  | 'laporan'
  | 'pengguna'
  | 'pengaturan'
  | 'gas-source';

interface NavGroup {
  group: string;
  items: Array<{
    key: RouteKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    roles: UserRole[];
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    group: 'Ringkasan',
    items: [
      { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah'] },
    ],
  },
  {
    group: 'Absensi Pelajaran',
    items: [
      { key: 'absen-masuk', label: 'Absensi Masuk', icon: LogIn, roles: ['Super Admin', 'Admin Sekolah', 'Guru'] },
      { key: 'absen-pulang', label: 'Absensi Pulang', icon: QrCode, roles: ['Super Admin', 'Admin Sekolah', 'Guru'] },
      { key: 'mobile-scan', label: 'Mode Scan Mobile', icon: Smartphone, roles: ['Super Admin', 'Admin Sekolah', 'Guru'] },
      { key: 'monitoring', label: 'Monitoring Real-Time', icon: Monitor, roles: ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah'] },
      { key: 'riwayat', label: 'Riwayat Absensi', icon: History, roles: ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah'] },
    ],
  },
  {
    group: 'Data Master',
    items: [
      { key: 'siswa', label: 'Data Siswa', icon: GraduationCap, roles: ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah'] },
      { key: 'guru', label: 'Data Guru', icon: Users, roles: ['Super Admin', 'Admin Sekolah', 'Kepala Sekolah'] },
      { key: 'kelas', label: 'Data Kelas', icon: School, roles: ['Super Admin', 'Admin Sekolah', 'Kepala Sekolah'] },
      { key: 'mapel', label: 'Mata Pelajaran', icon: BookOpen, roles: ['Super Admin', 'Admin Sekolah', 'Kepala Sekolah'] },
      { key: 'jadwal', label: 'Jadwal Pelajaran', icon: CalendarDays, roles: ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah'] },
    ],
  },
  {
    group: 'Cetak & Laporan',
    items: [
      { key: 'kartu', label: 'Kartu Siswa (CR80)', icon: CreditCard, roles: ['Super Admin', 'Admin Sekolah'] },
      { key: 'laporan', label: 'Laporan & Rekap', icon: BarChart3, roles: ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah'] },
    ],
  },
  {
    group: 'Sistem & GAS',
    items: [
      { key: 'pengguna', label: 'Pengguna & Log', icon: ShieldCheck, roles: ['Super Admin', 'Admin Sekolah'] },
      { key: 'pengaturan', label: 'Pengaturan', icon: Settings, roles: ['Super Admin'] },
      { key: 'gas-source', label: 'Source Code GAS', icon: Code2, roles: ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah'] },
    ],
  },
];

const ROUTE_TITLES: Record<RouteKey, string> = {
  dashboard: 'Dashboard Kehadiran',
  siswa: 'Data Siswa & Token QR',
  guru: 'Data Guru',
  kelas: 'Data Kelas & Wali Kelas',
  mapel: 'Mata Pelajaran',
  jadwal: 'Jadwal Pelajaran',
  'absen-masuk': 'Absensi Masuk Pelajaran',
  'absen-pulang': 'Absensi Pulang Pelajaran',
  'mobile-scan': 'Scanner QR Mode Mobile',
  monitoring: 'Monitoring Absensi Real-Time',
  riwayat: 'Riwayat Absensi',
  kartu: 'Cetak Kartu Siswa (CR80)',
  laporan: 'Laporan & Rekapitulasi Kehadiran',
  pengguna: 'Manajemen Pengguna & Log Aktivitas',
  pengaturan: 'Pengaturan Sistem & Aturan Absensi',
  'gas-source': 'Source Code Google Apps Script & Panduan',
};

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [activeRoute, setActiveRoute] = useState<RouteKey>('dashboard');
  const [selectedJadwalForSession, setSelectedJadwalForSession] = useState<string | undefined>(undefined);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [offlineCount, setOfflineCount] = useState(0);

  useEffect(() => {
    setOfflineCount(getOfflineQueue().length);
    const token = getAuthToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    apiFetch<{ success: boolean; user?: AuthUser }>('/api/auth/me')
      .then((res) => {
        if (res.success && res.user) setUser(res.user);
        else setAuthToken('');
      })
      .finally(() => setAuthChecking(false));
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    setAuthToken('');
    setUser(null);
    setActiveRoute('dashboard');
  };

  const handleSyncOffline = async () => {
    const q = getOfflineQueue();
    if (q.length === 0) return;
    const res = await apiFetch<{ success: boolean; syncedCount: number }>('/api/attendance/sync-offline', {
      method: 'POST',
      body: JSON.stringify({ items: q }),
    });
    if (res.success) {
      clearOfflineQueue();
      setOfflineCount(0);
      await notifySuccess('Sinkronisasi Offline Selesai', `${res.syncedCount} catatan scan berhasil dikirim ke server.`);
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Memuat sesi SIAKAD AbsenQR...
      </div>
    );
  }

  if (!user) {
    return <LoginView onLoginSuccess={(u) => setUser(u)} />;
  }

  const isReadOnlyMaster = user.role === 'Guru' || user.role === 'Kepala Sekolah';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Mobile overlay */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 bg-slate-950/50 z-40 lg:hidden no-print"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`no-print fixed lg:static inset-y-0 left-0 z-50 w-64 bg-[#0F294A] text-slate-100 flex flex-col border-r border-slate-800 transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/src/assets/images/school_crest_logo_1796808595024.jpg"
              alt="Logo"
              className="w-8 h-8 rounded-lg bg-white p-0.5 object-contain shrink-0"
              referrerPolicy="no-referrer"
            />
            <div className="min-w-0">
              <div className="font-display font-bold text-sm tracking-tight truncate">SIAKAD AbsenQR</div>
              <div className="text-[11px] text-slate-300 truncate">SMPN 1 Nusantara</div>
            </div>
          </div>
          <button onClick={() => setMobileMenuOpen(false)} className="lg:hidden text-slate-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto text-xs">
          {NAV_GROUPS.map((grp) => {
            const visibleItems = grp.items.filter((it) => it.roles.includes(user.role));
            if (visibleItems.length === 0) return null;
            return (
              <div key={grp.group}>
                <div className="px-3 mb-1.5 text-[11px] font-semibold tracking-wider text-slate-400">
                  {grp.group}
                </div>
                <div className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeRoute === item.key;
                    return (
                      <button
                        key={item.key}
                        onClick={() => {
                          setActiveRoute(item.key);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-emerald-600 text-white font-semibold'
                            : 'text-slate-200 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 text-xs shrink-0">
          <div className="font-semibold text-white truncate">{user.nama}</div>
          <div className="text-emerald-300 text-[11px] mt-0.5">{user.role}</div>
          <button
            onClick={handleLogout}
            className="mt-3 w-full py-2 px-3 bg-white/10 hover:bg-white/20 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" /> Keluar
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="no-print h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka Menu"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-[11px] text-slate-400 hidden sm:block">SIAKAD AbsenQR / {ROUTE_TITLES[activeRoute]}</div>
              <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                {ROUTE_TITLES[activeRoute]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {offlineCount > 0 && (
              <button
                onClick={handleSyncOffline}
                className="px-3 py-1.5 bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Wifi className="w-3.5 h-3.5" /> Sinkronkan {offlineCount} Scan Offline
              </button>
            )}
            <button
              onClick={() => setDarkMode(!darkMode)}
              aria-label="Ubah Tema"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{darkMode ? 'Mode Terang' : 'Mode Gelap'}</span>
            </button>
            <button
              onClick={() => setActiveRoute('gas-source')}
              className="hidden md:flex px-3.5 py-2 rounded-lg bg-[#0F294A] hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 text-white text-xs font-semibold items-center gap-1.5 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" /> Kode GAS
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 overflow-y-auto">
          {activeRoute === 'dashboard' && (
            <DashboardView
              onOpenSession={(jadwalId, mode) => {
                setSelectedJadwalForSession(jadwalId);
                setActiveRoute(mode === 'MASUK' ? 'absen-masuk' : 'absen-pulang');
              }}
            />
          )}

          {(activeRoute === 'absen-masuk' || activeRoute === 'absen-pulang' || activeRoute === 'mobile-scan') && (
            <AttendanceSessionView
              user={user}
              initialMode={activeRoute === 'absen-pulang' ? 'PULANG' : 'MASUK'}
              initialJadwalId={selectedJadwalForSession}
              mobileOptimized={activeRoute === 'mobile-scan'}
              onOfflineQueueChanged={() => setOfflineCount(getOfflineQueue().length)}
            />
          )}

          {activeRoute === 'monitoring' && <MonitoringView />}

          {(activeRoute === 'siswa' ||
            activeRoute === 'guru' ||
            activeRoute === 'kelas' ||
            activeRoute === 'mapel' ||
            activeRoute === 'jadwal') && (
            <MasterDataView activeTab={activeRoute} readOnly={isReadOnlyMaster} />
          )}

          {activeRoute === 'kartu' && <CardPrintView />}

          {(activeRoute === 'riwayat' || activeRoute === 'laporan') && (
            <ReportsView mode={activeRoute === 'riwayat' ? 'history' : 'reports'} />
          )}

          {activeRoute === 'pengguna' && <AdminSystemView activeTab="users" userRole={user.role} />}
          {activeRoute === 'pengaturan' && <AdminSystemView activeTab="settings" userRole={user.role} />}
          {activeRoute === 'gas-source' && <AdminSystemView activeTab="gas" userRole={user.role} />}
        </main>
      </div>
    </div>
  );
}
