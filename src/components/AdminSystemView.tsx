import React, { useEffect, useState } from 'react';
import Swal from 'sweetalert2';
import { Check, Code2, Copy, Database, Download, Plus, Shield, Trash2 } from 'lucide-react';
import { apiFetch, notifyError, notifySuccess } from '../api';
import type { Guru, LogAktivitas, Pengaturan, PenggunaAccount, UserRole } from '../types';

export type AdminTab = 'users' | 'settings' | 'gas';

interface GasFile {
  name: string;
  content: string;
}

export const AdminSystemView: React.FC<{ activeTab: AdminTab; userRole: UserRole }> = ({ activeTab, userRole }) => {
  const [users, setUsers] = useState<PenggunaAccount[]>([]);
  const [logs, setLogs] = useState<LogAktivitas[]>([]);
  const [guru, setGuru] = useState<Guru[]>([]);
  const [settings, setSettings] = useState<Pengaturan | null>(null);
  const [gasFiles, setGasFiles] = useState<GasFile[]>([]);
  const [selectedGasFile, setSelectedGasFile] = useState('Code.gs');
  const [copiedName, setCopiedName] = useState('');

  const loadAll = async () => {
    const masterRes = await apiFetch<{ success: boolean; settings: Pengaturan; guru: Guru[] }>('/api/master');
    if (masterRes.success) {
      setSettings(masterRes.settings);
      setGuru(masterRes.guru);
    }
    if (userRole === 'Super Admin' || userRole === 'Admin Sekolah') {
      const lRes = await apiFetch<{ success: boolean; logs: LogAktivitas[] }>('/api/logs');
      if (lRes.success) setLogs(lRes.logs);
    }
    if (userRole === 'Super Admin') {
      const uRes = await apiFetch<{ success: boolean; users: PenggunaAccount[] }>('/api/users');
      if (uRes.success) setUsers(uRes.users);
    }
    if (activeTab === 'gas') {
      const gRes = await apiFetch<{ success: boolean; files: GasFile[] }>('/api/gas-source');
      if (gRes.success) setGasFiles(gRes.files);
    }
  };

  useEffect(() => {
    loadAll();
  }, [activeTab]);

  const openUserModal = async () => {
    const guruOpts = `<option value="">-- Tidak terikat guru --</option>` + guru.map((g) => `<option value="${g.idGuru}">${g.namaGuru}</option>`).join('');
    const res = await Swal.fire({
      title: 'Tambah Akun Pengguna',
      html: `
        <div style="text-align:left;font-size:13px;">
          <label>Username *</label><input id="u-name" class="swal2-input" style="width:100%;margin:4px 0 10px;" />
          <label>Password *</label><input id="u-pass" type="password" class="swal2-input" style="width:100%;margin:4px 0 10px;" />
          <label>Nama Pengguna *</label><input id="u-full" class="swal2-input" style="width:100%;margin:4px 0 10px;" />
          <label>Role</label><select id="u-role" class="swal2-select" style="width:100%;margin:4px 0 10px;">
            <option value="Super Admin">Super Admin</option>
            <option value="Admin Sekolah">Admin Sekolah</option>
            <option value="Guru">Guru</option>
            <option value="Kepala Sekolah">Kepala Sekolah</option>
          </select>
          <label>Tautkan ke Guru (khusus Role Guru)</label><select id="u-guru" class="swal2-select" style="width:100%;margin:4px 0;">${guruOpts}</select>
        </div>
      `,
      showCancelButton: true,
      confirmButtonColor: '#0F294A',
      preConfirm: () => ({
        username: (document.getElementById('u-name') as HTMLInputElement).value.trim(),
        password: (document.getElementById('u-pass') as HTMLInputElement).value,
        namaPengguna: (document.getElementById('u-full') as HTMLInputElement).value.trim(),
        role: (document.getElementById('u-role') as HTMLSelectElement).value,
        idGuru: (document.getElementById('u-guru') as HTMLSelectElement).value,
      }),
    });
    if (res.isConfirmed && res.value) {
      const r = await apiFetch<{ success: boolean; message?: string }>('/api/users', {
        method: 'POST',
        body: JSON.stringify(res.value),
      });
      if (r.success) {
        await notifySuccess('Akun Dibuat', 'Pengguna baru disimpan dengan hash SHA-256.');
        loadAll();
      } else await notifyError('Gagal', r.message);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    const res = await apiFetch<{ success: boolean; message?: string }>('/api/settings', {
      method: 'POST',
      body: JSON.stringify(settings),
    });
    if (res.success) {
      await notifySuccess('Pengaturan Tersimpan', 'Identitas sekolah, aturan jam absensi, dan WhatsApp Gateway diperbarui.');
    } else {
      await notifyError('Gagal', res.message);
    }
  };

  const handleSetupDatabase = async (reset: boolean) => {
    if (reset) {
      const c = await Swal.fire({
        title: 'Inisialisasi Ulang Database?',
        text: 'Ini akan membuat ulang seluruh sheet dan mengembalikan data awal bawaan.',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#0F294A',
        confirmButtonText: 'Ya, Jalankan setupDatabase()',
      });
      if (!c.isConfirmed) return;
    }
    const res = await apiFetch<{ success: boolean; message: string }>('/api/setup-database', {
      method: 'POST',
      body: JSON.stringify({ reset }),
    });
    if (res.success) await notifySuccess('setupDatabase() Selesai', res.message);
  };

  const downloadFile = (name: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const currentGas = gasFiles.find((f) => f.name === selectedGasFile) || gasFiles[0];

  return (
    <div className="space-y-6">
      {activeTab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#0F294A] dark:text-emerald-400" />
                <h3 className="font-display text-base font-bold">Manajemen Pengguna &amp; Hak Akses</h3>
              </div>
              {userRole === 'Super Admin' && (
                <button onClick={openUserModal} className="px-3 py-1.5 text-xs font-semibold bg-[#0F294A] text-white rounded-lg flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> Tambah Akun
                </button>
              )}
            </div>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 px-2 text-left">Username</th>
                  <th className="py-2 px-2 text-left">Nama</th>
                  <th className="py-2 px-2 text-left">Role</th>
                  <th className="py-2 px-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.idPengguna} className="border-b border-slate-100 dark:border-slate-800/70">
                    <td className="py-2.5 px-2 font-mono">{u.username}</td>
                    <td className="py-2.5 px-2 font-medium">{u.namaPengguna}</td>
                    <td className="py-2.5 px-2">{u.role}</td>
                    <td className="py-2.5 px-2 text-right">
                      {userRole === 'Super Admin' && (
                        <button
                          onClick={async () => {
                            const r = await apiFetch<{ success: boolean; message?: string }>(`/api/users/${u.idPengguna}`, { method: 'DELETE' });
                            if (r.success) loadAll();
                            else notifyError('Gagal', r.message);
                          }}
                          className="text-rose-600 hover:underline inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" /> Hapus
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="font-display text-base font-bold">Log Aktivitas Sistem</h3>
            <div className="space-y-2 max-h-96 overflow-y-auto text-xs">
              {logs.map((l) => (
                <div key={l.idLog} className="p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">{l.aktivitas} · {l.pengguna}</div>
                    <div className="text-slate-500 mt-0.5">{l.keterangan}</div>
                  </div>
                  <span className="font-mono text-[10px] text-slate-400 shrink-0">{l.waktu}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'settings' && settings && (
        <form onSubmit={handleSaveSettings} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h3 className="font-display text-base font-bold">Pengaturan Identitas Sekolah, Aturan Absensi &amp; WhatsApp</h3>
              <p className="text-xs text-slate-500">Atur jendela waktu absen masuk, absen pulang, toleransi keterlambatan, QR dinamis, dan gateway WhatsApp.</p>
            </div>
            <button
              type="button"
              onClick={() => handleSetupDatabase(true)}
              className="px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Database className="w-3.5 h-3.5" /> Jalankan setupDatabase()
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block text-slate-500 mb-1">Nama Sekolah</label>
              <input value={settings.namaSekolah} onChange={(e) => setSettings({ ...settings, namaSekolah: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">NPSN</label>
              <input value={settings.npsn} onChange={(e) => setSettings({ ...settings, npsn: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg font-mono" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Kepala Sekolah</label>
              <input value={settings.kepalaSekolah} onChange={(e) => setSettings({ ...settings, kepalaSekolah: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-slate-500 mb-1">Alamat Sekolah</label>
              <input value={settings.alamat} onChange={(e) => setSettings({ ...settings, alamat: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Tahun Pelajaran &amp; Semester</label>
              <div className="flex gap-2">
                <input value={settings.tahunPelajaran} onChange={(e) => setSettings({ ...settings, tahunPelajaran: e.target.value })} className="w-1/2 px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg font-mono" />
                <select value={settings.semester} onChange={(e) => setSettings({ ...settings, semester: e.target.value as 'Ganjil' | 'Genap' })} className="w-1/2 px-3 py-2 border border-slate-300 dark:border-slate-700 dark:bg-slate-800 rounded-lg">
                  <option value="Ganjil">Ganjil</option>
                  <option value="Genap">Genap</option>
                </select>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <h4 className="font-display text-sm font-bold mb-3">Aturan Waktu Absensi Fleksibel &amp; Keamanan QR</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">Buka Masuk (mnt sblm mulai)</label>
                <input type="number" value={settings.extra.bukaMasukMenit} onChange={(e) => setSettings({ ...settings, extra: { ...settings.extra, bukaMasukMenit: Number(e.target.value) } })} className="w-full px-3 py-2 border rounded-lg dark:bg-slate-800 dark:border-slate-700 font-mono" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Tutup Masuk (mnt stlh mulai)</label>
                <input type="number" value={settings.extra.tutupMasukMenit} onChange={(e) => setSettings({ ...settings, extra: { ...settings.extra, tutupMasukMenit: Number(e.target.value) } })} className="w-full px-3 py-2 border rounded-lg dark:bg-slate-800 dark:border-slate-700 font-mono" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Toleransi Terlambat (mnt)</label>
                <input type="number" value={settings.toleransiAbsensi} onChange={(e) => setSettings({ ...settings, toleransiAbsensi: Number(e.target.value) })} className="w-full px-3 py-2 border rounded-lg dark:bg-slate-800 dark:border-slate-700 font-mono" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Buka Pulang (mnt sblm selesai)</label>
                <input type="number" value={settings.extra.bukaPulangMenit} onChange={(e) => setSettings({ ...settings, extra: { ...settings.extra, bukaPulangMenit: Number(e.target.value) } })} className="w-full px-3 py-2 border rounded-lg dark:bg-slate-800 dark:border-slate-700 font-mono" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Tutup Pulang (mnt stlh selesai)</label>
                <input type="number" value={settings.extra.tutupPulangMenit} onChange={(e) => setSettings({ ...settings, extra: { ...settings.extra, tutupPulangMenit: Number(e.target.value) } })} className="w-full px-3 py-2 border rounded-lg dark:bg-slate-800 dark:border-slate-700 font-mono" />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-6 text-xs">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={settings.extra.wajibQrDinamisSesi} onChange={(e) => setSettings({ ...settings, extra: { ...settings.extra, wajibQrDinamisSesi: e.target.checked } })} />
                <span>Wajibkan QR Dinamis Sesi + QR Permanen Siswa</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={settings.extra.waEnabled} onChange={(e) => setSettings({ ...settings, extra: { ...settings.extra, waEnabled: e.target.checked } })} />
                <span>Aktifkan Notifikasi WhatsApp Otomatis ke Orang Tua</span>
              </label>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-slate-500 mb-1">Endpoint Webhook WhatsApp Gateway (Fonnte / Wablas / Custom)</label>
              <input value={settings.extra.waApiUrl} onChange={(e) => setSettings({ ...settings, extra: { ...settings.extra, waApiUrl: e.target.value } })} placeholder="https://api.fonnte.com/send (kosongkan untuk log simulasi lokal)" className="w-full px-3 py-2 border rounded-lg dark:bg-slate-800 dark:border-slate-700 font-mono" />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">API Token Gateway</label>
              <input type="password" value={settings.extra.waApiToken} onChange={(e) => setSettings({ ...settings, extra: { ...settings.extra, waApiToken: e.target.value } })} placeholder="Token otorisasi API" className="w-full px-3 py-2 border rounded-lg dark:bg-slate-800 dark:border-slate-700 font-mono" />
            </div>
          </div>

          <div className="pt-2">
            <button type="submit" className="px-5 py-2.5 bg-[#0F294A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg">
              Simpan Perubahan Pengaturan
            </button>
          </div>
        </form>
      )}

      {activeTab === 'gas' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-[#0F294A] dark:text-emerald-400" />
                <h3 className="font-display text-base font-bold">Source Code Lengkap Google Apps Script (.gs &amp; .html)</h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Seluruh file terintegrasi lengkap (tanpa potongan) siap disalin atau diunduh ke proyek Google Apps Script Anda.
              </p>
            </div>
            {currentGas && (
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(currentGas.content);
                    setCopiedName(currentGas.name);
                    setTimeout(() => setCopiedName(''), 1800);
                  }}
                  className="px-3.5 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {copiedName === currentGas.name ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedName === currentGas.name ? 'Tersalin' : 'Salin Kode'}
                </button>
                <button
                  onClick={() => downloadFile(currentGas.name, currentGas.content)}
                  className="px-3.5 py-2 text-xs font-semibold bg-[#0F294A] text-white rounded-lg flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Unduh {currentGas.name}
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-3">
            {gasFiles.map((f) => (
              <button
                key={f.name}
                onClick={() => setSelectedGasFile(f.name)}
                className={`px-3 py-1.5 text-xs font-mono rounded-lg transition-colors ${
                  selectedGasFile === f.name
                    ? 'bg-[#0F294A] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {f.name}
              </button>
            ))}
          </div>

          {currentGas && (
            <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto max-h-[540px] leading-relaxed">
              <code>{currentGas.content}</code>
            </pre>
          )}
        </div>
      )}
    </div>
  );
};
