export type UserRole = 'Super Admin' | 'Admin Sekolah' | 'Guru' | 'Kepala Sekolah';

export interface AuthUser {
  idPengguna: string;
  username: string;
  nama: string;
  role: UserRole;
  idGuru?: string;
  expiresAt: number;
}

export interface PengaturanExtra {
  bukaMasukMenit: number;
  tutupMasukMenit: number;
  bukaPulangMenit: number;
  tutupPulangMenit: number;
  wajibQrDinamisSesi: boolean;
  izinLintasKelas: boolean;
  waEnabled: boolean;
  waProvider: string;
  waApiUrl: string;
  waApiToken: string;
  waTemplateMasuk: string;
  waTemplatePulang: string;
  monthlyAutoRecap: boolean;
}

export interface Pengaturan {
  idPengaturan: string;
  namaSekolah: string;
  npsn: string;
  alamat: string;
  logoSekolah: string;
  kepalaSekolah: string;
  tahunPelajaran: string;
  semester: 'Ganjil' | 'Genap';
  zonaWaktu: string;
  jamBatasTerlambat: string;
  toleransiAbsensi: number;
  extra: PengaturanExtra;
}

export interface Siswa {
  idSiswa: string;
  nis: string;
  nisn: string;
  namaSiswa: string;
  jenisKelamin: 'L' | 'P';
  tempatLahir: string;
  tanggalLahir: string;
  kelas: string;
  rombel: string;
  alamat: string;
  hpOrangTua: string;
  fotoSiswa: string;
  tokenQr: string;
  statusSiswa: 'Aktif' | 'Nonaktif' | 'Lulus';
}

export interface Guru {
  idGuru: string;
  nip: string;
  namaGuru: string;
  email: string;
  nomorHp: string;
  foto: string;
  status: 'Aktif' | 'Nonaktif';
}

export interface Kelas {
  idKelas: string;
  tingkat: string;
  namaKelas: string;
  waliKelas: string;
  tahunPelajaran: string;
  status: 'Aktif' | 'Nonaktif';
}

export interface MataPelajaran {
  idMapel: string;
  kodeMapel: string;
  namaMapel: string;
  kkm: number;
  status: 'Aktif' | 'Nonaktif';
}

export interface JadwalPelajaran {
  idJadwal: string;
  hari: string;
  idKelas: string;
  namaKelas: string;
  idMapel: string;
  mataPelajaran: string;
  idGuru: string;
  namaGuru: string;
  jamMulai: string;
  jamSelesai: string;
  tahunPelajaran: string;
  semester: string;
  status: 'Aktif' | 'Nonaktif';
}

export type StatusMasuk = 'Belum Scan' | 'Hadir' | 'Terlambat' | 'Tidak Hadir' | 'Izin' | 'Sakit' | 'Dispensasi';
export type StatusPulang = 'Belum Absen Pulang' | 'Sudah Absen Pulang' | 'Pulang Lebih Awal' | 'Dispensasi';
export type StatusAkhir = 'Belum Selesai' | 'Hadir Lengkap' | 'Hadir Tidak Lengkap' | 'Terlambat' | 'Izin' | 'Sakit' | 'Tidak Hadir' | 'Dispensasi';

export interface AbsensiRecord {
  idAbsensi: string;
  tanggal: string;
  idSiswa: string;
  nis: string;
  namaSiswa: string;
  idKelas: string;
  namaKelas: string;
  idJadwal: string;
  mataPelajaran: string;
  idGuru: string;
  namaGuru: string;
  jamMulai: string;
  jamSelesai: string;
  waktuScanMasuk: string;
  statusMasuk: StatusMasuk;
  waktuScanPulang: string;
  statusPulang: StatusPulang;
  statusAkhir: StatusAkhir;
  keterangan: string;
  metodeAbsensi: string;
}

export interface LogAktivitas {
  idLog: string;
  waktu: string;
  pengguna: string;
  aktivitas: string;
  keterangan: string;
  deviceInfo: string;
}

export interface PenggunaAccount {
  idPengguna: string;
  username: string;
  namaPengguna: string;
  role: UserRole;
  idGuru: string;
  status: 'Aktif' | 'Nonaktif';
}

export interface WhatsAppLog {
  id: string;
  waktu: string;
  siswa: string;
  hpOrangTua: string;
  pesan: string;
  statusKirim: 'Terkirim' | 'Simulasi Lokal' | 'Gagal';
}

export interface RekapBulanan {
  idRekap: string;
  bulan: string;
  idSiswa: string;
  nis: string;
  namaSiswa: string;
  namaKelas: string;
  totalSesi: number;
  hadirLengkap: number;
  terlambat: number;
  hadirTidakLengkap: number;
  izin: number;
  sakit: number;
  dispensasi: number;
  tidakHadir: number;
  persentaseKehadiran: number;
  diperbaruiPada: string;
}
