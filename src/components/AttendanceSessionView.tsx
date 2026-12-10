import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import QRCode from 'qrcode';
import Swal from 'sweetalert2';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardEdit,
  Lock,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Smartphone,
  UserCheck,
  WifiOff,
} from 'lucide-react';
import { apiFetch, enqueueOfflineScan, notifyError, notifySuccess } from '../api';
import type { AbsensiRecord, AuthUser, JadwalPelajaran, Pengaturan, Siswa } from '../types';

interface AttendanceSessionViewProps {
  user: AuthUser;
  initialMode: 'MASUK' | 'PULANG';
  initialJadwalId?: string;
  mobileOptimized?: boolean;
  onOfflineQueueChanged: () => void;
}

export const AttendanceSessionView: React.FC<AttendanceSessionViewProps> = ({
  user,
  initialMode,
  initialJadwalId,
  mobileOptimized = false,
  onOfflineQueueChanged,
}) => {
  const [schedules, setSchedules] = useState<JadwalPelajaran[]>([]);
  const [selectedJadwalId, setSelectedJadwalId] = useState(initialJadwalId || '');
  const [mode, setMode] = useState<'MASUK' | 'PULANG'>(initialMode);
  const [tanggal, setTanggal] = useState('');
  const [hari, setHari] = useState('');
  const [jamServer, setJamServer] = useState('');
  const [settings, setSettings] = useState<Pengaturan | null>(null);

  const [sessionOpened, setSessionOpened] = useState(false);
  const [records, setRecords] = useState<AbsensiRecord[]>([]);
  const [classStudents, setClassStudents] = useState<Siswa[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [manualQrInput, setManualQrInput] = useState('');
  const [bypassTimeRule, setBypassTimeRule] = useState(true);
  const [allowCrossClass, setAllowCrossClass] = useState(false);

  const [sessionQrToken, setSessionQrToken] = useState('');
  const [sessionQrDataUrl, setSessionQrDataUrl] = useState('');

  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [lastScannedFeedback, setLastScannedFeedback] = useState<{
    ok: boolean;
    message: string;
    student?: Siswa;
    time?: string;
  } | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScanTimestampRef = useRef<number>(0);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialJadwalId) setSelectedJadwalId(initialJadwalId);
  }, [initialJadwalId]);

  useEffect(() => {
    async function loadSchedules() {
      const res = await apiFetch<{
        success: boolean;
        tanggal: string;
        hari: string;
        jamServer: string;
        schedules: JadwalPelajaran[];
        settings: Pengaturan;
      }>('/api/attendance/active-schedules');
      if (res.success) {
        setSchedules(res.schedules);
        setTanggal(res.tanggal);
        setHari(res.hari);
        setJamServer(res.jamServer);
        setSettings(res.settings);
        if (!selectedJadwalId && res.schedules.length > 0) {
          setSelectedJadwalId(res.schedules[0].idJadwal);
        }
      }
    }
    loadSchedules();
    return () => {
      stopScanner();
    };
  }, []);

  const selectedJadwal = schedules.find((j) => j.idJadwal === selectedJadwalId) || null;

  const refreshDynamicSessionQr = async (jadwalId: string, activeMode: 'MASUK' | 'PULANG') => {
    const res = await apiFetch<{ success: boolean; sessionQrToken: string }>('/api/attendance/session-qr', {
      method: 'POST',
      body: JSON.stringify({ jadwalId, mode: activeMode }),
    });
    if (res.success && res.sessionQrToken) {
      setSessionQrToken(res.sessionQrToken);
      const url = await QRCode.toDataURL(res.sessionQrToken, { width: 160, margin: 1 });
      setSessionQrDataUrl(url);
    }
  };

  const handleOpenSession = async (targetMode?: 'MASUK' | 'PULANG') => {
    if (!selectedJadwalId) {
      await notifyError('Pilih Jadwal', 'Silakan pilih jadwal pelajaran terlebih dahulu.');
      return;
    }
    const activeMode = targetMode || mode;
    setMode(activeMode);

    const openRes = await apiFetch<{ success: boolean; records: AbsensiRecord[]; jadwal?: JadwalPelajaran; message?: string }>(
      '/api/attendance/open',
      {
        method: 'POST',
        body: JSON.stringify({ jadwalId: selectedJadwalId, tanggal }),
      },
    );
    if (!openRes.success) {
      await notifyError('Gagal Membuka Sesi', openRes.message);
      return;
    }

    setRecords(openRes.records || []);
    setSessionOpened(true);
    await refreshDynamicSessionQr(selectedJadwalId, activeMode);

    // Load students in class for search & simulation testing
    const kelasName = selectedJadwal?.namaKelas || '';
    const stuRes = await apiFetch<{ success: boolean; rows: Siswa[] }>(
      `/api/students?kelas=${encodeURIComponent(kelasName)}&pageSize=200`,
    );
    if (stuRes.success) setClassStudents(stuRes.rows);
  };

  const reloadSessionRecords = async () => {
    if (!selectedJadwalId) return;
    const res = await apiFetch<{ success: boolean; records: AbsensiRecord[] }>(
      `/api/attendance/session?jadwalId=${encodeURIComponent(selectedJadwalId)}&tanggal=${encodeURIComponent(tanggal)}`,
    );
    if (res.success) setRecords(res.records);
  };

  const handleScanToken = async (qrToken: string, metode = 'QR Code') => {
    if (!selectedJadwalId) return;
    const now = Date.now();
    if (now - lastScanTimestampRef.current < 1500) return;
    lastScanTimestampRef.current = now;

    if (!navigator.onLine) {
      enqueueOfflineScan({
        jadwalId: selectedJadwalId,
        mode,
        qrToken,
        sessionQrToken,
        tanggal,
        clientTime: new Date().toTimeString().slice(0, 8),
      });
      onOfflineQueueChanged();
      setLastScannedFeedback({
        ok: true,
        message: 'Mode Offline: Scan disimpan di perangkat dan siap disinkronkan saat online.',
      });
      return;
    }

    const res = await apiFetch<{
      success: boolean;
      message: string;
      student?: Siswa;
      waktu?: string;
    }>('/api/attendance/scan', {
      method: 'POST',
      body: JSON.stringify({
        jadwalId: selectedJadwalId,
        mode,
        tanggal,
        qrToken,
        sessionQrToken,
        bypassTimeRule,
        allowCrossClass,
        metode,
      }),
    });

    setLastScannedFeedback({
      ok: res.success,
      message: res.message,
      student: res.student,
      time: res.waktu,
    });

    if (res.success) {
      await notifySuccess(mode === 'MASUK' ? 'Absensi Masuk Tercatat' : 'Absensi Pulang Tercatat', res.message);
      await reloadSessionRecords();
    } else {
      await notifyError('Pemindaian Ditolak', res.message);
    }
  };

  const startScanner = async (camMode: 'environment' | 'user' = facingMode) => {
    await stopScanner();
    try {
      const scanner = new Html5Qrcode('qr-camera-region');
      scannerRef.current = scanner;
      setCameraActive(true);
      await scanner.start(
        { facingMode: camMode },
        { fps: 10, qrbox: { width: 230, height: 230 } },
        (decodedText) => {
          handleScanToken(decodedText, 'QR Scanner Kamera');
        },
        () => {},
      );
    } catch {
      setCameraActive(false);
      await notifyError(
        'Kamera Tidak Tersedia',
        'Izin kamera ditolak atau perangkat tidak memiliki kamera. Gunakan input Token QR atau tombol simulasi kartu siswa.',
      );
    }
  };

  const stopScanner = async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch {
        // ignore cleanup error
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  };

  const handleManualCorrection = async (rec: AbsensiRecord) => {
    const result = await Swal.fire({
      title: `Koreksi Absensi: ${rec.namaSiswa}`,
      html: `
        <div style="text-align:left;font-size:13px;">
          <label style="display:block;margin-bottom:4px;font-weight:600;">Status Masuk</label>
          <select id="cor-masuk" class="swal2-select" style="width:100%;margin:0 0 12px 0;">
            ${['Hadir', 'Terlambat', 'Izin', 'Sakit', 'Dispensasi', 'Tidak Hadir']
              .map((s) => `<option value="${s}" ${rec.statusMasuk === s ? 'selected' : ''}>${s}</option>`)
              .join('')}
          </select>
          <label style="display:block;margin-bottom:4px;font-weight:600;">Status Pulang</label>
          <select id="cor-pulang" class="swal2-select" style="width:100%;margin:0 0 12px 0;">
            ${['Sudah Absen Pulang', 'Belum Absen Pulang', 'Pulang Lebih Awal', 'Dispensasi']
              .map((s) => `<option value="${s}" ${rec.statusPulang === s ? 'selected' : ''}>${s}</option>`)
              .join('')}
          </select>
          <label style="display:block;margin-bottom:4px;font-weight:600;">Alasan / Keterangan (Wajib)</label>
          <input id="cor-ket" class="swal2-input" style="width:100%;margin:0;" value="${rec.keterangan || ''}" placeholder="Contoh: Surat izin orang tua / lupa membawa kartu" />
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: 'Simpan Perubahan',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#0F294A',
      preConfirm: () => {
        const keterangan = (document.getElementById('cor-ket') as HTMLInputElement).value.trim();
        if (keterangan.length < 3) {
          Swal.showValidationMessage('Alasan koreksi wajib diisi minimal 3 karakter.');
          return false;
        }
        return {
          idAbsensi: rec.idAbsensi,
          statusMasuk: (document.getElementById('cor-masuk') as HTMLSelectElement).value,
          statusPulang: (document.getElementById('cor-pulang') as HTMLSelectElement).value,
          keterangan,
        };
      },
    });

    if (result.isConfirmed && result.value) {
      const res = await apiFetch<{ success: boolean; message: string }>('/api/attendance/manual', {
        method: 'POST',
        body: JSON.stringify(result.value),
      });
      if (res.success) {
        await notifySuccess('Tersimpan', res.message);
        await reloadSessionRecords();
      } else {
        await notifyError('Gagal', res.message);
      }
    }
  };

  const handleCloseSession = async () => {
    const confirm = await Swal.fire({
      title: 'Tutup Sesi Pelajaran?',
      text: 'Siswa yang belum melakukan scan masuk akan ditandai Tidak Hadir, dan yang belum scan pulang menjadi Hadir Tidak Lengkap.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Tutup & Finalisasi',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#0F294A',
    });
    if (!confirm.isConfirmed) return;

    const res = await apiFetch<{ success: boolean; message: string }>('/api/attendance/close', {
      method: 'POST',
      body: JSON.stringify({ jadwalId: selectedJadwalId, tanggal }),
    });
    if (res.success) {
      await notifySuccess('Sesi Difinalisasi', res.message);
      await reloadSessionRecords();
    }
  };

  const filteredRecords = records.filter(
    (r) =>
      !searchTerm ||
      r.namaSiswa.toLowerCase().includes(searchTerm.toLowerCase()) ||
      r.nis.includes(searchTerm),
  );

  return (
    <div className="space-y-6">
      {/* Header panel: Teacher + Schedule selector */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {user.nama} · {user.role}
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white mt-0.5">
              {mobileOptimized ? 'Scanner QR Mobile — Absensi Pelajaran' : `Sesi Absensi ${mode === 'MASUK' ? 'Masuk' : 'Pulang'} Pelajaran`}
            </h2>
          </div>
          <div className="text-right">
            <div className="font-mono text-lg font-bold tabular-nums text-[#0F294A] dark:text-emerald-400">{jamServer || '--:--'} WIB</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">{hari}, {tanggal}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-6">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Pilih Jadwal Pelajaran Hari Ini
            </label>
            <select
              value={selectedJadwalId}
              onChange={(e) => {
                setSelectedJadwalId(e.target.value);
                setSessionOpened(false);
              }}
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {schedules.length === 0 && <option value="">Tidak ada jadwal aktif hari ini</option>}
              {schedules.map((j) => (
                <option key={j.idJadwal} value={j.idJadwal}>
                  {j.jamMulai}–{j.jamSelesai} · {j.namaKelas} · {j.mataPelajaran} ({j.namaGuru})
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-6 flex flex-wrap gap-2">
            <button
              onClick={() => handleOpenSession('MASUK')}
              className={`flex-1 min-w-[140px] py-2.5 px-4 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                sessionOpened && mode === 'MASUK'
                  ? 'bg-[#0F294A] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-[#0F294A] hover:text-white'
              }`}
            >
              Mulai Absensi Masuk
            </button>
            <button
              onClick={() => handleOpenSession('PULANG')}
              className={`flex-1 min-w-[140px] py-2.5 px-4 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                sessionOpened && mode === 'PULANG'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-emerald-600 hover:text-white'
              }`}
            >
              Mulai Absensi Pulang
            </button>
          </div>
        </div>

        {/* Flexible testing & permission toggles */}
        <div className="flex flex-wrap items-center gap-6 pt-1 text-xs text-slate-600 dark:text-slate-400">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={bypassTimeRule}
              onChange={(e) => setBypassTimeRule(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Simulasi Bebas Jam Server (untuk uji coba di luar jam pelajaran)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={allowCrossClass}
              onChange={(e) => setAllowCrossClass(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Izinkan Siswa Lintas Kelas (Izin Khusus)</span>
          </label>
          {settings && (
            <span className="text-slate-500">
              Toleransi terlambat: <strong className="font-mono">{settings.toleransiAbsensi} menit</strong>
            </span>
          )}
        </div>
      </div>

      {/* Scanner & Roster workspace */}
      {sessionOpened && selectedJadwal && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left column: Camera Scanner + Dynamic Session QR + Quick Card Simulator */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {mobileOptimized ? <Smartphone className="w-4 h-4 text-emerald-600" /> : <Camera className="w-4 h-4 text-[#0F294A] dark:text-emerald-400" />}
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    Pemindai QR Siswa ({mode})
                  </h3>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      const nextCam = facingMode === 'environment' ? 'user' : 'environment';
                      setFacingMode(nextCam);
                      if (cameraActive) startScanner(nextCam);
                    }}
                    className="px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                    title="Ganti kamera depan/belakang"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  {cameraActive ? (
                    <button
                      onClick={stopScanner}
                      className="px-3 py-1.5 text-xs font-medium bg-rose-600 text-white rounded-lg flex items-center gap-1.5"
                    >
                      <CameraOff className="w-3.5 h-3.5" /> Matikan
                    </button>
                  ) : (
                    <button
                      onClick={() => startScanner()}
                      className="px-3 py-1.5 text-xs font-medium bg-[#0F294A] text-white rounded-lg flex items-center gap-1.5"
                    >
                      <Camera className="w-3.5 h-3.5" /> Aktifkan Kamera
                    </button>
                  )}
                </div>
              </div>

              <div
                id="qr-camera-region"
                className="w-full min-h-[220px] bg-slate-100 dark:bg-slate-950 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg overflow-hidden flex items-center justify-center text-xs text-slate-500"
              >
                {!cameraActive && 'Klik "Aktifkan Kamera" untuk memindai QR Kartu Siswa'}
              </div>

              {/* Manual token input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (manualQrInput.trim()) {
                    handleScanToken(manualQrInput.trim(), 'Input Token QR');
                    setManualQrInput('');
                  }
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={manualQrInput}
                  onChange={(e) => setManualQrInput(e.target.value)}
                  placeholder="Tempel atau ketik Token QR siswa..."
                  className="flex-1 px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 bg-[#0F294A] text-white text-xs font-semibold rounded-lg whitespace-nowrap"
                >
                  Proses Scan
                </button>
              </form>

              {lastScannedFeedback && (
                <div
                  className={`p-3 rounded-lg border text-xs ${
                    lastScannedFeedback.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
                      : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  <div className="font-semibold">{lastScannedFeedback.message}</div>
                  {lastScannedFeedback.student && (
                    <div className="mt-1 font-mono text-[11px]">
                      {lastScannedFeedback.student.nis} · {lastScannedFeedback.student.kelas} · {lastScannedFeedback.time}
                    </div>
                  )}
                </div>
              )}

              {!navigator.onLine && (
                <div className="flex items-center gap-2 text-xs text-amber-600">
                  <WifiOff className="w-4 h-4" />
                  <span>Anda sedang offline — hasil scan disimpan sementara di perangkat.</span>
                </div>
              )}
            </div>

            {/* Dual QR: Dynamic Session QR */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  <Lock className="w-3.5 h-3.5" />
                  <span>QR Dinamis Sesi ({mode})</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Mengikat pemindaian ke jadwal {selectedJadwal.mataPelajaran} ({selectedJadwal.namaKelas}) agar kartu siswa tidak bisa dipakai di sesi lain.
                </p>
                <div className="mt-2 font-mono text-[10px] text-slate-400 truncate">{sessionQrToken}</div>
                <button
                  onClick={() => refreshDynamicSessionQr(selectedJadwalId, mode)}
                  className="mt-2 text-xs font-medium text-[#0F294A] dark:text-emerald-400 hover:underline"
                >
                  Perbarui QR Sesi
                </button>
              </div>
              {sessionQrDataUrl && (
                <div className="p-2 bg-white border border-slate-200 rounded-lg shrink-0">
                  <img src={sessionQrDataUrl} alt="QR Dinamis Sesi" className="w-24 h-24" />
                </div>
              )}
            </div>

            {/* Instant Test Card Simulator */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex items-center gap-2 mb-2">
                <QrCode className="w-4 h-4 text-[#0F294A] dark:text-emerald-400" />
                <h4 className="font-display text-xs font-bold text-slate-900 dark:text-white">
                  Simulasi Scan Cepat Kartu Siswa ({selectedJadwal.namaKelas})
                </h4>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-3">
                Klik siswa di bawah untuk menguji scan QR masuk/pulang tanpa kamera fisik:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {classStudents.map((st) => (
                  <button
                    key={st.idSiswa}
                    onClick={() => handleScanToken(st.tokenQr, 'Simulasi QR Kartu')}
                    className="px-2.5 py-1.5 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 hover:bg-[#0F294A] hover:text-white dark:hover:bg-emerald-600 transition-colors text-left"
                  >
                    <span className="font-medium">{st.namaSiswa.split(' ').slice(0, 2).join(' ')}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right column: Attendance table */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Daftar Hadir {selectedJadwal.namaKelas} · {selectedJadwal.mataPelajaran}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {selectedJadwal.jamMulai}–{selectedJadwal.jamSelesai} · {records.length} Siswa
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Printer className="w-3.5 h-3.5" /> Cetak Daftar Hadir
                </button>
                <button
                  onClick={handleCloseSession}
                  className="px-3 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-lg flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Tutup Sesi
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari siswa berdasarkan nama atau NIS untuk absensi manual..."
                className="w-full pl-9 pr-4 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-2.5 text-left font-medium">No</th>
                    <th className="py-2.5 px-2.5 text-left font-medium">NIS</th>
                    <th className="py-2.5 px-2.5 text-left font-medium">Nama Siswa</th>
                    <th className="py-2.5 px-2.5 text-left font-medium">Masuk</th>
                    <th className="py-2.5 px-2.5 text-left font-medium">Pulang</th>
                    <th className="py-2.5 px-2.5 text-left font-medium">Status Akhir</th>
                    <th className="py-2.5 px-2.5 text-right font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecords.map((r, idx) => (
                    <tr key={r.idAbsensi} className="border-b border-slate-100 dark:border-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-slate-400">{idx + 1}</td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums">{r.nis}</td>
                      <td className="py-2.5 px-2.5 font-medium text-slate-900 dark:text-white">{r.namaSiswa}</td>
                      <td className="py-2.5 px-2.5">
                        <div className="font-mono tabular-nums">{r.waktuScanMasuk}</div>
                        <div className="text-[11px] text-slate-500">{r.statusMasuk}</div>
                      </td>
                      <td className="py-2.5 px-2.5">
                        <div className="font-mono tabular-nums">{r.waktuScanPulang}</div>
                        <div className="text-[11px] text-slate-500">{r.statusPulang}</div>
                      </td>
                      <td className="py-2.5 px-2.5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                            r.statusAkhir === 'Hadir Lengkap'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : r.statusAkhir === 'Terlambat' || r.statusAkhir === 'Hadir Tidak Lengkap'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              : r.statusAkhir === 'Tidak Hadir'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {r.statusAkhir}
                        </span>
                      </td>
                      <td className="py-2.5 px-2.5 text-right whitespace-nowrap space-x-1.5">
                        <button
                          onClick={() => handleManualCorrection(r)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#0F294A] dark:text-emerald-400 hover:underline"
                        >
                          <ClipboardEdit className="w-3 h-3" /> Koreksi
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredRecords.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        <UserCheck className="w-6 h-6 mx-auto mb-2 opacity-40" />
                        Tidak ada siswa yang sesuai pencarian.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
