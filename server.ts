import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  AbsensiRecord,
  AuthUser,
  Guru,
  JadwalPelajaran,
  Kelas,
  LogAktivitas,
  MataPelajaran,
  Pengaturan,
  PenggunaAccount,
  RekapBulanan,
  Siswa,
  StatusAkhir,
  StatusMasuk,
  StatusPulang,
  UserRole,
  WhatsAppLog,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = IS_VERCEL ? '/tmp' : path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, IS_VERCEL ? 'siakad_absenqr_db.json' : 'database.json');
const PORT = Number(process.env.PORT || 3000);
const TOKEN_SECRET = process.env.APP_SESSION_SECRET || 'SIAKAD_ABSENQR_SESSION_KEY_2026';

interface StoredUser extends PenggunaAccount {
  passwordHash: string;
}

interface DatabaseSchema {
  secretKey: string;
  pengaturan: Pengaturan;
  siswa: Siswa[];
  guru: Guru[];
  kelas: Kelas[];
  mapel: MataPelajaran[];
  jadwal: JadwalPelajaran[];
  absensi: AbsensiRecord[];
  logAktivitas: LogAktivitas[];
  pengguna: StoredUser[];
  whatsappLogs: WhatsAppLog[];
  rekapBulanan: RekapBulanan[];
}

// Mutex lock queue (equivalent to GAS LockService)
let lockChain: Promise<void> = Promise.resolve();
function withLock<T>(fn: () => Promise<T> | T): Promise<T> {
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = lockChain;
  lockChain = prev.then(() => next);
  return prev.then(async () => {
    try {
      return await fn();
    } finally {
      release();
    }
  });
}

// Session revocation set + stateless HMAC token helpers (works across Vercel serverless cold starts)
const revokedTokens = new Set<string>();
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function createSignedToken(user: AuthUser): string {
  const payloadB64 = Buffer.from(JSON.stringify(user), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySignedToken(token: string): AuthUser | undefined {
  if (!token || revokedTokens.has(token)) return undefined;
  const parts = token.split('.');
  if (parts.length !== 2) return undefined;
  const [payloadB64, sig] = parts;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(payloadB64).digest('base64url');
  if (sig.length !== expected.length) return undefined;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return undefined;
  try {
    const user = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as AuthUser;
    if (!user || Date.now() > user.expiresAt) return undefined;
    return user;
  } catch {
    return undefined;
  }
}

function getJakartaNowParts(): { dateStr: string; timeStr: string; hhmm: string; dayName: string } {
  const now = new Date();
  const fmtDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const fmtTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);
  const weekday = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
  }).format(now);
  const capitalizedDay = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return {
    dateStr: fmtDate,
    timeStr: fmtTime,
    hhmm: fmtTime.slice(0, 5),
    dayName: capitalizedDay,
  };
}

function getIndonesianDayForDate(dateStr: string): string {
  const d = new Date(`${dateStr}T08:00:00+07:00`);
  const weekday = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
  }).format(d);
  return weekday.charAt(0).toUpperCase() + weekday.slice(1);
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.replace('.', ':').split(':').map((n) => parseInt(n, 10) || 0);
  return h * 60 + m;
}

function hashPassword(plain: string, secret: string): string {
  return crypto.createHash('sha256').update(`${plain}::${secret}`).digest('hex');
}

function generateQrToken(studentId: string, secret: string): string {
  const nonce = crypto.randomBytes(6).toString('hex').toUpperCase();
  const sig = crypto.createHmac('sha256', secret).update(`${studentId}|${nonce}`).digest('hex').slice(0, 8).toUpperCase();
  return `QR-${nonce}-${sig}`;
}

function signSessionQr(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url').slice(0, 20);
}

function calculateFinalStatus(statusMasuk: StatusMasuk, statusPulang: StatusPulang): StatusAkhir {
  if (statusMasuk === 'Izin' || statusMasuk === 'Sakit' || statusMasuk === 'Dispensasi') {
    return statusMasuk;
  }
  if (statusMasuk === 'Tidak Hadir' || statusMasuk === 'Belum Scan') {
    return 'Tidak Hadir';
  }
  if (statusPulang === 'Sudah Absen Pulang' || statusPulang === 'Pulang Lebih Awal' || statusPulang === 'Dispensasi') {
    return statusMasuk === 'Terlambat' ? 'Terlambat' : 'Hadir Lengkap';
  }
  return 'Hadir Tidak Lengkap';
}

