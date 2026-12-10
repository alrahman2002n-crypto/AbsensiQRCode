# Panduan Instalasi & Deployment Google Apps Script (SIAKAD AbsenQR)

## 1. Persiapan File di Google Apps Script
1. Buka [https://script.google.com](https://script.google.com) dan buat proyek baru (**New Project**).
2. Beri nama proyek, misalnya `Sistem Absensi QR Sekolah`.
3. Salin isi file `Code.gs` ke file `Code.gs` bawaan editor Apps Script.
4. Buat 6 file HTML baru (`+` -> **HTML**) dengan nama persis berikut (case-sensitive):
   - `Index` (`Index.html`)
   - `CSS` (`CSS.html`)
   - `JavaScript` (`JavaScript.html`)
   - `Login` (`Login.html`)
   - `PrintCard` (`PrintCard.html`)
   - `PrintReport` (`PrintReport.html`)
5. Tempelkan masing-masing source code sesuai file yang tersedia.

## 2. Inisialisasi Database Otomatis (`setupDatabase`)
1. Pada toolbar editor Apps Script, pilih fungsi **`setupDatabase`** di dropdown fungsi.
2. Klik **Run** dan berikan izin akses Google Sheets & Script Properties.
3. Sistem secara otomatis membuat Google Spreadsheet bernama **`Database_Absensi_QR_Sekolah`** lengkap dengan 10 sheet (`Pengaturan`, `Siswa`, `Guru`, `Kelas`, `Mata Pelajaran`, `Jadwal Pelajaran`, `Absensi`, `Log Aktivitas`, `Pengguna`, `Rekap Bulanan`) beserta header kolom dan data awal.

## 3. Deploy Web App
1. Klik **Deploy** -> **New deployment**.
2. Pilih tipe **Web app**.
3. Isi deskripsi, pilih **Execute as: Me**, dan **Who has access: Anyone** (karena sistem sudah menggunakan autentikasi login internal berbasis `Pengguna` & SHA-256 + Session Cache).
4. Klik **Deploy** dan salin URL Web App untuk dibagikan kepada Guru, Admin, dan Kepala Sekolah.

## 4. Konfigurasi Notifikasi WhatsApp & Rekap Bulanan
1. Login sebagai `superadmin` (`admin123`).
2. Masuk ke menu **Pengaturan** untuk mengaktifkan Gateway WhatsApp (Fonnte / Wablas / Webhook kustom) dan mengisi API Token.
3. Klik tombol **Aktifkan Rekap Otomatis Bulanan** agar sistem membuat trigger bulanan otomatis setiap tanggal 28 pukul 23:00 ke sheet `Rekap Bulanan`.
