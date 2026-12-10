import React, { useState } from 'react';
import { Eye, EyeOff, Lock, LogIn, QrCode, ShieldCheck, User } from 'lucide-react';
import { apiFetch, notifyError, setAuthToken } from '../api';
import type { AuthUser } from '../types';

interface LoginViewProps {
  onLoginSuccess: (user: AuthUser) => void;
}

const QUICK_ACCOUNTS = [
  { label: 'Super Admin', username: 'superadmin', pass: 'admin123' },
  { label: 'Admin Sekolah', username: 'admin', pass: 'admin123' },
  { label: 'Guru (Matematika)', username: 'guru1', pass: 'guru123' },
  { label: 'Kepala Sekolah', username: 'kepsek', pass: 'kepsek123' },
];

export const LoginView: React.FC<LoginViewProps> = ({ onLoginSuccess }) => {
  const [username, setUsername] = useState('superadmin');
  const [password, setPassword] = useState('admin123');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<{ success: boolean; token?: string; user?: AuthUser; message?: string }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        },
      );
      if (res.success && res.token && res.user) {
        setAuthToken(res.token);
        onLoginSuccess(res.user);
      } else {
        await notifyError('Login Gagal', res.message || 'Periksa username dan password Anda.');
      }
    } catch {
      await notifyError('Kesalahan Koneksi', 'Tidak dapat terhubung ke server.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
        {/* Left institutional panel */}
        <div className="bg-[#0F294A] text-white p-8 sm:p-10 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3 mb-8">
              <div className="w-12 h-12 rounded-xl bg-white p-1 shrink-0 overflow-hidden">
                <img
                  src="/src/assets/images/school_crest_logo_1796808595024.jpg"
                  alt="Logo Sekolah"
                  className="w-full h-full object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div>
                <div className="font-display font-bold text-lg tracking-tight">SIAKAD AbsenQR</div>
                <div className="text-xs text-slate-300">SMP Negeri 1 Nusantara</div>
              </div>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold leading-snug text-balance">
              Sistem Informasi Absensi Siswa Berbasis QR Code
            </h1>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Pencatatan kehadiran dua kali per jam pelajaran (Absensi Masuk &amp; Absensi Pulang) dengan verifikasi QR Dinamis Sesi, kartu CR80, monitoring layar sekolah, dan notifikasi WhatsApp otomatis.
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-white/15 space-y-2.5 text-xs text-slate-300">
            <div className="flex items-center gap-2">
              <QrCode className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>QR permanen kartu siswa + QR dinamis sesi mengajar</span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Siap deploy ke Google Apps Script &amp; Google Sheets</span>
            </div>
          </div>
        </div>

        {/* Right login form */}
        <div className="p-8 sm:p-10 flex flex-col justify-center">
          <div className="mb-6">
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">Masuk ke Portal Sekolah</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Gunakan akun sesuai peran Anda untuk mengakses sistem.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Username</label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  placeholder="Masukkan username"
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A] dark:focus:ring-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="Masukkan password"
                  className="w-full pl-10 pr-10 py-2.5 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F294A] dark:focus:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label="Tampilkan password"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-[#0F294A] hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 text-white font-semibold rounded-lg text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <LogIn className="w-4 h-4" />
              <span>{loading ? 'Memverifikasi...' : 'Masuk ke Sistem'}</span>
            </button>
          </form>

          <div className="mt-7 pt-5 border-t border-slate-200 dark:border-slate-800">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2.5">
              Pilih cepat akun uji sesuai hak akses:
            </div>
            <div className="grid grid-cols-2 gap-2">
              {QUICK_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  onClick={() => {
                    setUsername(acc.username);
                    setPassword(acc.pass);
                  }}
                  className="text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">{acc.label}</div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{acc.username}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