function seedDatabase(forceReset = false): DatabaseSchema {
  if (!forceReset && fs.existsSync(DB_PATH)) {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    return JSON.parse(raw) as DatabaseSchema;
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const secretKey = process.env.APP_SESSION_SECRET || 'SIAKAD_ABSENQR_HASH_SALT_2026';
  const { dateStr, dayName, timeStr } = getJakartaNowParts();

  const pengaturan: Pengaturan = {
    idPengaturan: 'SET-001',
    namaSekolah: 'SMP Negeri 1 Nusantara',
    npsn: '20201234',
    alamat: 'Jl. Pendidikan Raya No. 45, Jakarta Pusat 10110',
    logoSekolah: '/src/assets/images/school_crest_logo_1796808595024.jpg',
    kepalaSekolah: 'Drs. H. Ahmad Fauzi, M.Pd.',
    tahunPelajaran: '2026/2027',
    semester: 'Ganjil',
    zonaWaktu: 'Asia/Jakarta',
    jamBatasTerlambat: '07:10',
    toleransiAbsensi: 10,
    extra: {
      bukaMasukMenit: 15,
      tutupMasukMenit: 30,
      bukaPulangMenit: 15,
      tutupPulangMenit: 30,
      wajibQrDinamisSesi: true,
      izinLintasKelas: false,
      waEnabled: true,
      waProvider: 'fonnte',
      waApiUrl: '',
      waApiToken: '',
      waTemplateMasuk:
        'Yth. Orang Tua/Wali dari {NAMA}, ananda telah melakukan ABSENSI MASUK {MAPEL} ({KELAS}) pukul {WAKTU} dengan status: {STATUS}.',
      waTemplatePulang:
        'Yth. Orang Tua/Wali dari {NAMA}, ananda telah melakukan ABSENSI PULANG {MAPEL} ({KELAS}) pukul {WAKTU} dengan status: {STATUS}.',
      monthlyAutoRecap: true,
    },
  };

  const guru: Guru[] = [
    {
      idGuru: 'GRU-001',
      nip: '198004122005011002',
      namaGuru: 'Budi Santoso, S.Pd.',
      email: 'budi.santoso@smpn1nusantara.sch.id',
      nomorHp: '081234567890',
      foto: '/src/assets/images/teacher_portrait_senior_1796808596513.jpg',
      status: 'Aktif',
    },
    {
      idGuru: 'GRU-002',
      nip: '198509202010012008',
      namaGuru: 'Siti Rahmawati, M.Pd.',
      email: 'siti.rahma@smpn1nusantara.sch.id',
      nomorHp: '081298765432',
      foto: '/src/assets/images/teacher_portrait_senior_1796808596513.jpg',
      status: 'Aktif',
    },
    {
      idGuru: 'GRU-003',
      nip: '198811032014021001',
      namaGuru: 'Hendra Wijaya, S.Si.',
      email: 'hendra.wijaya@smpn1nusantara.sch.id',
      nomorHp: '081345678901',
      foto: '/src/assets/images/teacher_portrait_senior_1796808596513.jpg',
      status: 'Aktif',
    },
  ];

  const pengguna: StoredUser[] = [
    {
      idPengguna: 'USR-001',
      username: 'superadmin',
      passwordHash: hashPassword('admin123', secretKey),
      namaPengguna: 'Administrator Sistem',
      role: 'Super Admin',
      idGuru: '',
      status: 'Aktif',
    },
    {
      idPengguna: 'USR-002',
      username: 'admin',
      passwordHash: hashPassword('admin123', secretKey),
      namaPengguna: 'Staf Tata Usaha',
      role: 'Admin Sekolah',
      idGuru: '',
      status: 'Aktif',
    },
    {
      idPengguna: 'USR-003',
      username: 'guru1',
      passwordHash: hashPassword('guru123', secretKey),
      namaPengguna: 'Budi Santoso, S.Pd.',
      role: 'Guru',
      idGuru: 'GRU-001',
      status: 'Aktif',
    },
    {
      idPengguna: 'USR-004',
      username: 'kepsek',
      passwordHash: hashPassword('kepsek123', secretKey),
      namaPengguna: 'Drs. H. Ahmad Fauzi, M.Pd.',
      role: 'Kepala Sekolah',
      idGuru: '',
      status: 'Aktif',
    },
  ];

  const kelas: Kelas[] = [
    { idKelas: 'KLS-001', tingkat: 'VII', namaKelas: 'VII A', waliKelas: 'Budi Santoso, S.Pd.', tahunPelajaran: '2026/2027', status: 'Aktif' },
    { idKelas: 'KLS-002', tingkat: 'VII', namaKelas: 'VII B', waliKelas: 'Siti Rahmawati, M.Pd.', tahunPelajaran: '2026/2027', status: 'Aktif' },
    { idKelas: 'KLS-003', tingkat: 'VIII', namaKelas: 'VIII A', waliKelas: 'Hendra Wijaya, S.Si.', tahunPelajaran: '2026/2027', status: 'Aktif' },
  ];

  const mapel: MataPelajaran[] = [
    { idMapel: 'MPL-001', kodeMapel: 'MTK', namaMapel: 'Matematika', kkm: 75, status: 'Aktif' },
    { idMapel: 'MPL-002', kodeMapel: 'BIN', namaMapel: 'Bahasa Indonesia', kkm: 78, status: 'Aktif' },
    { idMapel: 'MPL-003', kodeMapel: 'IPA', namaMapel: 'Ilmu Pengetahuan Alam', kkm: 75, status: 'Aktif' },
    { idMapel: 'MPL-004', kodeMapel: 'BIG', namaMapel: 'Bahasa Inggris', kkm: 76, status: 'Aktif' },
  ];

  const siswa: Siswa[] = [
    {
      idSiswa: 'SIS-001',
      nis: '2026001',
      nisn: '0098123401',
      namaSiswa: 'Aisyah Putri Ramadhani',
      jenisKelamin: 'P',
      tempatLahir: 'Jakarta',
      tanggalLahir: '2013-05-14',
      kelas: 'VII A',
      rombel: 'A',
      alamat: 'Jl. Melati No. 12, Jakarta',
      hpOrangTua: '628123456001',
      fotoSiswa: '/src/assets/images/student_portrait_female_1796808596135.jpg',
      tokenQr: generateQrToken('SIS-001', secretKey),
      statusSiswa: 'Aktif',
    },
    {
      idSiswa: 'SIS-002',
      nis: '2026002',
      nisn: '0098123402',
      namaSiswa: 'Muhammad Faiz Al-Farizi',
      jenisKelamin: 'L',
      tempatLahir: 'Bandung',
      tanggalLahir: '2013-07-21',
      kelas: 'VII A',
      rombel: 'A',
      alamat: 'Jl. Kenanga No. 8, Jakarta',
      hpOrangTua: '628123456002',
      fotoSiswa: '/src/assets/images/student_portrait_male_1796808598090.jpg',
      tokenQr: generateQrToken('SIS-002', secretKey),
      statusSiswa: 'Aktif',
    },
    {
      idSiswa: 'SIS-003',
      nis: '2026003',
      nisn: '0098123403',
      namaSiswa: 'Nadia Kusuma Wardani',
      jenisKelamin: 'P',
      tempatLahir: 'Bekasi',
      tanggalLahir: '2013-03-11',
      kelas: 'VII A',
      rombel: 'A',
      alamat: 'Jl. Anggrek No. 5, Jakarta',
      hpOrangTua: '628123456003',
      fotoSiswa: '/src/assets/images/student_portrait_female_1796808596135.jpg',
      tokenQr: generateQrToken('SIS-003', secretKey),
      statusSiswa: 'Aktif',
    },
    {
      idSiswa: 'SIS-004',
      nis: '2026004',
      nisn: '0098123404',
      namaSiswa: 'Rizky Pratama Nugroho',
      jenisKelamin: 'L',
      tempatLahir: 'Depok',
      tanggalLahir: '2013-09-02',
      kelas: 'VII A',
      rombel: 'A',
      alamat: 'Jl. Mawar No. 19, Jakarta',
      hpOrangTua: '628123456004',
      fotoSiswa: '/src/assets/images/student_portrait_male_1796808598090.jpg',
      tokenQr: generateQrToken('SIS-004', secretKey),
      statusSiswa: 'Aktif',
    },
    {
      idSiswa: 'SIS-005',
      nis: '2026005',
      nisn: '0098123405',
      namaSiswa: 'Daffa Maulana Yusuf',
      jenisKelamin: 'L',
      tempatLahir: 'Bogor',
      tanggalLahir: '2013-01-19',
      kelas: 'VII A',
      rombel: 'A',
      alamat: 'Jl. Dahlia No. 10, Jakarta',
      hpOrangTua: '628123456005',
      fotoSiswa: '/src/assets/images/student_portrait_male_1796808598090.jpg',
      tokenQr: generateQrToken('SIS-005', secretKey),
      statusSiswa: 'Aktif',
    },
    {
      idSiswa: 'SIS-006',
      nis: '2026006',
      nisn: '0098123406',
      namaSiswa: 'Zahra Aulia Rahma',
      jenisKelamin: 'P',
      tempatLahir: 'Jakarta',
      tanggalLahir: '2013-11-28',
      kelas: 'VII B',
      rombel: 'B',
      alamat: 'Jl. Cempaka No. 3, Jakarta',
      hpOrangTua: '628123456006',
      fotoSiswa: '/src/assets/images/student_portrait_female_1796808596135.jpg',
      tokenQr: generateQrToken('SIS-006', secretKey),
      statusSiswa: 'Aktif',
    },
    {
      idSiswa: 'SIS-007',
      nis: '2026007',
      nisn: '0098123407',
      namaSiswa: 'Bagas Adriansyah',
      jenisKelamin: 'L',
      tempatLahir: 'Tangerang',
      tanggalLahir: '2013-08-15',
      kelas: 'VII B',
      rombel: 'B',
      alamat: 'Jl. Flamboyan No. 22, Jakarta',
      hpOrangTua: '628123456007',
      fotoSiswa: '/src/assets/images/student_portrait_male_1796808598090.jpg',
      tokenQr: generateQrToken('SIS-007', secretKey),
      statusSiswa: 'Aktif',
    },
    {
      idSiswa: 'SIS-008',
      nis: '2025012',
      nisn: '0088123408',
      namaSiswa: 'Salsa Bila Khairunnisa',
      jenisKelamin: 'P',
      tempatLahir: 'Jakarta',
      tanggalLahir: '2012-04-09',
      kelas: 'VIII A',
      rombel: 'A',
      alamat: 'Jl. Teratai No. 14, Jakarta',
      hpOrangTua: '628123456008',
      fotoSiswa: '/src/assets/images/student_portrait_female_1796808596135.jpg',
      tokenQr: generateQrToken('SIS-008', secretKey),
      statusSiswa: 'Aktif',
    },
  ];

  const jadwal: JadwalPelajaran[] = [
    {
      idJadwal: 'JDW-001',
      hari: dayName,
      idKelas: 'KLS-001',
      namaKelas: 'VII A',
      idMapel: 'MPL-001',
      mataPelajaran: 'Matematika',
      idGuru: 'GRU-001',
      namaGuru: 'Budi Santoso, S.Pd.',
      jamMulai: '07:00',
      jamSelesai: '09:00',
      tahunPelajaran: '2026/2027',
      semester: 'Ganjil',
      status: 'Aktif',
    },
    {
      idJadwal: 'JDW-002',
      hari: dayName,
      idKelas: 'KLS-001',
      namaKelas: 'VII A',
      idMapel: 'MPL-002',
      mataPelajaran: 'Bahasa Indonesia',
      idGuru: 'GRU-002',
      namaGuru: 'Siti Rahmawati, M.Pd.',
      jamMulai: '09:00',
      jamSelesai: '11:00',
      tahunPelajaran: '2026/2027',
      semester: 'Ganjil',
      status: 'Aktif',
    },
    {
      idJadwal: 'JDW-003',
      hari: dayName,
      idKelas: 'KLS-001',
      namaKelas: 'VII A',
      idMapel: 'MPL-003',
      mataPelajaran: 'Ilmu Pengetahuan Alam',
      idGuru: 'GRU-003',
      namaGuru: 'Hendra Wijaya, S.Si.',
      jamMulai: '11:00',
      jamSelesai: '12:30',
      tahunPelajaran: '2026/2027',
      semester: 'Ganjil',
      status: 'Aktif',
    },
    {
      idJadwal: 'JDW-004',
      hari: dayName,
      idKelas: 'KLS-002',
      namaKelas: 'VII B',
      idMapel: 'MPL-001',
      mataPelajaran: 'Matematika',
      idGuru: 'GRU-001',
      namaGuru: 'Budi Santoso, S.Pd.',
      jamMulai: '09:15',
      jamSelesai: '11:15',
      tahunPelajaran: '2026/2027',
      semester: 'Ganjil',
      status: 'Aktif',
    },
    {
      idJadwal: 'JDW-005',
      hari: dayName,
      idKelas: 'KLS-003',
      namaKelas: 'VIII A',
      idMapel: 'MPL-003',
      mataPelajaran: 'Ilmu Pengetahuan Alam',
      idGuru: 'GRU-003',
      namaGuru: 'Hendra Wijaya, S.Si.',
      jamMulai: '07:00',
      jamSelesai: '08:30',
      tahunPelajaran: '2026/2027',
      semester: 'Ganjil',
      status: 'Aktif',
    },
  ];

  // Seed historical & today attendance rows so dashboards/charts/reports work immediately
  const absensi: AbsensiRecord[] = [
    {
      idAbsensi: `ABS-${dateStr.replace(/-/g, '')}-JDW-001-SIS-001`,
      tanggal: dateStr,
      idSiswa: 'SIS-001',
      nis: '2026001',
      namaSiswa: 'Aisyah Putri Ramadhani',
      idKelas: 'KLS-001',
      namaKelas: 'VII A',
      idJadwal: 'JDW-001',
      mataPelajaran: 'Matematika',
      idGuru: 'GRU-001',
      namaGuru: 'Budi Santoso, S.Pd.',
      jamMulai: '07:00',
      jamSelesai: '09:00',
      waktuScanMasuk: '06:57:12',
      statusMasuk: 'Hadir',
      waktuScanPulang: '09:02:05',
      statusPulang: 'Sudah Absen Pulang',
      statusAkhir: 'Hadir Lengkap',
      keterangan: '',
      metodeAbsensi: 'QR Code',
    },
    {
      idAbsensi: `ABS-${dateStr.replace(/-/g, '')}-JDW-001-SIS-002`,
      tanggal: dateStr,
      idSiswa: 'SIS-002',
      nis: '2026002',
      namaSiswa: 'Muhammad Faiz Al-Farizi',
      idKelas: 'KLS-001',
      namaKelas: 'VII A',
      idJadwal: 'JDW-001',
      mataPelajaran: 'Matematika',
      idGuru: 'GRU-001',
      namaGuru: 'Budi Santoso, S.Pd.',
      jamMulai: '07:00',
      jamSelesai: '09:00',
      waktuScanMasuk: '07:14:40',
      statusMasuk: 'Terlambat',
      waktuScanPulang: '09:01:33',
      statusPulang: 'Sudah Absen Pulang',
      statusAkhir: 'Terlambat',
      keterangan: 'Terlambat 14 menit',
      metodeAbsensi: 'QR Code',
    },
    {
      idAbsensi: `ABS-${dateStr.replace(/-/g, '')}-JDW-001-SIS-003`,
      tanggal: dateStr,
      idSiswa: 'SIS-003',
      nis: '2026003',
      namaSiswa: 'Nadia Kusuma Wardani',
      idKelas: 'KLS-001',
      namaKelas: 'VII A',
      idJadwal: 'JDW-001',
      mataPelajaran: 'Matematika',
      idGuru: 'GRU-001',
      namaGuru: 'Budi Santoso, S.Pd.',
      jamMulai: '07:00',
      jamSelesai: '09:00',
      waktuScanMasuk: '06:58:50',
      statusMasuk: 'Hadir',
      waktuScanPulang: '-',
      statusPulang: 'Belum Absen Pulang',
      statusAkhir: 'Hadir Tidak Lengkap',
      keterangan: '',
      metodeAbsensi: 'QR Code',
    },
    {
      idAbsensi: `ABS-${dateStr.replace(/-/g, '')}-JDW-001-SIS-004`,
      tanggal: dateStr,
      idSiswa: 'SIS-004',
      nis: '2026004',
      namaSiswa: 'Rizky Pratama Nugroho',
      idKelas: 'KLS-001',
      namaKelas: 'VII A',
      idJadwal: 'JDW-001',
      mataPelajaran: 'Matematika',
      idGuru: 'GRU-001',
      namaGuru: 'Budi Santoso, S.Pd.',
      jamMulai: '07:00',
      jamSelesai: '09:00',
      waktuScanMasuk: '-',
      statusMasuk: 'Izin',
      waktuScanPulang: '-',
      statusPulang: 'Belum Absen Pulang',
      statusAkhir: 'Izin',
      keterangan: 'Mengikuti lomba olimpiade sains',
      metodeAbsensi: 'Manual',
    },
    {
      idAbsensi: `ABS-${dateStr.replace(/-/g, '')}-JDW-001-SIS-005`,
      tanggal: dateStr,
      idSiswa: 'SIS-005',
      nis: '2026005',
      namaSiswa: 'Daffa Maulana Yusuf',
      idKelas: 'KLS-001',
      namaKelas: 'VII A',
      idJadwal: 'JDW-001',
      mataPelajaran: 'Matematika',
      idGuru: 'GRU-001',
      namaGuru: 'Budi Santoso, S.Pd.',
      jamMulai: '07:00',
      jamSelesai: '09:00',
      waktuScanMasuk: '-',
      statusMasuk: 'Belum Scan',
      waktuScanPulang: '-',
      statusPulang: 'Belum Absen Pulang',
      statusAkhir: 'Belum Selesai',
      keterangan: '',
      metodeAbsensi: 'Sistem',
    },
    {
      idAbsensi: `ABS-${dateStr.replace(/-/g, '')}-JDW-005-SIS-008`,
      tanggal: dateStr,
      idSiswa: 'SIS-008',
      nis: '2025012',
      namaSiswa: 'Salsa Bila Khairunnisa',
      idKelas: 'KLS-003',
      namaKelas: 'VIII A',
      idJadwal: 'JDW-005',
      mataPelajaran: 'Ilmu Pengetahuan Alam',
      idGuru: 'GRU-003',
      namaGuru: 'Hendra Wijaya, S.Si.',
      jamMulai: '07:00',
      jamSelesai: '08:30',
      waktuScanMasuk: '06:55:19',
      statusMasuk: 'Hadir',
      waktuScanPulang: '08:31:02',
      statusPulang: 'Sudah Absen Pulang',
      statusAkhir: 'Hadir Lengkap',
      keterangan: '',
      metodeAbsensi: 'QR Code',
    },
  ];

  // Add past 5 days records for trend analytics
  for (let dOffset = 1; dOffset <= 5; dOffset++) {
    const past = new Date(Date.now() - dOffset * 86400000);
    const pastStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(past);
    siswa.slice(0, 5).forEach((st, idx) => {
      const isLate = (idx + dOffset) % 5 === 0;
      const isAbsent = (idx + dOffset) % 7 === 0;
      absensi.push({
        idAbsensi: `ABS-${pastStr.replace(/-/g, '')}-JDW-001-${st.idSiswa}`,
        tanggal: pastStr,
        idSiswa: st.idSiswa,
        nis: st.nis,
        namaSiswa: st.namaSiswa,
        idKelas: 'KLS-001',
        namaKelas: 'VII A',
        idJadwal: 'JDW-001',
        mataPelajaran: 'Matematika',
        idGuru: 'GRU-001',
        namaGuru: 'Budi Santoso, S.Pd.',
        jamMulai: '07:00',
        jamSelesai: '09:00',
        waktuScanMasuk: isAbsent ? '-' : isLate ? '07:13:00' : '06:57:00',
        statusMasuk: isAbsent ? 'Sakit' : isLate ? 'Terlambat' : 'Hadir',
        waktuScanPulang: isAbsent ? '-' : '09:01:00',
        statusPulang: isAbsent ? 'Belum Absen Pulang' : 'Sudah Absen Pulang',
        statusAkhir: isAbsent ? 'Sakit' : isLate ? 'Terlambat' : 'Hadir Lengkap',
        keterangan: isAbsent ? 'Surat keterangan orang tua' : '',
        metodeAbsensi: isAbsent ? 'Manual' : 'QR Code',
      });
    });
  }

  const db: DatabaseSchema = {
    secretKey,
    pengaturan,
    siswa,
    guru,
    kelas,
    mapel,
    jadwal,
    absensi,
    logAktivitas: [
      {
        idLog: `LOG-${Date.now()}`,
        waktu: `${dateStr} ${timeStr}`,
        pengguna: 'Sistem',
        aktivitas: 'SETUP_DATABASE',
        keterangan: 'Inisialisasi skema database dan data awal berhasil',
        deviceInfo: 'Server',
      },
    ],
    pengguna,
    whatsappLogs: [
      {
        id: 'WA-001',
        waktu: `${dateStr} 06:57:13`,
        siswa: 'Aisyah Putri Ramadhani',
        hpOrangTua: '628123456001',
        pesan: 'Yth. Orang Tua/Wali dari Aisyah Putri Ramadhani, ananda telah melakukan ABSENSI MASUK Matematika (VII A) pukul 06:57:12 dengan status: Hadir.',
        statusKirim: 'Simulasi Lokal',
      },
    ],
    rekapBulanan: [],
  };

  saveDatabase(db);
  return db;
}

function loadDatabase(): DatabaseSchema {
  if (!fs.existsSync(DB_PATH)) {
    return seedDatabase(false);
  }
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf-8')) as DatabaseSchema;
}

function saveDatabase(db: DatabaseSchema): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

function appendLog(db: DatabaseSchema, pengguna: string, aktivitas: string, keterangan: string, deviceInfo = 'Web Browser'): void {
  const { dateStr, timeStr } = getJakartaNowParts();
  db.logAktivitas.unshift({
    idLog: `LOG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    waktu: `${dateStr} ${timeStr}`,
    pengguna,
    aktivitas,
    keterangan,
    deviceInfo,
  });
  if (db.logAktivitas.length > 300) {
    db.logAktivitas = db.logAktivitas.slice(0, 300);
  }
}

async function dispatchWhatsApp(
  db: DatabaseSchema,
  student: Siswa,
  jadwal: JadwalPelajaran,
  mode: 'MASUK' | 'PULANG',
  waktu: string,
  status: string,
): Promise<void> {
  const ex = db.pengaturan.extra;
  if (!ex.waEnabled || !student.hpOrangTua) return;

  const tpl = mode === 'MASUK' ? ex.waTemplateMasuk : ex.waTemplatePulang;
  const pesan = (tpl || '')
    .replace('{NAMA}', student.namaSiswa)
    .replace('{KELAS}', jadwal.namaKelas)
    .replace('{MAPEL}', jadwal.mataPelajaran)
    .replace('{WAKTU}', waktu)
    .replace('{STATUS}', status);

  const { dateStr, timeStr } = getJakartaNowParts();
  let statusKirim: WhatsAppLog['statusKirim'] = 'Simulasi Lokal';

  if (ex.waApiUrl && ex.waApiUrl.startsWith('http')) {
    try {
      const resp = await fetch(ex.waApiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(ex.waApiToken ? { Authorization: ex.waApiToken } : {}),
        },
        body: JSON.stringify({ target: student.hpOrangTua, message: pesan }),
      });
      statusKirim = resp.ok ? 'Terkirim' : 'Gagal';
    } catch {
      statusKirim = 'Gagal';
    }
  }

  db.whatsappLogs.unshift({
    id: `WA-${Date.now()}`,
    waktu: `${dateStr} ${timeStr}`,
    siswa: student.namaSiswa,
    hpOrangTua: student.hpOrangTua,
    pesan,
    statusKirim,
  });
  if (db.whatsappLogs.length > 100) db.whatsappLogs = db.whatsappLogs.slice(0, 100);
}

interface AuthedRequest extends Request {
  user?: AuthUser;
}

function authMiddleware(allowedRoles?: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : (req.query.token as string) || '';
    const user = verifySignedToken(token);
    if (!user) {
      res.status(401).json({ success: false, message: 'Sesi berakhir atau tidak valid. Silakan login kembali.' });
      return;
    }
    if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
      res.status(403).json({ success: false, message: `Akses ditolak untuk peran ${user.role}.` });
      return;
    }
    req.user = user;
    next();
  };
}

export function createExpressApp() {
  seedDatabase(false);
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // ==================== AUTH ROUTES ====================
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const { username, password } = req.body || {};
    if (!username || !password) {
      res.status(400).json({ success: false, message: 'Username dan password wajib diisi.' });
      return;
    }
    const db = loadDatabase();
    const targetHash = hashPassword(String(password).trim(), db.secretKey);
    const uname = String(username).trim().toLowerCase();
    const found = db.pengguna.find((u) => u.username.toLowerCase() === uname && u.status === 'Aktif');

    if (!found) {
      res.status(401).json({ success: false, message: 'Akun tidak ditemukan atau nonaktif.' });
      return;
    }
    if (found.passwordHash !== targetHash) {
      appendLog(db, uname, 'LOGIN_GAGAL', 'Password tidak sesuai', req.headers['user-agent'] || 'Browser');
      saveDatabase(db);
      res.status(401).json({ success: false, message: 'Password tidak sesuai.' });
      return;
    }

    const authUser: AuthUser = {
      idPengguna: found.idPengguna,
      username: found.username,
      nama: found.namaPengguna,
      role: found.role,
      idGuru: found.idGuru,
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    const token = createSignedToken(authUser);
    appendLog(db, `${found.namaPengguna} (${found.role})`, 'LOGIN', 'Berhasil masuk ke sistem', req.headers['user-agent'] || 'Browser');
    saveDatabase(db);

    res.json({ success: true, token, user: authUser });
  });

  app.post('/api/auth/logout', authMiddleware(), (req: AuthedRequest, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (token) revokedTokens.add(token);
    res.json({ success: true });
  });

  app.get('/api/auth/me', authMiddleware(), (req: AuthedRequest, res: Response) => {
    res.json({ success: true, user: req.user });
  });

  // ==================== SETUP DATABASE ====================
  app.post('/api/setup-database', authMiddleware(['Super Admin']), (req: AuthedRequest, res: Response) => {
    const reset = Boolean(req.body?.reset);
    const db = seedDatabase(reset);
    appendLog(db, req.user!.nama, 'SETUP_DATABASE', reset ? 'Reset database & seed data awal' : 'Verifikasi struktur database');
    saveDatabase(db);
    res.json({
      success: true,
      message: reset
        ? 'Database berhasil diinisialisasi ulang beserta 10 sheet dan data contoh.'
        : 'Struktur database terverifikasi lengkap (9 tabel utama + Rekap Bulanan).',
    });
  });

  // ==================== DASHBOARD ====================
  app.get('/api/dashboard', authMiddleware(), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const { dateStr, dayName } = getJakartaNowParts();
    const activeStudents = db.siswa.filter((s) => s.statusSiswa === 'Aktif');
    const activeTeachers = db.guru.filter((g) => g.status === 'Aktif');
    const activeClasses = db.kelas.filter((k) => k.status === 'Aktif');
    const schedulesToday = db.jadwal.filter((j) => j.status === 'Aktif' && j.hari === dayName);
    const todayRecords = db.absensi.filter((a) => a.tanggal === dateStr);

    const counts = {
      hadir: todayRecords.filter((r) => r.statusMasuk === 'Hadir').length,
      terlambat: todayRecords.filter((r) => r.statusMasuk === 'Terlambat').length,
      izin: todayRecords.filter((r) => r.statusMasuk === 'Izin').length,
      sakit: todayRecords.filter((r) => r.statusMasuk === 'Sakit').length,
      tidakHadir: todayRecords.filter((r) => r.statusMasuk === 'Tidak Hadir').length,
      belumPulang: todayRecords.filter(
        (r) => (r.statusMasuk === 'Hadir' || r.statusMasuk === 'Terlambat') && r.statusPulang === 'Belum Absen Pulang',
      ).length,
    };

    // Percentage per class
    const byClass = activeClasses.map((k) => {
      const recs = todayRecords.filter((r) => r.namaKelas === k.namaKelas);
      const present = recs.filter((r) => r.statusMasuk === 'Hadir' || r.statusMasuk === 'Terlambat').length;
      return {
        kelas: k.namaKelas,
        total: recs.length || activeStudents.filter((s) => s.kelas === k.namaKelas).length,
        hadir: present,
        persen: recs.length ? Math.round((present / recs.length) * 100) : 0,
      };
    });

    // Attendance per subject
    const bySubjectMap = new Map<string, { hadir: number; tidakHadir: number }>();
    todayRecords.forEach((r) => {
      const cur = bySubjectMap.get(r.mataPelajaran) || { hadir: 0, tidakHadir: 0 };
      if (r.statusMasuk === 'Hadir' || r.statusMasuk === 'Terlambat') cur.hadir++;
      else cur.tidakHadir++;
      bySubjectMap.set(r.mataPelajaran, cur);
    });
    const bySubject = Array.from(bySubjectMap.entries()).map(([mapel, val]) => ({ mapel, ...val }));

    // Weekly trend (last 6 dates)
    const dates = Array.from(new Set(db.absensi.map((a) => a.tanggal))).sort().slice(-7);
    const weeklyTrend = dates.map((d) => {
      const recs = db.absensi.filter((a) => a.tanggal === d);
      const present = recs.filter((r) => r.statusMasuk === 'Hadir' || r.statusMasuk === 'Terlambat').length;
      return {
        tanggal: d,
        hadir: present,
        persen: recs.length ? Math.round((present / recs.length) * 100) : 0,
      };
    });

    const pendingCheckout = todayRecords.filter(
      (r) => (r.statusMasuk === 'Hadir' || r.statusMasuk === 'Terlambat') && r.statusPulang === 'Belum Absen Pulang',
    );

    res.json({
      success: true,
      today: dateStr,
      dayName,
      totals: {
        siswaAktif: activeStudents.length,
        guruAktif: activeTeachers.length,
        kelasAktif: activeClasses.length,
        sesiHariIni: schedulesToday.length,
      },
      counts,
      byClass,
      bySubject,
      weeklyTrend,
      schedulesToday,
      pendingCheckout,
      recentScans: todayRecords.slice(0, 8),
    });
  });

  // ==================== MASTER DATA ====================
  app.get('/api/master', authMiddleware(), (_req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    res.json({
      success: true,
      settings: db.pengaturan,
      kelas: db.kelas,
      mapel: db.mapel,
      guru: db.guru,
      jadwal: db.jadwal,
    });
  });

  app.get('/api/students', authMiddleware(), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const search = String(req.query.search || '').toLowerCase();
    const kelas = String(req.query.kelas || '');
    const status = String(req.query.status || '');
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const pageSize = Math.max(1, Math.min(500, parseInt(String(req.query.pageSize || '12'), 10)));

    const filtered = db.siswa.filter((s) => {
      const matchQ =
        !search ||
        s.namaSiswa.toLowerCase().includes(search) ||
        s.nis.toLowerCase().includes(search) ||
        s.nisn.toLowerCase().includes(search);
      const matchK = !kelas || s.kelas === kelas;
      const matchS = !status || s.statusSiswa === status;
      return matchQ && matchK && matchS;
    });

    const total = filtered.length;
    const rows = filtered.slice((page - 1) * pageSize, page * pageSize);
    res.json({ success: true, total, page, pageSize, rows });
  });

  app.post('/api/students', authMiddleware(['Super Admin', 'Admin Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const body = req.body as Partial<Siswa>;
    if (!body.nis || !body.namaSiswa || !body.kelas) {
      res.status(400).json({ success: false, message: 'NIS, Nama Siswa, dan Kelas wajib diisi.' });
      return;
    }
    const idSiswa = body.idSiswa || `SIS-${Date.now()}`;
    const existingIdx = db.siswa.findIndex((s) => s.idSiswa === idSiswa);
    const defaultPhoto =
      body.jenisKelamin === 'P'
        ? '/src/assets/images/student_portrait_female_1796808596135.jpg'
        : '/src/assets/images/student_portrait_male_1796808598090.jpg';

    const record: Siswa = {
      idSiswa,
      nis: String(body.nis),
      nisn: String(body.nisn || ''),
      namaSiswa: String(body.namaSiswa),
      jenisKelamin: body.jenisKelamin === 'P' ? 'P' : 'L',
      tempatLahir: String(body.tempatLahir || ''),
      tanggalLahir: String(body.tanggalLahir || ''),
      kelas: String(body.kelas),
      rombel: String(body.rombel || body.kelas.split(' ').slice(-1)[0] || 'A'),
      alamat: String(body.alamat || ''),
      hpOrangTua: String(body.hpOrangTua || ''),
      fotoSiswa: body.fotoSiswa || defaultPhoto,
      tokenQr:
        existingIdx >= 0
          ? db.siswa[existingIdx].tokenQr
          : generateQrToken(idSiswa, db.secretKey),
      statusSiswa: (body.statusSiswa as Siswa['statusSiswa']) || 'Aktif',
    };

    if (existingIdx >= 0) {
      db.siswa[existingIdx] = record;
      appendLog(db, req.user!.nama, 'UBAH_SISWA', `${record.namaSiswa} (${record.nis})`);
    } else {
      db.siswa.unshift(record);
      appendLog(db, req.user!.nama, 'TAMBAH_SISWA', `${record.namaSiswa} (${record.nis})`);
    }
    saveDatabase(db);
    res.json({ success: true, student: record });
  });

  app.post('/api/students/:id/regenerate-qr', authMiddleware(['Super Admin', 'Admin Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const student = db.siswa.find((s) => s.idSiswa === req.params.id);
    if (!student) {
      res.status(404).json({ success: false, message: 'Siswa tidak ditemukan.' });
      return;
    }
    student.tokenQr = generateQrToken(student.idSiswa, db.secretKey);
    appendLog(db, req.user!.nama, 'REGENERATE_QR', `Token QR diperbarui untuk ${student.namaSiswa}`);
    saveDatabase(db);
    res.json({ success: true, tokenQr: student.tokenQr, student });
  });

  app.post('/api/students/regenerate-bulk', authMiddleware(['Super Admin', 'Admin Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    let count = 0;
    db.siswa.forEach((s) => {
      if (!s.tokenQr || req.body?.forceAll) {
        s.tokenQr = generateQrToken(s.idSiswa, db.secretKey);
        count++;
      }
    });
    appendLog(db, req.user!.nama, 'GENERATE_QR_MASSAL', `${count} token QR siswa diperbarui`);
    saveDatabase(db);
    res.json({ success: true, count });
  });

  app.post('/api/students/import', authMiddleware(['Super Admin', 'Admin Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    let imported = 0;
    rows.forEach((r: Record<string, unknown>, idx: number) => {
      const nis = String(r.NIS || r.nis || '').trim();
      const nama = String(r['Nama Siswa'] || r.namaSiswa || r.Nama || '').trim();
      const kelas = String(r.Kelas || r.kelas || 'VII A').trim();
      if (!nis || !nama) return;
      const id = `SIS-${Date.now()}-${idx}`;
      const jk = String(r['Jenis Kelamin'] || r.jenisKelamin || 'L').toUpperCase().startsWith('P') ? 'P' : 'L';
      db.siswa.push({
        idSiswa: id,
        nis,
        nisn: String(r.NISN || r.nisn || ''),
        namaSiswa: nama,
        jenisKelamin: jk,
        tempatLahir: String(r['Tempat Lahir'] || r.tempatLahir || ''),
        tanggalLahir: String(r['Tanggal Lahir'] || r.tanggalLahir || ''),
        kelas,
        rombel: String(r.Rombel || r.rombel || kelas.split(' ').slice(-1)[0] || 'A'),
        alamat: String(r.Alamat || r.alamat || ''),
        hpOrangTua: String(r['Nomor HP Orang Tua'] || r.hpOrangTua || ''),
        fotoSiswa:
          jk === 'P'
            ? '/src/assets/images/student_portrait_female_1796808596135.jpg'
            : '/src/assets/images/student_portrait_male_1796808598090.jpg',
        tokenQr: generateQrToken(id, db.secretKey),
        statusSiswa: 'Aktif',
      });
      imported++;
    });
    appendLog(db, req.user!.nama, 'IMPORT_SISWA', `Mengimpor ${imported} data siswa dari Excel`);
    saveDatabase(db);
    res.json({ success: true, imported });
  });

  app.delete('/api/students/:id', authMiddleware(['Super Admin', 'Admin Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const idx = db.siswa.findIndex((s) => s.idSiswa === req.params.id);
    if (idx === -1) {
      res.status(404).json({ success: false, message: 'Siswa tidak ditemukan.' });
      return;
    }
    const [removed] = db.siswa.splice(idx, 1);
    appendLog(db, req.user!.nama, 'HAPUS_SISWA', removed.namaSiswa);
    saveDatabase(db);
    res.json({ success: true });
  });

  // CRUD Teachers
  app.post('/api/teachers', authMiddleware(['Super Admin', 'Admin Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const b = req.body as Partial<Guru>;
    if (!b.namaGuru || !b.nip) {
      res.status(400).json({ success: false, message: 'NIP dan Nama Guru wajib diisi.' });
      return;
    }
    const idGuru = b.idGuru || `GRU-${Date.now()}`;
    const idx = db.guru.findIndex((g) => g.idGuru === idGuru);
    const rec: Guru = {
      idGuru,
      nip: String(b.nip),
      namaGuru: String(b.namaGuru),
      email: String(b.email || ''),
      nomorHp: String(b.nomorHp || ''),
      foto: b.foto || '/src/assets/images/teacher_portrait_senior_1796808596513.jpg',
      status: (b.status as Guru['status']) || 'Aktif',
    };
    if (idx >= 0) db.guru[idx] = rec;
    else db.guru.push(rec);
    appendLog(db, req.user!.nama, 'SIMPAN_GURU', rec.namaGuru);
    saveDatabase(db);
    res.json({ success: true, teacher: rec });
  });

  app.delete('/api/teachers/:id', authMiddleware(['Super Admin', 'Admin Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    db.guru = db.guru.filter((g) => g.idGuru !== req.params.id);
    saveDatabase(db);
    res.json({ success: true });
  });

  // CRUD Classes
  app.post('/api/classes', authMiddleware(['Super Admin', 'Admin Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const b = req.body as Partial<Kelas>;
    if (!b.namaKelas || !b.tingkat) {
      res.status(400).json({ success: false, message: 'Tingkat dan Nama Kelas wajib diisi.' });
      return;
    }
    const idKelas = b.idKelas || `KLS-${Date.now()}`;
    const idx = db.kelas.findIndex((k) => k.idKelas === idKelas);
    const rec: Kelas = {
      idKelas,
      tingkat: String(b.tingkat),
      namaKelas: String(b.namaKelas),
      waliKelas: String(b.waliKelas || ''),
      tahunPelajaran: String(b.tahunPelajaran || db.pengaturan.tahunPelajaran),
      status: (b.status as Kelas['status']) || 'Aktif',
    };
    if (idx >= 0) db.kelas[idx] = rec;
    else db.kelas.push(rec);
    saveDatabase(db);
    res.json({ success: true, kelas: rec });
  });

  app.delete('/api/classes/:id', authMiddleware(['Super Admin', 'Admin Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    db.kelas = db.kelas.filter((k) => k.idKelas !== req.params.id);
    saveDatabase(db);
    res.json({ success: true });
  });

  // CRUD Subjects
  app.post('/api/subjects', authMiddleware(['Super Admin', 'Admin Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const b = req.body as Partial<MataPelajaran>;
    if (!b.kodeMapel || !b.namaMapel) {
      res.status(400).json({ success: false, message: 'Kode dan Nama Mapel wajib diisi.' });
      return;
    }
    const idMapel = b.idMapel || `MPL-${Date.now()}`;
    const idx = db.mapel.findIndex((m) => m.idMapel === idMapel);
    const rec: MataPelajaran = {
      idMapel,
      kodeMapel: String(b.kodeMapel).toUpperCase(),
      namaMapel: String(b.namaMapel),
      kkm: Number(b.kkm || 75),
      status: (b.status as MataPelajaran['status']) || 'Aktif',
    };
    if (idx >= 0) db.mapel[idx] = rec;
    else db.mapel.push(rec);
    saveDatabase(db);
    res.json({ success: true, mapel: rec });
  });

  app.delete('/api/subjects/:id', authMiddleware(['Super Admin', 'Admin Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    db.mapel = db.mapel.filter((m) => m.idMapel !== req.params.id);
    saveDatabase(db);
    res.json({ success: true });
  });

  // CRUD Schedules with conflict check
  app.post('/api/schedules', authMiddleware(['Super Admin', 'Admin Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const b = req.body as Partial<JadwalPelajaran>;
    if (!b.hari || !b.idKelas || !b.idMapel || !b.idGuru || !b.jamMulai || !b.jamSelesai) {
      res.status(400).json({ success: false, message: 'Lengkapi hari, kelas, mapel, guru, dan jam pelajaran.' });
      return;
    }
    const newStart = timeToMinutes(b.jamMulai);
    const newEnd = timeToMinutes(b.jamSelesai);
    if (newEnd <= newStart) {
      res.status(400).json({ success: false, message: 'Jam selesai harus lebih besar dari jam mulai.' });
      return;
    }

    for (const j of db.jadwal) {
      if (j.idJadwal === b.idJadwal || j.status !== 'Aktif' || j.hari !== b.hari) continue;
      const overlap = newStart < timeToMinutes(j.jamSelesai) && newEnd > timeToMinutes(j.jamMulai);
      if (overlap) {
        if (j.idGuru === b.idGuru) {
          res.status(409).json({
            success: false,
            message: `Jadwal bentrok: Guru ${j.namaGuru} sudah mengajar di kelas ${j.namaKelas} (${j.jamMulai}–${j.jamSelesai}).`,
          });
          return;
        }
        if (j.idKelas === b.idKelas) {
          res.status(409).json({
            success: false,
            message: `Jadwal bentrok: Kelas ${j.namaKelas} sudah memiliki mapel ${j.mataPelajaran} (${j.jamMulai}–${j.jamSelesai}).`,
          });
          return;
        }
      }
    }

    const kelasObj = db.kelas.find((k) => k.idKelas === b.idKelas);
    const mapelObj = db.mapel.find((m) => m.idMapel === b.idMapel);
    const guruObj = db.guru.find((g) => g.idGuru === b.idGuru);

    const idJadwal = b.idJadwal || `JDW-${Date.now()}`;
    const rec: JadwalPelajaran = {
      idJadwal,
      hari: String(b.hari),
      idKelas: String(b.idKelas),
      namaKelas: kelasObj?.namaKelas || String(b.namaKelas || ''),
      idMapel: String(b.idMapel),
      mataPelajaran: mapelObj?.namaMapel || String(b.mataPelajaran || ''),
      idGuru: String(b.idGuru),
      namaGuru: guruObj?.namaGuru || String(b.namaGuru || ''),
      jamMulai: String(b.jamMulai),
      jamSelesai: String(b.jamSelesai),
      tahunPelajaran: String(b.tahunPelajaran || db.pengaturan.tahunPelajaran),
      semester: String(b.semester || db.pengaturan.semester),
      status: (b.status as JadwalPelajaran['status']) || 'Aktif',
    };

    const idx = db.jadwal.findIndex((j) => j.idJadwal === idJadwal);
    if (idx >= 0) db.jadwal[idx] = rec;
    else db.jadwal.push(rec);
    appendLog(db, req.user!.nama, 'SIMPAN_JADWAL', `${rec.hari} ${rec.jamMulai}-${rec.jamSelesai} ${rec.namaKelas} (${rec.mataPelajaran})`);
    saveDatabase(db);
    res.json({ success: true, jadwal: rec });
  });

  app.delete('/api/schedules/:id', authMiddleware(['Super Admin', 'Admin Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    db.jadwal = db.jadwal.filter((j) => j.idJadwal !== req.params.id);
    saveDatabase(db);
    res.json({ success: true });
  });

  // Users & Settings
  app.get('/api/users', authMiddleware(['Super Admin']), (_req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const safeUsers: PenggunaAccount[] = db.pengguna.map(({ passwordHash: _ph, ...rest }) => rest);
    res.json({ success: true, users: safeUsers });
  });

  app.post('/api/users', authMiddleware(['Super Admin']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const { idPengguna, username, password, namaPengguna, role, idGuru, status } = req.body || {};
    if (!username || !namaPengguna || !role) {
      res.status(400).json({ success: false, message: 'Username, nama pengguna, dan role wajib diisi.' });
      return;
    }
    const id = idPengguna || `USR-${Date.now()}`;
    const idx = db.pengguna.findIndex((u) => u.idPengguna === id);
    if (idx >= 0) {
      db.pengguna[idx] = {
        ...db.pengguna[idx],
        username: String(username),
        namaPengguna: String(namaPengguna),
        role,
        idGuru: idGuru || '',
        status: status || 'Aktif',
        ...(password ? { passwordHash: hashPassword(String(password), db.secretKey) } : {}),
      };
    } else {
      if (!password) {
        res.status(400).json({ success: false, message: 'Password wajib diisi untuk akun baru.' });
        return;
      }
      db.pengguna.push({
        idPengguna: id,
        username: String(username),
        passwordHash: hashPassword(String(password), db.secretKey),
        namaPengguna: String(namaPengguna),
        role,
        idGuru: idGuru || '',
        status: status || 'Aktif',
      });
    }
    appendLog(db, req.user!.nama, 'SIMPAN_PENGGUNA', `${username} (${role})`);
    saveDatabase(db);
    res.json({ success: true });
  });

  app.delete('/api/users/:id', authMiddleware(['Super Admin']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    if (req.params.id === req.user!.idPengguna) {
      res.status(400).json({ success: false, message: 'Tidak dapat menghapus akun yang sedang login.' });
      return;
    }
    db.pengguna = db.pengguna.filter((u) => u.idPengguna !== req.params.id);
    saveDatabase(db);
    res.json({ success: true });
  });

  app.post('/api/settings', authMiddleware(['Super Admin']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const next = req.body as Pengaturan;
    db.pengaturan = { ...db.pengaturan, ...next, extra: { ...db.pengaturan.extra, ...(next.extra || {}) } };
    appendLog(db, req.user!.nama, 'UBAH_PENGATURAN', 'Konfigurasi sekolah & aturan absensi diperbarui');
    saveDatabase(db);
    res.json({ success: true, settings: db.pengaturan });
  });

  // ==================== CORE ATTENDANCE (2 SCANS PER LESSON) ====================
  app.get('/api/attendance/active-schedules', authMiddleware(), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const { dateStr, hhmm, dayName } = getJakartaNowParts();
    const reqDate = String(req.query.date || dateStr);
    const targetDay = getIndonesianDayForDate(reqDate);

    const schedules = db.jadwal.filter((j) => {
      if (j.status !== 'Aktif' || j.hari !== targetDay) return false;
      if (req.user!.role === 'Guru' && req.user!.idGuru && j.idGuru !== req.user!.idGuru) return false;
      return true;
    });

    res.json({
      success: true,
      tanggal: reqDate,
      hari: targetDay || dayName,
      jamServer: hhmm,
      schedules,
      settings: db.pengaturan,
    });
  });

  app.post('/api/attendance/session-qr', authMiddleware(['Super Admin', 'Admin Sekolah', 'Guru']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const { jadwalId, mode } = req.body || {};
    const { dateStr } = getJakartaNowParts();
    const exp = Date.now() + 10 * 60 * 1000;
    const payload = ['SESI', jadwalId, dateStr, mode, exp].join('|');
    const sig = signSessionQr(payload, db.secretKey);
    res.json({
      success: true,
      sessionQrToken: `${payload}|${sig}`,
      expiresAt: exp,
    });
  });

  app.post('/api/attendance/open', authMiddleware(['Super Admin', 'Admin Sekolah', 'Guru']), async (req: AuthedRequest, res: Response) => {
    const { jadwalId, tanggal } = req.body || {};
    const result = await withLock(() => {
      const db = loadDatabase();
      const { dateStr } = getJakartaNowParts();
      const tgl = tanggal || dateStr;
      const jadwal = db.jadwal.find((j) => j.idJadwal === jadwalId);
      if (!jadwal) return { status: 404, body: { success: false, message: 'Jadwal tidak ditemukan.' } };

      const classStudents = db.siswa.filter((s) => s.statusSiswa === 'Aktif' && s.kelas === jadwal.namaKelas);
      let created = 0;
      classStudents.forEach((s) => {
        const exists = db.absensi.some((a) => a.tanggal === tgl && a.idJadwal === jadwalId && a.idSiswa === s.idSiswa);
        if (!exists) {
          db.absensi.unshift({
            idAbsensi: `ABS-${tgl.replace(/-/g, '')}-${jadwalId}-${s.idSiswa}`,
            tanggal: tgl,
            idSiswa: s.idSiswa,
            nis: s.nis,
            namaSiswa: s.namaSiswa,
            idKelas: jadwal.idKelas,
            namaKelas: jadwal.namaKelas,
            idJadwal: jadwal.idJadwal,
            mataPelajaran: jadwal.mataPelajaran,
            idGuru: jadwal.idGuru,
            namaGuru: jadwal.namaGuru,
            jamMulai: jadwal.jamMulai,
            jamSelesai: jadwal.jamSelesai,
            waktuScanMasuk: '-',
            statusMasuk: 'Belum Scan',
            waktuScanPulang: '-',
            statusPulang: 'Belum Absen Pulang',
            statusAkhir: 'Belum Selesai',
            keterangan: '',
            metodeAbsensi: 'Sistem',
          });
          created++;
        }
      });

      if (created > 0) {
        appendLog(db, req.user!.nama, 'BUKA_SESI', `${jadwal.mataPelajaran} (${jadwal.namaKelas}) — ${created} siswa diinisialisasi`);
        saveDatabase(db);
      }

      const records = db.absensi.filter((a) => a.tanggal === tgl && a.idJadwal === jadwalId);
      return { status: 200, body: { success: true, tanggal: tgl, jadwal, records } };
    });

    res.status(result.status).json(result.body);
  });

  app.get('/api/attendance/session', authMiddleware(), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const { dateStr } = getJakartaNowParts();
    const jadwalId = String(req.query.jadwalId || '');
    const tgl = String(req.query.tanggal || dateStr);
    const records = db.absensi.filter((a) => a.tanggal === tgl && a.idJadwal === jadwalId);
    res.json({ success: true, tanggal: tgl, records });
  });

  app.post('/api/attendance/scan', authMiddleware(['Super Admin', 'Admin Sekolah', 'Guru']), async (req: AuthedRequest, res: Response) => {
    const payload = req.body || {};
    const result = await withLock(async () => {
      const db = loadDatabase();
      const { dateStr, timeStr, hhmm } = getJakartaNowParts();
      const tgl = payload.tanggal || dateStr;
      const jadwalId = String(payload.jadwalId || '');
      const mode: 'MASUK' | 'PULANG' = payload.mode === 'PULANG' ? 'PULANG' : 'MASUK';
      const qrToken = String(payload.qrToken || '').trim();
      const sessionQrToken = String(payload.sessionQrToken || '').trim();
      const allowCrossClass = Boolean(payload.allowCrossClass || db.pengaturan.extra.izinLintasKelas);

      if (db.pengaturan.extra.wajibQrDinamisSesi && sessionQrToken) {
        const parts = sessionQrToken.split('|');
        if (parts.length !== 6 || parts[0] !== 'SESI' || parts[1] !== jadwalId || parts[3] !== mode) {
          return { status: 400, body: { success: false, message: 'QR Sesi Dinamis tidak cocok dengan sesi atau mode absensi aktif.' } };
        }
        const expectedSig = signSessionQr(parts.slice(0, 5).join('|'), db.secretKey);
        if (parts[5] !== expectedSig || Date.now() > Number(parts[4])) {
          return { status: 400, body: { success: false, message: 'QR Sesi Dinamis sudah kedaluwarsa. Muat ulang QR Sesi.' } };
        }
      }

      const jadwal = db.jadwal.find((j) => j.idJadwal === jadwalId);
      if (!jadwal) return { status: 404, body: { success: false, message: 'Jadwal pelajaran tidak ditemukan.' } };

      const student = db.siswa.find((s) => s.tokenQr === qrToken && s.statusSiswa === 'Aktif');
      if (!student) {
        return { status: 404, body: { success: false, message: 'QR Code tidak valid atau siswa nonaktif.' } };
      }

      if (student.kelas !== jadwal.namaKelas && !allowCrossClass) {
        return {
          status: 403,
          body: {
            success: false,
            message: `Siswa ${student.namaSiswa} berada di kelas ${student.kelas}, bukan kelas sesi ini (${jadwal.namaKelas}).`,
          },
        };
      }

      const nowMin = timeToMinutes(hhmm);
      const startMin = timeToMinutes(jadwal.jamMulai);
      const endMin = timeToMinutes(jadwal.jamSelesai);
      const ex = db.pengaturan.extra;
      const toleransi = db.pengaturan.toleransiAbsensi || 10;

      if (!payload.bypassTimeRule) {
        if (mode === 'MASUK') {
          if (nowMin < startMin - ex.bukaMasukMenit) {
            return {
              status: 400,
              body: { success: false, message: `Absensi masuk belum dibuka (dibuka ${ex.bukaMasukMenit} menit sebelum ${jadwal.jamMulai}).` },
            };
          }
          if (nowMin > startMin + ex.tutupMasukMenit) {
            return { status: 400, body: { success: false, message: 'Batas waktu absensi masuk telah berakhir.' } };
          }
        } else {
          if (nowMin < endMin - ex.bukaPulangMenit) {
            return {
              status: 400,
              body: { success: false, message: `Absensi pulang belum dibuka (dibuka ${ex.bukaPulangMenit} menit sebelum ${jadwal.jamSelesai}).` },
            };
          }
          if (nowMin > endMin + ex.tutupPulangMenit) {
            return { status: 400, body: { success: false, message: 'Batas waktu absensi pulang telah berakhir.' } };
          }
        }
      }

      let record = db.absensi.find((a) => a.tanggal === tgl && a.idJadwal === jadwalId && a.idSiswa === student.idSiswa);
      if (!record) {
        record = {
          idAbsensi: `ABS-${tgl.replace(/-/g, '')}-${jadwalId}-${student.idSiswa}`,
          tanggal: tgl,
          idSiswa: student.idSiswa,
          nis: student.nis,
          namaSiswa: student.namaSiswa,
          idKelas: jadwal.idKelas,
          namaKelas: jadwal.namaKelas,
          idJadwal: jadwal.idJadwal,
          mataPelajaran: jadwal.mataPelajaran,
          idGuru: jadwal.idGuru,
          namaGuru: jadwal.namaGuru,
          jamMulai: jadwal.jamMulai,
          jamSelesai: jadwal.jamSelesai,
          waktuScanMasuk: '-',
          statusMasuk: 'Belum Scan',
          waktuScanPulang: '-',
          statusPulang: 'Belum Absen Pulang',
          statusAkhir: 'Belum Selesai',
          keterangan: '',
          metodeAbsensi: payload.metode || 'QR Code',
        };
        db.absensi.unshift(record);
      }

      if (mode === 'MASUK') {
        if (record.statusMasuk === 'Hadir' || record.statusMasuk === 'Terlambat') {
          return {
            status: 409,
            body: { success: false, message: `${student.namaSiswa} sudah melakukan absensi masuk pada pukul ${record.waktuScanMasuk}.` },
          };
        }
        const statusMasuk: StatusMasuk =
          !payload.bypassTimeRule && nowMin > startMin + toleransi ? 'Terlambat' : 'Hadir';
        record.waktuScanMasuk = timeStr;
        record.statusMasuk = statusMasuk;
        record.statusAkhir = calculateFinalStatus(statusMasuk, record.statusPulang);
        record.metodeAbsensi = payload.metode || 'QR Code';

        await dispatchWhatsApp(db, student, jadwal, 'MASUK', timeStr, statusMasuk);
        appendLog(db, req.user!.nama, 'SCAN_MASUK', `${student.namaSiswa} (${statusMasuk}) - ${jadwal.mataPelajaran}`, 'QR Scanner');
        saveDatabase(db);

        return {
          status: 200,
          body: {
            success: true,
            mode: 'MASUK',
            student,
            record,
            status: statusMasuk,
            waktu: timeStr,
            message: `Absensi Masuk tercatat: ${student.namaSiswa} (${statusMasuk})`,
          },
        };
      } else {
        if (
          record.statusMasuk !== 'Hadir' &&
          record.statusMasuk !== 'Terlambat' &&
          record.statusMasuk !== 'Dispensasi' &&
          !payload.adminOverride
        ) {
          return {
            status: 400,
            body: { success: false, message: `Ditolak: ${student.namaSiswa} belum melakukan absensi masuk pada sesi ini.` },
          };
        }
        if (record.statusPulang === 'Sudah Absen Pulang' || record.statusPulang === 'Pulang Lebih Awal') {
          return {
            status: 409,
            body: { success: false, message: `${student.namaSiswa} sudah melakukan absensi pulang pada pukul ${record.waktuScanPulang}.` },
          };
        }

        const statusPulang: StatusPulang =
          !payload.bypassTimeRule && nowMin < endMin - 5 ? 'Pulang Lebih Awal' : 'Sudah Absen Pulang';
        record.waktuScanPulang = timeStr;
        record.statusPulang = statusPulang;
        record.statusAkhir = calculateFinalStatus(record.statusMasuk, statusPulang);
        record.metodeAbsensi = payload.metode || 'QR Code';

        await dispatchWhatsApp(db, student, jadwal, 'PULANG', timeStr, statusPulang);
        appendLog(db, req.user!.nama, 'SCAN_PULANG', `${student.namaSiswa} (${record.statusAkhir}) - ${jadwal.mataPelajaran}`, 'QR Scanner');
        saveDatabase(db);

        return {
          status: 200,
          body: {
            success: true,
            mode: 'PULANG',
            student,
            record,
            status: statusPulang,
            statusAkhir: record.statusAkhir,
            waktu: timeStr,
            message: `Absensi Pulang tercatat: ${student.namaSiswa} (${record.statusAkhir})`,
          },
        };
      }
    });

    res.status(result.status).json(result.body);
  });

  app.post('/api/attendance/manual', authMiddleware(['Super Admin', 'Admin Sekolah', 'Guru']), async (req: AuthedRequest, res: Response) => {
    const { idAbsensi, statusMasuk, statusPulang, waktuScanMasuk, waktuScanPulang, keterangan } = req.body || {};
    if (!keterangan || String(keterangan).trim().length < 3) {
      res.status(400).json({ success: false, message: 'Alasan/keterangan koreksi manual wajib diisi minimal 3 karakter.' });
      return;
    }

    const result = await withLock(() => {
      const db = loadDatabase();
      const record = db.absensi.find((a) => a.idAbsensi === idAbsensi);
      if (!record) return { status: 404, body: { success: false, message: 'Record absensi tidak ditemukan.' } };

      if (statusMasuk) record.statusMasuk = statusMasuk;
      if (waktuScanMasuk) record.waktuScanMasuk = waktuScanMasuk;
      if (statusPulang) record.statusPulang = statusPulang;
      if (waktuScanPulang) record.waktuScanPulang = waktuScanPulang;
      record.statusAkhir = calculateFinalStatus(record.statusMasuk, record.statusPulang);
      record.keterangan = String(keterangan).trim();
      record.metodeAbsensi = `Manual (${req.user!.nama})`;

      appendLog(db, req.user!.nama, 'KOREKSI_MANUAL', `${record.namaSiswa} -> ${record.statusAkhir} (${record.keterangan})`);
      saveDatabase(db);
      return { status: 200, body: { success: true, record, message: 'Status absensi berhasil diperbarui.' } };
    });

    res.status(result.status).json(result.body);
  });

  app.post('/api/attendance/close', authMiddleware(['Super Admin', 'Admin Sekolah', 'Guru']), async (req: AuthedRequest, res: Response) => {
    const { jadwalId, tanggal } = req.body || {};
    const result = await withLock(() => {
      const db = loadDatabase();
      const { dateStr } = getJakartaNowParts();
      const tgl = tanggal || dateStr;
      let count = 0;
      db.absensi.forEach((a) => {
        if (a.tanggal === tgl && a.idJadwal === jadwalId) {
          if (a.statusMasuk === 'Belum Scan') {
            a.statusMasuk = 'Tidak Hadir';
            a.statusPulang = 'Belum Absen Pulang';
            a.statusAkhir = 'Tidak Hadir';
          } else {
            a.statusAkhir = calculateFinalStatus(a.statusMasuk, a.statusPulang);
          }
          count++;
        }
      });
      appendLog(db, req.user!.nama, 'TUTUP_SESI', `Finalisasi ${count} siswa pada sesi ${jadwalId}`);
      saveDatabase(db);
      return { success: true, finalizedCount: count, message: `Sesi ditutup. ${count} siswa difinalisasi.` };
    });

    res.json(result);
  });

  app.post('/api/attendance/sync-offline', authMiddleware(['Super Admin', 'Admin Sekolah', 'Guru']), async (req: AuthedRequest, res: Response) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const results: Array<{ success: boolean; message: string }> = [];
    for (const item of items) {
      await withLock(async () => {
        const db = loadDatabase();
        const { dateStr, timeStr } = getJakartaNowParts();
        const tgl = item.tanggal || dateStr;
        const jadwal = db.jadwal.find((j) => j.idJadwal === item.jadwalId);
        const student = db.siswa.find((s) => s.tokenQr === item.qrToken && s.statusSiswa === 'Aktif');
        if (!jadwal || !student) {
          results.push({ success: false, message: 'Jadwal/Siswa tidak valid' });
          return;
        }
        let rec = db.absensi.find((a) => a.tanggal === tgl && a.idJadwal === jadwal.idJadwal && a.idSiswa === student.idSiswa);
        if (!rec) {
          rec = {
            idAbsensi: `ABS-${tgl.replace(/-/g, '')}-${jadwal.idJadwal}-${student.idSiswa}`,
            tanggal: tgl,
            idSiswa: student.idSiswa,
            nis: student.nis,
            namaSiswa: student.namaSiswa,
            idKelas: jadwal.idKelas,
            namaKelas: jadwal.namaKelas,
            idJadwal: jadwal.idJadwal,
            mataPelajaran: jadwal.mataPelajaran,
            idGuru: jadwal.idGuru,
            namaGuru: jadwal.namaGuru,
            jamMulai: jadwal.jamMulai,
            jamSelesai: jadwal.jamSelesai,
            waktuScanMasuk: '-',
            statusMasuk: 'Belum Scan',
            waktuScanPulang: '-',
            statusPulang: 'Belum Absen Pulang',
            statusAkhir: 'Belum Selesai',
            keterangan: '',
            metodeAbsensi: 'QR Code (Offline Sync)',
          };
          db.absensi.unshift(rec);
        }
        if (item.mode === 'MASUK' && rec.statusMasuk === 'Belum Scan') {
          rec.waktuScanMasuk = item.clientTime || timeStr;
          rec.statusMasuk = 'Hadir';
          rec.statusAkhir = calculateFinalStatus(rec.statusMasuk, rec.statusPulang);
          rec.metodeAbsensi = 'QR Code (Offline Sync)';
          results.push({ success: true, message: `${student.namaSiswa} masuk tersinkron` });
        } else if (item.mode === 'PULANG' && rec.statusPulang === 'Belum Absen Pulang') {
          rec.waktuScanPulang = item.clientTime || timeStr;
          rec.statusPulang = 'Sudah Absen Pulang';
          rec.statusAkhir = calculateFinalStatus(rec.statusMasuk, rec.statusPulang);
          rec.metodeAbsensi = 'QR Code (Offline Sync)';
          results.push({ success: true, message: `${student.namaSiswa} pulang tersinkron` });
        } else {
          results.push({ success: false, message: `${student.namaSiswa} sudah tercatat sebelumnya` });
        }
        saveDatabase(db);
      });
    }
    res.json({ success: true, syncedCount: results.filter((r) => r.success).length, results });
  });

  // ==================== MONITORING, HISTORY, REPORTS, RECAP ====================
  app.get('/api/monitoring', authMiddleware(), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const { dateStr, timeStr } = getJakartaNowParts();
    const jadwalId = String(req.query.jadwalId || '');
    const lastHash = String(req.query.hash || '');

    const jadwal = db.jadwal.find((j) => j.idJadwal === jadwalId) || db.jadwal[0];
    const records = jadwal ? db.absensi.filter((a) => a.tanggal === dateStr && a.idJadwal === jadwal.idJadwal) : [];
    const hash = crypto.createHash('md5').update(JSON.stringify(records)).digest('hex');

    if (lastHash && lastHash === hash) {
      res.json({ success: true, unchanged: true, jamDigital: timeStr, tanggal: dateStr, hash });
      return;
    }

    const sudahMasuk = records.filter((r) => r.statusMasuk === 'Hadir' || r.statusMasuk === 'Terlambat').length;
    const sudahPulang = records.filter((r) => r.statusPulang === 'Sudah Absen Pulang' || r.statusPulang === 'Pulang Lebih Awal').length;
    const belumAbsen = records.filter((r) => r.statusMasuk === 'Belum Scan' || r.statusMasuk === 'Tidak Hadir').length;

    res.json({
      success: true,
      unchanged: false,
      hash,
      jamDigital: timeStr,
      tanggal: dateStr,
      sekolah: db.pengaturan.namaSekolah,
      jadwal,
      summary: { total: records.length, sudahMasuk, sudahPulang, belumAbsen },
      records,
    });
  });

  app.get('/api/attendance/history', authMiddleware(), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const startDate = String(req.query.startDate || '');
    const endDate = String(req.query.endDate || '');
    const kelas = String(req.query.kelas || '');
    const mapel = String(req.query.mapel || '');
    const guru = String(req.query.guru || '');
    const siswaId = String(req.query.siswaId || '');
    const status = String(req.query.status || '');
    const search = String(req.query.search || '').toLowerCase();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const pageSize = Math.max(1, Math.min(1000, parseInt(String(req.query.pageSize || '15'), 10)));

    const filtered = db.absensi.filter((a) => {
      if (startDate && a.tanggal < startDate) return false;
      if (endDate && a.tanggal > endDate) return false;
      if (kelas && a.namaKelas !== kelas) return false;
      if (mapel && a.mataPelajaran !== mapel) return false;
      if (guru && a.namaGuru !== guru) return false;
      if (siswaId && a.idSiswa !== siswaId) return false;
      if (status && a.statusAkhir !== status) return false;
      if (search && !a.namaSiswa.toLowerCase().includes(search) && !a.nis.includes(search)) return false;
      return true;
    });

    const total = filtered.length;
    const rows = filtered.slice((page - 1) * pageSize, page * pageSize);
    res.json({ success: true, total, page, pageSize, rows, allRows: pageSize >= 500 ? filtered : undefined });
  });

  app.get('/api/recap/monthly', authMiddleware(), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const ym = String(req.query.month || getJakartaNowParts().dateStr.slice(0, 7));
    const existing = db.rekapBulanan.filter((r) => r.bulan === ym);
    res.json({ success: true, month: ym, rows: existing });
  });

  app.post('/api/recap/monthly', authMiddleware(['Super Admin', 'Admin Sekolah', 'Kepala Sekolah']), (req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    const ym = String(req.body?.month || getJakartaNowParts().dateStr.slice(0, 7));
    const { dateStr, timeStr } = getJakartaNowParts();

    const recapRows: RekapBulanan[] = db.siswa
      .filter((s) => s.statusSiswa === 'Aktif')
      .map((s) => {
        const recs = db.absensi.filter((a) => a.tanggal.startsWith(ym) && a.idSiswa === s.idSiswa);
        const hadirLengkap = recs.filter((r) => r.statusAkhir === 'Hadir Lengkap').length;
        const terlambat = recs.filter((r) => r.statusAkhir === 'Terlambat').length;
        const hadirTidakLengkap = recs.filter((r) => r.statusAkhir === 'Hadir Tidak Lengkap').length;
        const izin = recs.filter((r) => r.statusAkhir === 'Izin').length;
        const sakit = recs.filter((r) => r.statusAkhir === 'Sakit').length;
        const dispensasi = recs.filter((r) => r.statusAkhir === 'Dispensasi').length;
        const tidakHadir = recs.filter((r) => r.statusAkhir === 'Tidak Hadir').length;
        const totalSesi = recs.length;
        const hadirTotal = hadirLengkap + terlambat + hadirTidakLengkap + dispensasi;
        const persentaseKehadiran = totalSesi > 0 ? Math.round((hadirTotal / totalSesi) * 100) : 0;

        return {
          idRekap: `RKP-${ym}-${s.idSiswa}`,
          bulan: ym,
          idSiswa: s.idSiswa,
          nis: s.nis,
          namaSiswa: s.namaSiswa,
          namaKelas: s.kelas,
          totalSesi,
          hadirLengkap,
          terlambat,
          hadirTidakLengkap,
          izin,
          sakit,
          dispensasi,
          tidakHadir,
          persentaseKehadiran,
          diperbaruiPada: `${dateStr} ${timeStr}`,
        };
      });

    db.rekapBulanan = db.rekapBulanan.filter((r) => r.bulan !== ym).concat(recapRows);
    appendLog(db, req.user!.nama, 'REKAP_BULANAN', `Menghasilkan rekap bulan ${ym} (${recapRows.length} siswa)`);
    saveDatabase(db);
    res.json({ success: true, month: ym, rows: recapRows });
  });

  app.get('/api/logs', authMiddleware(['Super Admin', 'Admin Sekolah']), (_req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    res.json({ success: true, logs: db.logAktivitas.slice(0, 100) });
  });

  app.get('/api/whatsapp-logs', authMiddleware(), (_req: AuthedRequest, res: Response) => {
    const db = loadDatabase();
    res.json({ success: true, logs: db.whatsappLogs });
  });

  app.get('/api/gas-source', authMiddleware(['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah']), (_req: AuthedRequest, res: Response) => {
    const gasDir = path.join(__dirname, 'gas-source');
    const fileOrder = [
      'Code.gs',
      'Index.html',
      'CSS.html',
      'JavaScript.html',
      'Login.html',
      'PrintCard.html',
      'PrintReport.html',
      'PANDUAN_INSTALASI.md',
    ];
    const files = fileOrder
      .filter((name) => fs.existsSync(path.join(gasDir, name)))
      .map((name) => ({
        name,
        content: fs.readFileSync(path.join(gasDir, name), 'utf-8'),
      }));
    res.json({ success: true, files });
  });

  return app;
}

async function startServer() {
  const app = createExpressApp();
  const httpServer = http.createServer(app);

  // ==================== VITE / STATIC SERVING ====================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SIAKAD AbsenQR server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!IS_VERCEL) {
  startServer();
}

