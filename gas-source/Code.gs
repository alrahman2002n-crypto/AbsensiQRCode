/**
 * ============================================================================
 * SISTEM INFORMASI ABSENSI SISWA BERBASIS QR CODE (GOOGLE APPS SCRIPT)
 * Backend Utama: Code.gs
 * Fitur:
 * - Auto setupDatabase() ke Google Sheets (9 Sheet + Rekap Bulanan)
 * - Dual QR Verification (QR Permanen Kartu Siswa + QR Dinamis Sesi Guru)
 * - Absensi 2x per Jam Pelajaran (Absensi Masuk & Absensi Pulang)
 * - LockService, CacheService, PropertiesService, Batch Read/Write
 * - SHA-256 Password Hashing & HMAC Token Security
 * - Multi-Role RBAC (Super Admin, Admin Sekolah, Guru, Kepala Sekolah)
 * - Notifikasi WhatsApp Gateway otomatis via UrlFetchApp
 * - Rekapitulasi Otomatis Bulanan via Time-Driven Trigger
 * ============================================================================
 */

var APP_CONFIG = {
  SESSION_TTL_SECONDS: 28800, // 8 jam
  CACHE_TTL_SECONDS: 300,     // 5 menit untuk data referensi
  LOCK_TIMEOUT_MS: 12000,
  PROP_SS_ID: 'SPREADSHEET_ID',
  PROP_SECRET: 'APP_HMAC_SECRET'
};

var SHEETS = {
  PENGATURAN: 'Pengaturan',
  SISWA: 'Siswa',
  GURU: 'Guru',
  KELAS: 'Kelas',
  MAPEL: 'Mata Pelajaran',
  JADWAL: 'Jadwal Pelajaran',
  ABSENSI: 'Absensi',
  LOG: 'Log Aktivitas',
  PENGGUNA: 'Pengguna',
  REKAP_BULANAN: 'Rekap Bulanan'
};

var HEADERS = {
  Pengaturan: [
    'ID Pengaturan', 'Nama Sekolah', 'NPSN', 'Alamat', 'Logo Sekolah',
    'Kepala Sekolah', 'Tahun Pelajaran', 'Semester', 'Zona Waktu',
    'Jam Batas Terlambat', 'Toleransi Absensi', 'Pengaturan QR Code'
  ],
  Siswa: [
    'ID Siswa', 'NIS', 'NISN', 'Nama Siswa', 'Jenis Kelamin',
    'Tempat Lahir', 'Tanggal Lahir', 'Kelas', 'Rombel', 'Alamat',
    'Nomor HP Orang Tua', 'Foto Siswa', 'Token QR', 'Status Siswa'
  ],
  Guru: [
    'ID Guru', 'NIP', 'Nama Guru', 'Email', 'Nomor HP', 'Password', 'Foto', 'Status'
  ],
  Kelas: [
    'ID Kelas', 'Tingkat', 'Nama Kelas', 'Wali Kelas', 'Tahun Pelajaran', 'Status'
  ],
  'Mata Pelajaran': [
    'ID Mapel', 'Kode Mapel', 'Nama Mata Pelajaran', 'KKM', 'Status'
  ],
  'Jadwal Pelajaran': [
    'ID Jadwal', 'Hari', 'ID Kelas', 'Nama Kelas', 'ID Mapel',
    'Mata Pelajaran', 'ID Guru', 'Nama Guru', 'Jam Mulai', 'Jam Selesai',
    'Tahun Pelajaran', 'Semester', 'Status'
  ],
  Absensi: [
    'ID Absensi', 'Tanggal', 'ID Siswa', 'NIS', 'Nama Siswa', 'ID Kelas',
    'Nama Kelas', 'ID Jadwal', 'Mata Pelajaran', 'ID Guru', 'Nama Guru',
    'Jam Mulai', 'Jam Selesai', 'Waktu Scan Masuk', 'Status Masuk',
    'Waktu Scan Pulang', 'Status Pulang', 'Status Akhir', 'Keterangan', 'Metode Absensi'
  ],
  'Log Aktivitas': [
    'ID Log', 'Waktu', 'Pengguna', 'Aktivitas', 'Keterangan', 'IP/Informasi Perangkat'
  ],
  Pengguna: [
    'ID Pengguna', 'Username', 'Password Hash', 'Nama Pengguna', 'Role', 'ID Guru', 'Status'
  ],
  'Rekap Bulanan': [
    'ID Rekap', 'Bulan', 'ID Siswa', 'NIS', 'Nama Siswa', 'Nama Kelas',
    'Total Sesi', 'Hadir Lengkap', 'Terlambat', 'Hadir Tidak Lengkap',
    'Izin', 'Sakit', 'Dispensasi', 'Tidak Hadir', 'Persentase Kehadiran', 'Diperbarui Pada'
  ]
};

/**
 * Entry point Web App Google Apps Script
 */
function doGet(e) {
  var params = (e && e.parameter) ? e.parameter : {};
  var page = params.page || '';
  var token = params.token || '';

  if (page === 'printcard') {
    var tCard = HtmlService.createTemplateFromFile('PrintCard');
    tCard.token = token;
    tCard.kelasId = params.kelasId || '';
    tCard.siswaIds = params.siswaIds || '';
    return tCard.evaluate()
      .setTitle('Cetak Kartu Absensi Siswa (CR80)')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }

  if (page === 'printreport') {
    var tRep = HtmlService.createTemplateFromFile('PrintReport');
    tRep.token = token;
    tRep.filterJson = params.filter || '{}';
    return tRep.evaluate()
      .setTitle('Cetak Laporan Kehadiran Siswa')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }

  var session = verifySession(token);
  if (!session) {
    var tLogin = HtmlService.createTemplateFromFile('Login');
    tLogin.appUrl = ScriptApp.getService().getUrl();
    return tLogin.evaluate()
      .setTitle('Login — Sistem Absensi QR Sekolah')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }

  var tIndex = HtmlService.createTemplateFromFile('Index');
  tIndex.token = token;
  tIndex.initialPage = page || 'dashboard';
  tIndex.appUrl = ScriptApp.getService().getUrl();
  tIndex.userJson = JSON.stringify(session);
  return tIndex.evaluate()
    .setTitle('SIAKAD AbsenQR — Sistem Informasi Absensi Siswa')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * ============================================================================
 * DATABASE INITIALIZATION & PROPERTIES
 * ============================================================================
 */
function getSecretKey_() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty(APP_CONFIG.PROP_SECRET);
  if (!secret) {
    secret = Utilities.getUuid() + '-' + new Date().getTime();
    props.setProperty(APP_CONFIG.PROP_SECRET, secret);
  }
  return secret;
}

function getSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var ssId = props.getProperty(APP_CONFIG.PROP_SS_ID);
  if (ssId) {
    try {
      return SpreadsheetApp.openById(ssId);
    } catch (err) {
      // Spreadsheet tidak ditemukan, akan dibuat ulang oleh setupDatabase()
    }
  }
  var activeSs = SpreadsheetApp.getActiveSpreadsheet();
  if (activeSs) {
    props.setProperty(APP_CONFIG.PROP_SS_ID, activeSs.getId());
    return activeSs;
  }
  return setupDatabase(true);
}

/**
 * Fungsi setupDatabase():
 * - Jika dijalankan dari Extensions -> Apps Script di dalam Google Sheets (container-bound),
 *   seluruh sheet otomatis dibuat di spreadsheet yang sedang dibuka tersebut.
 * - Jika dijalankan sebagai proyek Apps Script standalone, otomatis membuat file
 *   Spreadsheet baru bernama 'Database_Absensi_QR_Sekolah' di Google Drive Anda.
 */
function setupDatabase(silentReturn) {
  var props = PropertiesService.getScriptProperties();
  var existingId = props.getProperty(APP_CONFIG.PROP_SS_ID);
  var ss = null;

  // 1. Prioritaskan spreadsheet yang sedang aktif (jika container-bound)
  var activeSs = SpreadsheetApp.getActiveSpreadsheet();
  if (activeSs) {
    ss = activeSs;
    props.setProperty(APP_CONFIG.PROP_SS_ID, ss.getId());
  } else if (existingId) {
    try {
      ss = SpreadsheetApp.openById(existingId);
    } catch (e) {
      ss = null;
    }
  }

  // 2. Jika belum ada spreadsheet sama sekali (standalone), buat file baru
  if (!ss) {
    ss = SpreadsheetApp.create('Database_Absensi_QR_Sekolah');
    props.setProperty(APP_CONFIG.PROP_SS_ID, ss.getId());
  }

  getSecretKey_();

  var sheetNames = Object.keys(HEADERS);
  sheetNames.forEach(function(name) {
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    var cols = HEADERS[name];
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, cols.length).setValues([cols]);
      var headerRange = sheet.getRange(1, 1, 1, cols.length);
      headerRange.setBackground('#0F294A');
      headerRange.setFontColor('#FFFFFF');
      headerRange.setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  });

  // Hapus default Sheet1 jika masih ada dan sheet lain sudah dibuat
  var defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1) {
    ss.deleteSheet(defaultSheet);
  }

  seedInitialData_(ss);
  SpreadsheetApp.flush();
  clearReferenceCache_();

  var createdNames = ss.getSheets().map(function(s) { return s.getName(); });
  Logger.log('=== SETUP DATABASE BERHASIL ===');
  Logger.log('Nama Spreadsheet : ' + ss.getName());
  Logger.log('ID Spreadsheet   : ' + ss.getId());
  Logger.log('URL Spreadsheet  : ' + ss.getUrl());
  Logger.log('Sheet Tersedia   : ' + createdNames.join(', '));

  if (silentReturn) {
    return ss;
  }
  return {
    success: true,
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    sheets: createdNames,
    message: 'Database Google Sheets berhasil disiapkan beserta seluruh sheet dan data awal.'
  };
}

/**
 * Jalankan fungsi ini jika sebelumnya Anda pernah membuat spreadsheet lalu menghapusnya
 * dan ingin memaksa pembuatan file Spreadsheet baru dari awal.
 */
function resetDatabaseSpreadsheet() {
  PropertiesService.getScriptProperties().deleteProperty(APP_CONFIG.PROP_SS_ID);
  return setupDatabase(false);
}

function seedInitialData_(ss) {
  // 1. Pengaturan
  var shSet = ss.getSheetByName(SHEETS.PENGATURAN);
  if (shSet.getLastRow() < 2) {
    var qrExtraConfig = JSON.stringify({
      bukaMasukMenit: 15,
      tutupMasukMenit: 30,
      bukaPulangMenit: 15,
      tutupPulangMenit: 30,
      wajibQrDinamisSesi: true,
      izinLintasKelas: false,
      waEnabled: false,
      waProvider: 'fonnte',
      waApiUrl: 'https://api.fonnte.com/send',
      waApiToken: '',
      waTemplateMasuk: 'Yth. Orang Tua/Wali dari {NAMA}, ananda telah melakukan ABSENSI MASUK mata pelajaran {MAPEL} ({KELAS}) pukul {WAKTU} dengan status: {STATUS}.',
      waTemplatePulang: 'Yth. Orang Tua/Wali dari {NAMA}, ananda telah melakukan ABSENSI PULANG mata pelajaran {MAPEL} ({KELAS}) pukul {WAKTU} dengan status: {STATUS}.'
    });
    shSet.getRange(2, 1, 1, 12).setValues([[
      'SET-001',
      'SMP Negeri 1 Nusantara',
      '20201234',
      'Jl. Pendidikan Raya No. 45, Jakarta Pusat',
      '',
      'Drs. H. Ahmad Fauzi, M.Pd.',
      '2026/2027',
      'Ganjil',
      'Asia/Jakarta',
      '07:10',
      '10',
      qrExtraConfig
    ]]);
  }

  // 2. Guru
  var shGuru = ss.getSheetByName(SHEETS.GURU);
  if (shGuru.getLastRow() < 2) {
    var guruRows = [
      ['GRU-001', '198004122005011002', 'Budi Santoso, S.Pd.', 'budi.santoso@sekolah.sch.id', '081234567890', hashPassword_('guru123'), '', 'Aktif'],
      ['GRU-002', '198509202010012008', 'Siti Rahmawati, M.Pd.', 'siti.rahma@sekolah.sch.id', '081298765432', hashPassword_('guru123'), '', 'Aktif'],
      ['GRU-003', '198811032014021001', 'Hendra Wijaya, S.Si.', 'hendra.wijaya@sekolah.sch.id', '081345678901', hashPassword_('guru123'), '', 'Aktif']
    ];
    shGuru.getRange(2, 1, guruRows.length, 8).setValues(guruRows);
  }

  // 3. Pengguna
  var shUser = ss.getSheetByName(SHEETS.PENGGUNA);
  if (shUser.getLastRow() < 2) {
    var userRows = [
      ['USR-001', 'superadmin', hashPassword_('admin123'), 'Administrator Sistem', 'Super Admin', '', 'Aktif'],
      ['USR-002', 'admin', hashPassword_('admin123'), 'Tata Usaha Sekolah', 'Admin Sekolah', '', 'Aktif'],
      ['USR-003', 'guru1', hashPassword_('guru123'), 'Budi Santoso, S.Pd.', 'Guru', 'GRU-001', 'Aktif'],
      ['USR-004', 'kepsek', hashPassword_('kepsek123'), 'Drs. H. Ahmad Fauzi, M.Pd.', 'Kepala Sekolah', '', 'Aktif']
    ];
    shUser.getRange(2, 1, userRows.length, 7).setValues(userRows);
  }

  // 4. Kelas
  var shKelas = ss.getSheetByName(SHEETS.KELAS);
  if (shKelas.getLastRow() < 2) {
    var kelasRows = [
      ['KLS-001', 'VII', 'VII A', 'Budi Santoso, S.Pd.', '2026/2027', 'Aktif'],
      ['KLS-002', 'VII', 'VII B', 'Siti Rahmawati, M.Pd.', '2026/2027', 'Aktif'],
      ['KLS-003', 'VIII', 'VIII A', 'Hendra Wijaya, S.Si.', '2026/2027', 'Aktif']
    ];
    shKelas.getRange(2, 1, kelasRows.length, 6).setValues(kelasRows);
  }

  // 5. Mata Pelajaran
  var shMapel = ss.getSheetByName(SHEETS.MAPEL);
  if (shMapel.getLastRow() < 2) {
    var mapelRows = [
      ['MPL-001', 'MTK', 'Matematika', 75, 'Aktif'],
      ['MPL-002', 'BIN', 'Bahasa Indonesia', 78, 'Aktif'],
      ['MPL-003', 'IPA', 'Ilmu Pengetahuan Alam', 75, 'Aktif']
    ];
    shMapel.getRange(2, 1, mapelRows.length, 5).setValues(mapelRows);
  }

  // 6. Siswa
  var shSiswa = ss.getSheetByName(SHEETS.SISWA);
  if (shSiswa.getLastRow() < 2) {
    var siswaRows = [
      ['SIS-001', '2026001', '0098123401', 'Aisyah Putri Ramadhani', 'P', 'Jakarta', '2013-05-14', 'VII A', 'A', 'Jl. Melati No. 12', '628123456001', '', generateQrToken_('SIS-001'), 'Aktif'],
      ['SIS-002', '2026002', '0098123402', 'Muhammad Faiz Al-Farizi', 'L', 'Bandung', '2013-07-21', 'VII A', 'A', 'Jl. Kenanga No. 8', '628123456002', '', generateQrToken_('SIS-002'), 'Aktif'],
      ['SIS-003', '2026003', '0098123403', 'Nadia Kusuma Wardani', 'P', 'Bekasi', '2013-03-11', 'VII A', 'A', 'Jl. Anggrek No. 5', '628123456003', '', generateQrToken_('SIS-003'), 'Aktif'],
      ['SIS-004', '2026004', '0098123404', 'Rizky Pratama Nugroho', 'L', 'Depok', '2013-09-02', 'VII A', 'A', 'Jl. Mawar No. 19', '628123456004', '', generateQrToken_('SIS-004'), 'Aktif'],
      ['SIS-005', '2026005', '0098123405', 'Zahra Aulia Rahma', 'P', 'Jakarta', '2013-11-28', 'VII B', 'B', 'Jl. Cempaka No. 3', '628123456005', '', generateQrToken_('SIS-005'), 'Aktif']
    ];
    shSiswa.getRange(2, 1, siswaRows.length, 14).setValues(siswaRows);
  }

  // 7. Jadwal Pelajaran (buat jadwal untuk hari ini agar siap langsung diuji)
  var shJadwal = ss.getSheetByName(SHEETS.JADWAL);
  if (shJadwal.getLastRow() < 2) {
    var todayName = getIndonesianDayName_(new Date(), 'Asia/Jakarta');
    var jadwalRows = [
      ['JDW-001', todayName, 'KLS-001', 'VII A', 'MPL-001', 'Matematika', 'GRU-001', 'Budi Santoso, S.Pd.', '07:00', '09:00', '2026/2027', 'Ganjil', 'Aktif'],
      ['JDW-002', todayName, 'KLS-001', 'VII A', 'MPL-002', 'Bahasa Indonesia', 'GRU-002', 'Siti Rahmawati, M.Pd.', '09:00', '11:00', '2026/2027', 'Ganjil', 'Aktif'],
      ['JDW-003', todayName, 'KLS-001', 'VII A', 'MPL-003', 'Ilmu Pengetahuan Alam', 'GRU-003', 'Hendra Wijaya, S.Si.', '11:00', '12:30', '2026/2027', 'Ganjil', 'Aktif'],
      ['JDW-004', todayName, 'KLS-002', 'VII B', 'MPL-001', 'Matematika', 'GRU-001', 'Budi Santoso, S.Pd.', '09:30', '11:30', '2026/2027', 'Ganjil', 'Aktif']
    ];
    shJadwal.getRange(2, 1, jadwalRows.length, 13).setValues(jadwalRows);
  }
}

/**
 * ============================================================================
 * SECURITY, CRYPTO, SESSION & LOGGING
 * ============================================================================
 */
function hashPassword_(plain) {
  var secret = getSecretKey_();
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, plain + '::' + secret);
  return raw.map(function(b) {
    var v = (b < 0) ? b + 256 : b;
    var s = v.toString(16);
    return s.length === 1 ? '0' + s : s;
  }).join('');
}

function generateQrToken_(studentId) {
  var secret = getSecretKey_();
  var nonce = Utilities.getUuid().replace(/-/g, '').substring(0, 12);
  var digest = Utilities.computeHmacSha256Signature(studentId + '|' + nonce, secret);
  var sig = digest.slice(0, 8).map(function(b) {
    var v = (b < 0) ? b + 256 : b;
    var s = v.toString(16);
    return s.length === 1 ? '0' + s : s;
  }).join('').toUpperCase();
  return 'QR-' + nonce.toUpperCase() + '-' + sig;
}

function signSessionString_(payloadStr) {
  var secret = getSecretKey_();
  var bytes = Utilities.computeHmacSha256Signature(payloadStr, secret);
  return Utilities.base64EncodeWebSafe(bytes).substring(0, 20);
}

function loginUser(username, password, deviceInfo) {
  if (!username || !password) {
    return { success: false, message: 'Username dan password wajib diisi.' };
  }
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(SHEETS.PENGGUNA);
  var data = sh.getDataRange().getValues();
  var targetHash = hashPassword_(String(password).trim());
  var uname = String(username).trim().toLowerCase();

  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    if (String(row[1]).trim().toLowerCase() === uname && String(row[6]) === 'Aktif') {
      if (String(row[2]) === targetHash) {
        var token = Utilities.getUuid().replace(/-/g, '');
        var sessionObj = {
          idPengguna: row[0],
          username: row[1],
          nama: row[3],
          role: row[4],
          idGuru: row[5] || '',
          loginAt: new Date().getTime(),
          expiresAt: new Date().getTime() + (APP_CONFIG.SESSION_TTL_SECONDS * 1000)
        };
        CacheService.getScriptCache().put('SESSION_' + token, JSON.stringify(sessionObj), APP_CONFIG.SESSION_TTL_SECONDS);
        logActivity_(row[3] + ' (' + row[4] + ')', 'LOGIN', 'Login berhasil ke sistem', deviceInfo || 'Web Browser');
        return { success: true, token: token, user: sessionObj, appUrl: ScriptApp.getService().getUrl() };
      }
      logActivity_(uname, 'LOGIN_GAGAL', 'Password salah', deviceInfo || 'Web Browser');
      return { success: false, message: 'Password tidak sesuai.' };
    }
  }
  return { success: false, message: 'Akun tidak ditemukan atau nonaktif.' };
}

function verifySession(token) {
  if (!token) return null;
  var raw = CacheService.getScriptCache().get('SESSION_' + token);
  if (!raw) return null;
  try {
    var obj = JSON.parse(raw);
    if (new Date().getTime() > obj.expiresAt) return null;
    return obj;
  } catch (e) {
    return null;
  }
}

function logoutUser(token) {
  var sess = verifySession(token);
  if (sess) {
    logActivity_(sess.nama, 'LOGOUT', 'Keluar dari sistem', 'Web Browser');
    CacheService.getScriptCache().remove('SESSION_' + token);
  }
  return { success: true };
}

function requireRole_(token, allowedRoles) {
  var sess = verifySession(token);
  if (!sess) {
    throw new Error('Sesi berakhir atau tidak valid. Silakan login kembali.');
  }
  if (allowedRoles && allowedRoles.length > 0 && allowedRoles.indexOf(sess.role) === -1) {
    throw new Error('Akses ditolak: peran ' + sess.role + ' tidak memiliki izin untuk aksi ini.');
  }
  return sess;
}

function logActivity_(pengguna, aktivitas, keterangan, deviceInfo) {
  try {
    var ss = getSpreadsheet_();
    var sh = ss.getSheetByName(SHEETS.LOG);
    var tz = getSettingsCached_().zonaWaktu || 'Asia/Jakarta';
    var nowStr = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm:ss');
    sh.appendRow(['LOG-' + new Date().getTime(), nowStr, pengguna, aktivitas, keterangan, deviceInfo || '-']);
  } catch (e) {
    // Abaikan error log sekunder agar transaksi utama tidak gagal
  }
}

/**
 * ============================================================================
 * CACHE & BATCH DATA HELPERS
 * ============================================================================
 */
function clearReferenceCache_() {
  var cache = CacheService.getScriptCache();
  cache.removeAll(['REF_SETTINGS', 'REF_SISWA', 'REF_GURU', 'REF_KELAS', 'REF_MAPEL', 'REF_JADWAL']);
}

function getSheetRows_(sheetName) {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(sheetName);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
}

function getSettingsCached_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('REF_SETTINGS');
  if (cached) return JSON.parse(cached);

  var rows = getSheetRows_(SHEETS.PENGATURAN);
  var r = rows[0] || [];
  var extra = {};
  try { extra = JSON.parse(r[11] || '{}'); } catch (e) { extra = {}; }
  var obj = {
    id: r[0] || 'SET-001',
    namaSekolah: r[1] || 'Sekolah Nusantara',
    npsn: r[2] || '',
    alamat: r[3] || '',
    logoSekolah: r[4] || '',
    kepalaSekolah: r[5] || '',
    tahunPelajaran: r[6] || '2026/2027',
    semester: r[7] || 'Ganjil',
    zonaWaktu: r[8] || 'Asia/Jakarta',
    jamBatasTerlambat: r[9] || '07:10',
    toleransiAbsensi: Number(r[10] || 10),
    extra: extra
  };
  cache.put('REF_SETTINGS', JSON.stringify(obj), APP_CONFIG.CACHE_TTL_SECONDS);
  return obj;
}

function getStudentsCached_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('REF_SISWA');
  if (cached) return JSON.parse(cached);

  var rows = getSheetRows_(SHEETS.SISWA);
  var list = rows.map(function(r) {
    return {
      idSiswa: r[0], nis: String(r[1]), nisn: String(r[2]), namaSiswa: r[3],
      jenisKelamin: r[4], tempatLahir: r[5], tanggalLahir: formatDateCell_(r[6]),
      kelas: r[7], rombel: r[8], alamat: r[9], hpOrangTua: String(r[10]),
      fotoSiswa: r[11], tokenQr: r[12], statusSiswa: r[13]
    };
  });
  cache.put('REF_SISWA', JSON.stringify(list), APP_CONFIG.CACHE_TTL_SECONDS);
  return list;
}

function getSchedulesCached_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('REF_JADWAL');
  if (cached) return JSON.parse(cached);

  var rows = getSheetRows_(SHEETS.JADWAL);
  var list = rows.map(function(r) {
    return {
      idJadwal: r[0], hari: r[1], idKelas: r[2], namaKelas: r[3],
      idMapel: r[4], mataPelajaran: r[5], idGuru: r[6], namaGuru: r[7],
      jamMulai: formatTimeCell_(r[8]), jamSelesai: formatTimeCell_(r[9]),
      tahunPelajaran: r[10], semester: r[11], status: r[12]
    };
  });
  cache.put('REF_JADWAL', JSON.stringify(list), APP_CONFIG.CACHE_TTL_SECONDS);
  return list;
}

function formatDateCell_(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'Asia/Jakarta', 'yyyy-MM-dd');
  }
  return String(val);
}

function formatTimeCell_(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'Asia/Jakarta', 'HH:mm');
  }
  return String(val).replace('.', ':');
}

function getIndonesianDayName_(dateObj, tz) {
  var dayNum = Number(Utilities.formatDate(dateObj, tz || 'Asia/Jakarta', 'u')); // 1=Mon..7=Sun
  var map = { 1: 'Senin', 2: 'Selasa', 3: 'Rabu', 4: 'Kamis', 5: 'Jumat', 6: 'Sabtu', 7: 'Minggu' };
  return map[dayNum] || 'Senin';
}

function timeToMinutes_(hhmm) {
  var p = String(hhmm).replace('.', ':').split(':');
  return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
}

/**
 * ============================================================================
 * CORE FEATURE: ABSENSI DUA KALI PER JAM PELAJARAN (MASUK & PULANG)
 * ============================================================================
 */
function getActiveSchedules(token, dateStr) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah']);
  var settings = getSettingsCached_();
  var tz = settings.zonaWaktu || 'Asia/Jakarta';
  var now = new Date();
  var targetDate = dateStr || Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var dayName = getIndonesianDayName_(new Date(targetDate + 'T08:00:00'), tz);
  var currentTime = Utilities.formatDate(now, tz, 'HH:mm');

  var schedules = getSchedulesCached_().filter(function(j) {
    if (j.status !== 'Aktif') return false;
    if (j.hari !== dayName) return false;
    if (user.role === 'Guru' && user.idGuru && j.idGuru !== user.idGuru) return false;
    return true;
  });

  return {
    success: true,
    tanggal: targetDate,
    hari: dayName,
    jamServer: currentTime,
    settings: settings,
    schedules: schedules
  };
}

/**
 * Generate QR Dinamis Sesi Guru untuk mencegah pemindaian lintas sesi/jadwal
 */
function generateDynamicSessionQr(token, jadwalId, mode) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru']);
  var settings = getSettingsCached_();
  var tz = settings.zonaWaktu || 'Asia/Jakarta';
  var tanggal = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var exp = new Date().getTime() + (10 * 60 * 1000); // berlaku 10 menit
  var payload = ['SESI', jadwalId, tanggal, mode, exp].join('|');
  var sig = signSessionString_(payload);
  return {
    success: true,
    sessionQrToken: payload + '|' + sig,
    expiresAt: exp,
    generatedBy: user.nama
  };
}

/**
 * Membuka sesi pelajaran dan otomatis menginisialisasi baris absensi
 * seluruh siswa aktif di kelas terkait agar siswa yang tidak scan
 * tetap tercatat sebagai Tidak Hadir saat sesi ditutup.
 */
function openAttendanceSession(token, jadwalId, tanggal) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru']);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(APP_CONFIG.LOCK_TIMEOUT_MS)) {
    return { success: false, message: 'Server sedang sibuk. Silakan coba beberapa detik lagi.' };
  }
  try {
    var settings = getSettingsCached_();
    var tz = settings.zonaWaktu || 'Asia/Jakarta';
    var tgl = tanggal || Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
    var jadwal = getSchedulesCached_().filter(function(j) { return j.idJadwal === jadwalId; })[0];
    if (!jadwal) return { success: false, message: 'Jadwal tidak ditemukan.' };

    var ss = getSpreadsheet_();
    var shAbs = ss.getSheetByName(SHEETS.ABSENSI);
    var absRows = getSheetRows_(SHEETS.ABSENSI);

    var existingMap = {};
    absRows.forEach(function(r) {
      if (formatDateCell_(r[1]) === tgl && r[7] === jadwalId) {
        existingMap[r[2]] = true; // ID Siswa
      }
    });

    var classStudents = getStudentsCached_().filter(function(s) {
      return s.statusSiswa === 'Aktif' && s.kelas === jadwal.namaKelas;
    });

    var newRows = [];
    classStudents.forEach(function(s) {
      if (!existingMap[s.idSiswa]) {
        var absId = 'ABS-' + tgl.replace(/-/g, '') + '-' + jadwalId + '-' + s.idSiswa;
        newRows.push([
          absId, tgl, s.idSiswa, s.nis, s.namaSiswa,
          jadwal.idKelas, jadwal.namaKelas, jadwal.idJadwal, jadwal.mataPelajaran,
          jadwal.idGuru, jadwal.namaGuru, jadwal.jamMulai, jadwal.jamSelesai,
          '-', 'Belum Scan', '-', 'Belum Absen Pulang', 'Belum Selesai', '', 'Sistem'
        ]);
      }
    });

    if (newRows.length > 0) {
      shAbs.getRange(shAbs.getLastRow() + 1, 1, newRows.length, 20).setValues(newRows);
    }

    logActivity_(user.nama, 'BUKA_SESI', 'Membuka sesi ' + jadwal.mataPelajaran + ' (' + jadwal.namaKelas + ')', 'Web App');
    return getSessionAttendanceList(token, jadwalId, tgl);
  } finally {
    lock.releaseLock();
  }
}

function getSessionAttendanceList(token, jadwalId, tanggal) {
  requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah']);
  var settings = getSettingsCached_();
  var tz = settings.zonaWaktu || 'Asia/Jakarta';
  var tgl = tanggal || Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var rows = getSheetRows_(SHEETS.ABSENSI);

  var records = [];
  rows.forEach(function(r) {
    if (formatDateCell_(r[1]) === tgl && r[7] === jadwalId) {
      records.push({
        idAbsensi: r[0], tanggal: formatDateCell_(r[1]), idSiswa: r[2], nis: String(r[3]),
        namaSiswa: r[4], idKelas: r[5], namaKelas: r[6], idJadwal: r[7],
        mataPelajaran: r[8], idGuru: r[9], namaGuru: r[10],
        jamMulai: formatTimeCell_(r[11]), jamSelesai: formatTimeCell_(r[12]),
        waktuMasuk: r[13], statusMasuk: r[14], waktuPulang: r[15], statusPulang: r[16],
        statusAkhir: r[17], keterangan: r[18], metode: r[19]
      });
    }
  });

  return { success: true, tanggal: tgl, jadwalId: jadwalId, records: records };
}

/**
 * Memproses Scan QR Code Siswa (Absensi Masuk / Pulang)
 * Dilindungi LockService agar scan bersamaan tidak duplikat.
 */
function processQrScan(token, payload) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru']);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(APP_CONFIG.LOCK_TIMEOUT_MS)) {
    return { success: false, message: 'Antrean scan penuh, silakan ulangi pemindaian.' };
  }

  try {
    var settings = getSettingsCached_();
    var tz = settings.zonaWaktu || 'Asia/Jakarta';
    var now = new Date();
    var serverDate = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
    var serverTime = Utilities.formatDate(now, tz, 'HH:mm:ss');
    var serverHHMM = Utilities.formatDate(now, tz, 'HH:mm');

    var jadwalId = payload.jadwalId;
    var mode = payload.mode; // 'MASUK' | 'PULANG'
    var qrToken = String(payload.qrToken || '').trim();
    var sessionQrToken = String(payload.sessionQrToken || '').trim();
    var allowCrossClass = Boolean(payload.allowCrossClass || (settings.extra && settings.extra.izinLintasKelas));

    // Validasi QR Dinamis Sesi jika diaktifkan
    if (settings.extra && settings.extra.wajibQrDinamisSesi && sessionQrToken) {
      var parts = sessionQrToken.split('|');
      if (parts.length !== 6 || parts[0] !== 'SESI' || parts[1] !== jadwalId || parts[3] !== mode) {
        return { success: false, message: 'QR Sesi Dinamis tidak cocok dengan jadwal atau mode absensi saat ini.' };
      }
      var expectedSig = signSessionString_(parts.slice(0, 5).join('|'));
      if (parts[5] !== expectedSig || now.getTime() > Number(parts[4])) {
        return { success: false, message: 'QR Sesi Dinamis sudah kedaluwarsa. Muat ulang QR Sesi.' };
      }
    }

    var jadwal = getSchedulesCached_().filter(function(j) { return j.idJadwal === jadwalId; })[0];
    if (!jadwal) return { success: false, message: 'Jadwal pelajaran tidak ditemukan.' };

    // Validasi waktu berdasarkan jam server
    var nowMin = timeToMinutes_(serverHHMM);
    var startMin = timeToMinutes_(jadwal.jamMulai);
    var endMin = timeToMinutes_(jadwal.jamSelesai);
    var bukaMasuk = Number((settings.extra && settings.extra.bukaMasukMenit) || 15);
    var tutupMasuk = Number((settings.extra && settings.extra.tutupMasukMenit) || 30);
    var bukaPulang = Number((settings.extra && settings.extra.bukaPulangMenit) || 15);
    var tutupPulang = Number((settings.extra && settings.extra.tutupPulangMenit) || 30);
    var toleransi = Number(settings.toleransiAbsensi || 10);

    if (!payload.bypassTimeRule) {
      if (mode === 'MASUK') {
        if (nowMin < startMin - bukaMasuk) {
          return { success: false, message: 'Absensi masuk belum dibuka (dibuka ' + bukaMasuk + ' menit sebelum jam mulai).' };
        }
        if (nowMin > startMin + tutupMasuk) {
          return { success: false, message: 'Batas waktu absensi masuk telah berakhir.' };
        }
      } else if (mode === 'PULANG') {
        if (nowMin < endMin - bukaPulang) {
          return { success: false, message: 'Absensi pulang belum dibuka (dibuka ' + bukaPulang + ' menit sebelum jam selesai).' };
        }
        if (nowMin > endMin + tutupPulang) {
          return { success: false, message: 'Batas waktu absensi pulang telah berakhir.' };
        }
      }
    }

    // Identifikasi siswa via Token QR (bukan NIS/NISN langsung)
    var student = getStudentsCached_().filter(function(s) {
      return s.tokenQr === qrToken && s.statusSiswa === 'Aktif';
    })[0];

    if (!student) {
      return { success: false, message: 'QR Code siswa tidak valid atau siswa nonaktif.' };
    }

    if (student.kelas !== jadwal.namaKelas && !allowCrossClass) {
      return {
        success: false,
        message: 'Siswa ' + student.namaSiswa + ' terdaftar di kelas ' + student.kelas + ', bukan kelas sesi ini (' + jadwal.namaKelas + ').'
      };
    }

    // Pastikan baris absensi sudah ada
    var ss = getSpreadsheet_();
    var shAbs = ss.getSheetByName(SHEETS.ABSENSI);
    var absData = shAbs.getDataRange().getValues();
    var rowIndex = -1;
    for (var i = 1; i < absData.length; i++) {
      if (formatDateCell_(absData[i][1]) === serverDate && absData[i][7] === jadwalId && absData[i][2] === student.idSiswa) {
        rowIndex = i + 1;
        break;
      }
    }

    if (rowIndex === -1) {
      var absId = 'ABS-' + serverDate.replace(/-/g, '') + '-' + jadwalId + '-' + student.idSiswa;
      var newRow = [
        absId, serverDate, student.idSiswa, student.nis, student.namaSiswa,
        jadwal.idKelas, jadwal.namaKelas, jadwal.idJadwal, jadwal.mataPelajaran,
        jadwal.idGuru, jadwal.namaGuru, jadwal.jamMulai, jadwal.jamSelesai,
        '-', 'Belum Scan', '-', 'Belum Absen Pulang', 'Belum Selesai', '', 'QR Code'
      ];
      shAbs.appendRow(newRow);
      rowIndex = shAbs.getLastRow();
      absData.push(newRow);
    }

    var currentRow = shAbs.getRange(rowIndex, 1, 1, 20).getValues()[0];
    var statusMasuk = currentRow[14];
    var statusPulang = currentRow[16];

    if (mode === 'MASUK') {
      if (statusMasuk === 'Hadir' || statusMasuk === 'Terlambat') {
        return { success: false, message: student.namaSiswa + ' sudah melakukan absensi masuk pada pukul ' + currentRow[13] + '.' };
      }
      var newStatusMasuk = (nowMin > startMin + toleransi) ? 'Terlambat' : 'Hadir';
      currentRow[13] = serverTime;
      currentRow[14] = newStatusMasuk;
      currentRow[17] = calculateFinalStatus_(newStatusMasuk, currentRow[16]);
      currentRow[19] = payload.metode || 'QR Code';
      shAbs.getRange(rowIndex, 1, 1, 20).setValues([currentRow]);

      sendWhatsAppNotification_(settings, student, jadwal, 'MASUK', serverTime, newStatusMasuk);
      logActivity_(user.nama, 'SCAN_MASUK', student.namaSiswa + ' (' + newStatusMasuk + ') pada ' + jadwal.mataPelajaran, 'QR Scanner');

      return {
        success: true,
        mode: 'MASUK',
        student: student,
        status: newStatusMasuk,
        waktu: serverTime,
        message: 'Absensi Masuk berhasil dicatat: ' + student.namaSiswa + ' (' + newStatusMasuk + ')'
      };
    } else {
      // Mode PULANG
      if (statusMasuk !== 'Hadir' && statusMasuk !== 'Terlambat' && statusMasuk !== 'Dispensasi' && !payload.adminOverride) {
        return { success: false, message: 'Ditolak: ' + student.namaSiswa + ' belum melakukan absensi masuk pada sesi ini.' };
      }
      if (statusPulang === 'Sudah Absen Pulang' || statusPulang === 'Pulang Lebih Awal') {
        return { success: false, message: student.namaSiswa + ' sudah melakukan absensi pulang pada pukul ' + currentRow[15] + '.' };
      }
      var newStatusPulang = (nowMin < endMin - 5) ? 'Pulang Lebih Awal' : 'Sudah Absen Pulang';
      currentRow[15] = serverTime;
      currentRow[16] = newStatusPulang;
      currentRow[17] = calculateFinalStatus_(currentRow[14], newStatusPulang);
      currentRow[19] = payload.metode || 'QR Code';
      shAbs.getRange(rowIndex, 1, 1, 20).setValues([currentRow]);

      sendWhatsAppNotification_(settings, student, jadwal, 'PULANG', serverTime, newStatusPulang);
      logActivity_(user.nama, 'SCAN_PULANG', student.namaSiswa + ' (' + newStatusPulang + ') pada ' + jadwal.mataPelajaran, 'QR Scanner');

      return {
        success: true,
        mode: 'PULANG',
        student: student,
        status: newStatusPulang,
        statusAkhir: currentRow[17],
        waktu: serverTime,
        message: 'Absensi Pulang berhasil dicatat: ' + student.namaSiswa + ' (' + currentRow[17] + ')'
      };
    }
  } finally {
    lock.releaseLock();
  }
}

function calculateFinalStatus_(statusMasuk, statusPulang) {
  if (statusMasuk === 'Izin' || statusMasuk === 'Sakit' || statusMasuk === 'Dispensasi') {
    return statusMasuk;
  }
  if (statusMasuk === 'Tidak Hadir' || statusMasuk === 'Belum Scan') {
    return 'Tidak Hadir';
  }
  if (statusPulang === 'Sudah Absen Pulang' || statusPulang === 'Pulang Lebih Awal' || statusPulang === 'Dispensasi') {
    return (statusMasuk === 'Terlambat') ? 'Terlambat' : 'Hadir Lengkap';
  }
  return 'Hadir Tidak Lengkap';
}

function manualAttendanceUpdate(token, payload) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru']);
  if (!payload.keterangan || String(payload.keterangan).trim().length < 3) {
    return { success: false, message: 'Alasan/keterangan koreksi manual wajib diisi.' };
  }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(APP_CONFIG.LOCK_TIMEOUT_MS)) {
    return { success: false, message: 'Server sibuk, coba lagi.' };
  }
  try {
    var ss = getSpreadsheet_();
    var shAbs = ss.getSheetByName(SHEETS.ABSENSI);
    var data = shAbs.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (data[i][0] === payload.idAbsensi) {
        var row = data[i];
        if (payload.statusMasuk) row[14] = payload.statusMasuk;
        if (payload.waktuMasuk) row[13] = payload.waktuMasuk;
        if (payload.statusPulang) row[16] = payload.statusPulang;
        if (payload.waktuPulang) row[15] = payload.waktuPulang;
        row[17] = calculateFinalStatus_(row[14], row[16]);
        row[18] = payload.keterangan;
        row[19] = 'Manual (' + user.nama + ')';
        shAbs.getRange(i + 1, 1, 1, 20).setValues([row]);
        logActivity_(user.nama, 'KOREKSI_MANUAL', row[4] + ' -> ' + row[17] + ' (' + payload.keterangan + ')', 'Web App');
        return { success: true, message: 'Status absensi berhasil diperbarui.' };
      }
    }
    return { success: false, message: 'Data absensi tidak ditemukan.' };
  } finally {
    lock.releaseLock();
  }
}

function closeAttendanceSession(token, jadwalId, tanggal) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru']);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(APP_CONFIG.LOCK_TIMEOUT_MS)) {
    return { success: false, message: 'Server sibuk.' };
  }
  try {
    var settings = getSettingsCached_();
    var tz = settings.zonaWaktu || 'Asia/Jakarta';
    var tgl = tanggal || Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
    var ss = getSpreadsheet_();
    var shAbs = ss.getSheetByName(SHEETS.ABSENSI);
    var data = shAbs.getDataRange().getValues();
    var updated = 0;

    for (var i = 1; i < data.length; i++) {
      if (formatDateCell_(data[i][1]) === tgl && data[i][7] === jadwalId) {
        if (data[i][14] === 'Belum Scan') {
          data[i][14] = 'Tidak Hadir';
          data[i][16] = 'Belum Absen Pulang';
          data[i][17] = 'Tidak Hadir';
          updated++;
        } else {
          data[i][17] = calculateFinalStatus_(data[i][14], data[i][16]);
          updated++;
        }
      }
    }
    if (updated > 0 && data.length > 1) {
      shAbs.getRange(2, 1, data.length - 1, 20).setValues(data.slice(1));
    }
    logActivity_(user.nama, 'TUTUP_SESI', 'Menutup sesi ' + jadwalId + ' (' + updated + ' siswa difinalisasi)', 'Web App');
    return { success: true, message: 'Sesi pelajaran berhasil ditutup dan status akhir siswa telah difinalisasi.' };
  } finally {
    lock.releaseLock();
  }
}

function syncOfflineQueue(token, queueItems) {
  requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru']);
  var results = [];
  (queueItems || []).forEach(function(item) {
    item.bypassTimeRule = true; // Data offline disinkronkan setelah koneksi kembali
    item.metode = 'QR Code (Offline Sync)';
    results.push(processQrScan(token, item));
  });
  return { success: true, syncedCount: results.length, results: results };
}

/**
 * ============================================================================
 * WHATSAPP GATEWAY NOTIFICATION (UrlFetchApp)
 * ============================================================================
 */
function sendWhatsAppNotification_(settings, student, jadwal, mode, waktu, status) {
  try {
    var extra = settings.extra || {};
    if (!extra.waEnabled || !extra.waApiUrl || !student.hpOrangTua) return;

    var tpl = (mode === 'MASUK') ? extra.waTemplateMasuk : extra.waTemplatePulang;
    var msg = (tpl || '')
      .replace('{NAMA}', student.namaSiswa)
      .replace('{KELAS}', jadwal.namaKelas)
      .replace('{MAPEL}', jadwal.mataPelajaran)
      .replace('{WAKTU}', waktu)
      .replace('{STATUS}', status);

    UrlFetchApp.fetch(extra.waApiUrl, {
      method: 'post',
      headers: { Authorization: extra.waApiToken || '' },
      payload: { target: student.hpOrangTua, message: msg },
      muteHttpExceptions: true
    });
  } catch (e) {
    // Log kegagalan tanpa menggagalkan scan absensi
  }
}

/**
 * ============================================================================
 * DASHBOARD, MONITORING REAL-TIME & LAPORAN
 * ============================================================================
 */
function getDashboardData(token) {
  requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah']);
  var settings = getSettingsCached_();
  var tz = settings.zonaWaktu || 'Asia/Jakarta';
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var dayName = getIndonesianDayName_(new Date(), tz);

  var students = getStudentsCached_().filter(function(s) { return s.statusSiswa === 'Aktif'; });
  var teachers = getSheetRows_(SHEETS.GURU).filter(function(g) { return g[7] === 'Aktif'; });
  var classes = getSheetRows_(SHEETS.KELAS).filter(function(c) { return c[5] === 'Aktif'; });
  var schedulesToday = getSchedulesCached_().filter(function(j) { return j.status === 'Aktif' && j.hari === dayName; });
  var absRows = getSheetRows_(SHEETS.ABSENSI);

  var todayAbs = absRows.filter(function(r) { return formatDateCell_(r[1]) === today; });
  var counts = { hadir: 0, terlambat: 0, izin: 0, sakit: 0, tidakHadir: 0, belumPulang: 0 };
  var pendingCheckout = [];

  todayAbs.forEach(function(r) {
    if (r[14] === 'Hadir') counts.hadir++;
    else if (r[14] === 'Terlambat') counts.terlambat++;
    else if (r[14] === 'Izin') counts.izin++;
    else if (r[14] === 'Sakit') counts.sakit++;
    else if (r[14] === 'Tidak Hadir') counts.tidakHadir++;
    if ((r[14] === 'Hadir' || r[14] === 'Terlambat') && r[16] === 'Belum Absen Pulang') {
      counts.belumPulang++;
      pendingCheckout.push({
        idAbsensi: r[0], namaSiswa: r[4], namaKelas: r[6], mataPelajaran: r[8], waktuMasuk: r[13]
      });
    }
  });

  // Persentase per kelas
  var byClass = classes.map(function(c) {
    var kName = c[2];
    var recs = todayAbs.filter(function(r) { return r[6] === kName; });
    var present = recs.filter(function(r) { return r[14] === 'Hadir' || r[14] === 'Terlambat'; }).length;
    var totalK = recs.length || students.filter(function(s) { return s.kelas === kName; }).length;
    return { kelas: kName, total: totalK, hadir: present, persen: recs.length ? Math.round((present / recs.length) * 100) : 0 };
  });

  // Per mata pelajaran
  var subjMap = {};
  todayAbs.forEach(function(r) {
    var mp = r[8];
    if (!subjMap[mp]) subjMap[mp] = { mapel: mp, hadir: 0, tidakHadir: 0 };
    if (r[14] === 'Hadir' || r[14] === 'Terlambat') subjMap[mp].hadir++;
    else subjMap[mp].tidakHadir++;
  });
  var bySubject = Object.keys(subjMap).map(function(k) { return subjMap[k]; });

  // Tren mingguan (7 tanggal terakhir)
  var dateMap = {};
  absRows.forEach(function(r) {
    var d = formatDateCell_(r[1]);
    if (!d) return;
    if (!dateMap[d]) dateMap[d] = { total: 0, hadir: 0 };
    dateMap[d].total++;
    if (r[14] === 'Hadir' || r[14] === 'Terlambat') dateMap[d].hadir++;
  });
  var sortedDates = Object.keys(dateMap).sort().slice(-7);
  var weeklyTrend = sortedDates.map(function(d) {
    var v = dateMap[d];
    return { tanggal: d, hadir: v.hadir, persen: v.total ? Math.round((v.hadir / v.total) * 100) : 0 };
  });

  return {
    success: true,
    today: today,
    dayName: dayName,
    totals: {
      siswaAktif: students.length,
      guruAktif: teachers.length,
      kelasAktif: classes.length,
      sesiHariIni: schedulesToday.length
    },
    counts: counts,
    byClass: byClass,
    bySubject: bySubject,
    weeklyTrend: weeklyTrend,
    schedulesToday: schedulesToday,
    pendingCheckout: pendingCheckout.slice(0, 6),
    recentScans: todayAbs.slice(-10).reverse().map(function(r) {
      return {
        nis: String(r[3]), namaSiswa: r[4], kelas: r[6], mapel: r[8],
        waktuMasuk: r[13], statusMasuk: r[14],
        waktuPulang: r[15], statusPulang: r[16], statusAkhir: r[17]
      };
    })
  };
}

function getMonitoringData(token, jadwalId, lastHash) {
  requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah']);
  var settings = getSettingsCached_();
  var tz = settings.zonaWaktu || 'Asia/Jakarta';
  var now = new Date();
  var today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var jamDigital = Utilities.formatDate(now, tz, 'HH:mm:ss');

  var res = getSessionAttendanceList(token, jadwalId, today);
  var hash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(res.records)));
  if (lastHash && lastHash === hash) {
    return { success: true, unchanged: true, jamDigital: jamDigital, tanggal: today, hash: hash };
  }

  var sudahMasuk = 0, sudahPulang = 0, belumAbsen = 0;
  res.records.forEach(function(r) {
    if (r.statusMasuk === 'Hadir' || r.statusMasuk === 'Terlambat') sudahMasuk++;
    else belumAbsen++;
    if (r.statusPulang === 'Sudah Absen Pulang' || r.statusPulang === 'Pulang Lebih Awal') sudahPulang++;
  });

  return {
    success: true,
    unchanged: false,
    hash: hash,
    jamDigital: jamDigital,
    tanggal: today,
    sekolah: settings.namaSekolah,
    summary: {
      total: res.records.length,
      sudahMasuk: sudahMasuk,
      sudahPulang: sudahPulang,
      belumAbsen: belumAbsen
    },
    records: res.records
  };
}

/**
 * ============================================================================
 * CRUD DATA MASTER & PAGINASI SERVER-SIDE
 * ============================================================================
 */
function getStudentsPaginated(token, params) {
  requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah']);
  var all = getStudentsCached_();
  var q = String((params && params.search) || '').toLowerCase();
  var kelas = (params && params.kelas) || '';
  var status = (params && params.status) || '';
  var page = Number((params && params.page) || 1);
  var pageSize = Number((params && params.pageSize) || 15);

  var filtered = all.filter(function(s) {
    var matchQ = !q || s.namaSiswa.toLowerCase().indexOf(q) > -1 || s.nis.indexOf(q) > -1 || s.nisn.indexOf(q) > -1;
    var matchK = !kelas || s.kelas === kelas;
    var matchS = !status || s.statusSiswa === status;
    return matchQ && matchK && matchS;
  });

  var total = filtered.length;
  var start = (page - 1) * pageSize;
  return {
    success: true,
    total: total,
    page: page,
    pageSize: pageSize,
    rows: filtered.slice(start, start + pageSize)
  };
}

function saveStudent(token, studentObj) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(SHEETS.SISWA);
  var data = sh.getDataRange().getValues();
  var isNew = !studentObj.idSiswa;
  var id = studentObj.idSiswa || ('SIS-' + new Date().getTime());
  var qrToken = studentObj.tokenQr || generateQrToken_(id);

  var rowValues = [
    id, studentObj.nis, studentObj.nisn, studentObj.namaSiswa,
    studentObj.jenisKelamin, studentObj.tempatLahir || '', studentObj.tanggalLahir || '',
    studentObj.kelas, studentObj.rombel || '', studentObj.alamat || '',
    studentObj.hpOrangTua || '', studentObj.fotoSiswa || '', qrToken, studentObj.statusSiswa || 'Aktif'
  ];

  if (isNew) {
    sh.appendRow(rowValues);
    logActivity_(user.nama, 'TAMBAH_SISWA', studentObj.namaSiswa, 'Web App');
  } else {
    for (var i = 1; i < data.length; i++) {
      if (data[i][0] === id) {
        sh.getRange(i + 1, 1, 1, 14).setValues([rowValues]);
        logActivity_(user.nama, 'UBAH_SISWA', studentObj.namaSiswa, 'Web App');
        break;
      }
    }
  }
  clearReferenceCache_();
  return { success: true, idSiswa: id, tokenQr: qrToken };
}

function regenerateStudentQr(token, idSiswa) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(SHEETS.SISWA);
  var data = sh.getDataRange().getValues();
  var newToken = generateQrToken_(idSiswa);
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === idSiswa) {
      sh.getRange(i + 1, 13).setValue(newToken);
      clearReferenceCache_();
      logActivity_(user.nama, 'REGENERATE_QR', 'Memperbarui QR Token siswa ' + data[i][3], 'Web App');
      return { success: true, tokenQr: newToken };
    }
  }
  return { success: false, message: 'Siswa tidak ditemukan.' };
}

function deleteStudent(token, idSiswa) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(SHEETS.SISWA);
  var data = sh.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === idSiswa) {
      sh.deleteRow(i + 1);
      clearReferenceCache_();
      logActivity_(user.nama, 'HAPUS_SISWA', data[i][3], 'Web App');
      return { success: true };
    }
  }
  return { success: false, message: 'Siswa tidak ditemukan.' };
}

/**
 * Validasi jadwal bentrok Guru & Kelas saat menyimpan Jadwal Pelajaran
 */
function saveSchedule(token, obj) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var existing = getSchedulesCached_();
  var newStart = timeToMinutes_(obj.jamMulai);
  var newEnd = timeToMinutes_(obj.jamSelesai);
  if (newEnd <= newStart) {
    return { success: false, message: 'Jam selesai harus lebih besar dari jam mulai.' };
  }

  for (var i = 0; i < existing.length; i++) {
    var j = existing[i];
    if (j.idJadwal === obj.idJadwal || j.status !== 'Aktif' || j.hari !== obj.hari) continue;
    var jStart = timeToMinutes_(j.jamMulai);
    var jEnd = timeToMinutes_(j.jamSelesai);
    var overlap = (newStart < jEnd) && (newEnd > jStart);
    if (overlap) {
      if (j.idGuru === obj.idGuru) {
        return { success: false, message: 'Jadwal bentrok: Guru ' + j.namaGuru + ' sudah mengajar di kelas ' + j.namaKelas + ' (' + j.jamMulai + '-' + j.jamSelesai + ').' };
      }
      if (j.idKelas === obj.idKelas) {
        return { success: false, message: 'Jadwal bentrok: Kelas ' + j.namaKelas + ' sudah ada mapel ' + j.mataPelajaran + ' (' + j.jamMulai + '-' + j.jamSelesai + ').' };
      }
    }
  }

  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(SHEETS.JADWAL);
  var id = obj.idJadwal || ('JDW-' + new Date().getTime());
  var row = [
    id, obj.hari, obj.idKelas, obj.namaKelas, obj.idMapel, obj.mataPelajaran,
    obj.idGuru, obj.namaGuru, obj.jamMulai, obj.jamSelesai,
    obj.tahunPelajaran || '2026/2027', obj.semester || 'Ganjil', obj.status || 'Aktif'
  ];

  var data = sh.getDataRange().getValues();
  var updated = false;
  for (var r = 1; r < data.length; r++) {
    if (data[r][0] === id) {
      sh.getRange(r + 1, 1, 1, 13).setValues([row]);
      updated = true;
      break;
    }
  }
  if (!updated) sh.appendRow(row);
  clearReferenceCache_();
  logActivity_(user.nama, 'SIMPAN_JADWAL', obj.mataPelajaran + ' - ' + obj.namaKelas, 'Web App');
  return { success: true, idJadwal: id };
}

function getMasterBundle(token) {
  requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah']);
  return {
    success: true,
    settings: getSettingsCached_(),
    kelas: getSheetRows_(SHEETS.KELAS).map(function(r) {
      return { idKelas: r[0], tingkat: r[1], namaKelas: r[2], waliKelas: r[3], tahunPelajaran: r[4], status: r[5] };
    }),
    mapel: getSheetRows_(SHEETS.MAPEL).map(function(r) {
      return { idMapel: r[0], kodeMapel: r[1], namaMapel: r[2], kkm: r[3], status: r[4] };
    }),
    guru: getSheetRows_(SHEETS.GURU).map(function(r) {
      return { idGuru: r[0], nip: r[1], namaGuru: r[2], email: r[3], hp: r[4], status: r[7] };
    }),
    jadwal: getSchedulesCached_()
  };
}

function saveSettings(token, settingsObj) {
  var user = requireRole_(token, ['Super Admin']);
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(SHEETS.PENGATURAN);
  var row = [
    'SET-001', settingsObj.namaSekolah, settingsObj.npsn, settingsObj.alamat,
    settingsObj.logoSekolah || '', settingsObj.kepalaSekolah,
    settingsObj.tahunPelajaran, settingsObj.semester, settingsObj.zonaWaktu || 'Asia/Jakarta',
    settingsObj.jamBatasTerlambat || '07:10', Number(settingsObj.toleransiAbsensi || 10),
    JSON.stringify(settingsObj.extra || {})
  ];
  sh.getRange(2, 1, 1, 12).setValues([row]);
  clearReferenceCache_();
  logActivity_(user.nama, 'UBAH_PENGATURAN', 'Memperbarui konfigurasi sekolah & aturan absensi', 'Web App');
  return { success: true };
}

function getReportData(token, filters) {
  requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah']);
  var f = filters || {};
  var rows = getSheetRows_(SHEETS.ABSENSI);
  var filtered = rows.filter(function(r) {
    var tgl = formatDateCell_(r[1]);
    if (f.startDate && tgl < f.startDate) return false;
    if (f.endDate && tgl > f.endDate) return false;
    if (f.kelas && r[6] !== f.kelas) return false;
    if (f.mapel && r[8] !== f.mapel) return false;
    if (f.guru && r[10] !== f.guru) return false;
    if (f.siswaId && r[2] !== f.siswaId) return false;
    if (f.status && r[17] !== f.status) return false;
    return true;
  }).map(function(r) {
    return {
      idAbsensi: r[0], tanggal: formatDateCell_(r[1]), idSiswa: r[2], nis: String(r[3]),
      namaSiswa: r[4], kelas: r[6], mapel: r[8], namaGuru: r[10],
      waktuMasuk: r[13], statusMasuk: r[14], waktuPulang: r[15],
      statusPulang: r[16], statusAkhir: r[17], keterangan: r[18]
    };
  });
  var page = Number(f.page || 1);
  var pageSize = Number(f.pageSize || 500);
  var start = (page - 1) * pageSize;
  return {
    success: true,
    settings: getSettingsCached_(),
    total: filtered.length,
    records: filtered.slice(start, start + pageSize)
  };
}

/**
 * CRUD GURU, KELAS, MAPEL, JADWAL, PENGGUNA, LOG & BULK SISWA
 */
function saveTeacher(token, obj) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(SHEETS.GURU);
  var id = obj.idGuru || ('GRU-' + new Date().getTime());
  var row = [id, obj.nip, obj.namaGuru, obj.email || '', obj.nomorHp || '', hashPassword_('guru123'), '', obj.status || 'Aktif'];
  var data = sh.getDataRange().getValues();
  var updated = false;
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === id) {
      row[5] = data[i][5];
      sh.getRange(i + 1, 1, 1, 8).setValues([row]);
      updated = true;
      break;
    }
  }
  if (!updated) sh.appendRow(row);
  logActivity_(user.nama, 'SIMPAN_GURU', obj.namaGuru, 'Web App');
  return { success: true, idGuru: id };
}

function deleteTeacher(token, idGuru) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var sh = getSpreadsheet_().getSheetByName(SHEETS.GURU);
  var data = sh.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === idGuru) {
      sh.deleteRow(i + 1);
      logActivity_(user.nama, 'HAPUS_GURU', data[i][2], 'Web App');
      return { success: true };
    }
  }
  return { success: false, message: 'Guru tidak ditemukan.' };
}

function saveClass(token, obj) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(SHEETS.KELAS);
  var settings = getSettingsCached_();
  var id = obj.idKelas || ('KLS-' + new Date().getTime());
  var row = [id, obj.tingkat, obj.namaKelas, obj.waliKelas || '', obj.tahunPelajaran || settings.tahunPelajaran, obj.status || 'Aktif'];
  var data = sh.getDataRange().getValues();
  var updated = false;
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === id) {
      sh.getRange(i + 1, 1, 1, 6).setValues([row]);
      updated = true;
      break;
    }
  }
  if (!updated) sh.appendRow(row);
  clearReferenceCache_();
  logActivity_(user.nama, 'SIMPAN_KELAS', obj.namaKelas, 'Web App');
  return { success: true, idKelas: id };
}

function deleteClass(token, idKelas) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var sh = getSpreadsheet_().getSheetByName(SHEETS.KELAS);
  var data = sh.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === idKelas) {
      sh.deleteRow(i + 1);
      clearReferenceCache_();
      logActivity_(user.nama, 'HAPUS_KELAS', data[i][2], 'Web App');
      return { success: true };
    }
  }
  return { success: false, message: 'Kelas tidak ditemukan.' };
}

function saveSubject(token, obj) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var sh = getSpreadsheet_().getSheetByName(SHEETS.MAPEL);
  var id = obj.idMapel || ('MPL-' + new Date().getTime());
  var row = [id, String(obj.kodeMapel || '').toUpperCase(), obj.namaMapel, Number(obj.kkm || 75), obj.status || 'Aktif'];
  var data = sh.getDataRange().getValues();
  var updated = false;
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === id) {
      sh.getRange(i + 1, 1, 1, 5).setValues([row]);
      updated = true;
      break;
    }
  }
  if (!updated) sh.appendRow(row);
  clearReferenceCache_();
  logActivity_(user.nama, 'SIMPAN_MAPEL', obj.namaMapel, 'Web App');
  return { success: true, idMapel: id };
}

function deleteSubject(token, idMapel) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var sh = getSpreadsheet_().getSheetByName(SHEETS.MAPEL);
  var data = sh.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === idMapel) {
      sh.deleteRow(i + 1);
      clearReferenceCache_();
      logActivity_(user.nama, 'HAPUS_MAPEL', data[i][2], 'Web App');
      return { success: true };
    }
  }
  return { success: false, message: 'Mapel tidak ditemukan.' };
}

function deleteSchedule(token, idJadwal) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var sh = getSpreadsheet_().getSheetByName(SHEETS.JADWAL);
  var data = sh.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === idJadwal) {
      sh.deleteRow(i + 1);
      clearReferenceCache_();
      logActivity_(user.nama, 'HAPUS_JADWAL', idJadwal, 'Web App');
      return { success: true };
    }
  }
  return { success: false, message: 'Jadwal tidak ditemukan.' };
}

function regenerateBulkQr(token) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var sh = getSpreadsheet_().getSheetByName(SHEETS.SISWA);
  var data = sh.getDataRange().getValues();
  var count = 0;
  for (var i = 1; i < data.length; i++) {
    data[i][12] = generateQrToken_(data[i][0]);
    count++;
  }
  if (count > 0) sh.getRange(2, 1, data.length - 1, 14).setValues(data.slice(1));
  clearReferenceCache_();
  logActivity_(user.nama, 'GENERATE_QR_MASSAL', count + ' token QR siswa diperbarui', 'Web App');
  return { success: true, count: count };
}

function importStudentsBatch(token, rows) {
  var user = requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var sh = getSpreadsheet_().getSheetByName(SHEETS.SISWA);
  var out = [];
  (rows || []).forEach(function(r, idx) {
    var nis = String(r.NIS || r.nis || '').trim();
    var nama = String(r['Nama Siswa'] || r.namaSiswa || r.Nama || '').trim();
    var kelas = String(r.Kelas || r.kelas || 'VII A').trim();
    if (!nis || !nama) return;
    var id = 'SIS-' + new Date().getTime() + '-' + idx;
    out.push([
      id, nis, String(r.NISN || r.nisn || ''), nama,
      String(r['Jenis Kelamin'] || r.jenisKelamin || 'L'), '', '', kelas, '', '',
      String(r['Nomor HP Orang Tua'] || r.hpOrangTua || ''), '', generateQrToken_(id), 'Aktif'
    ]);
  });
  if (out.length > 0) sh.getRange(sh.getLastRow() + 1, 1, out.length, 14).setValues(out);
  clearReferenceCache_();
  logActivity_(user.nama, 'IMPORT_SISWA', 'Mengimpor ' + out.length + ' siswa', 'Web App');
  return { success: true, imported: out.length };
}

function getUsers(token) {
  requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  return {
    success: true,
    users: getSheetRows_(SHEETS.PENGGUNA).map(function(r) {
      return { idPengguna: r[0], username: r[1], namaPengguna: r[3], role: r[4], idGuru: r[5], status: r[6] };
    })
  };
}

function saveUser(token, obj) {
  var user = requireRole_(token, ['Super Admin']);
  var sh = getSpreadsheet_().getSheetByName(SHEETS.PENGGUNA);
  var id = obj.idPengguna || ('USR-' + new Date().getTime());
  var data = sh.getDataRange().getValues();
  var updated = false;
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === id) {
      var passHash = obj.password ? hashPassword_(obj.password) : data[i][2];
      sh.getRange(i + 1, 1, 1, 7).setValues([[id, obj.username, passHash, obj.namaPengguna, obj.role, obj.idGuru || '', obj.status || 'Aktif']]);
      updated = true;
      break;
    }
  }
  if (!updated) {
    sh.appendRow([id, obj.username, hashPassword_(obj.password || '123456'), obj.namaPengguna, obj.role, obj.idGuru || '', obj.status || 'Aktif']);
  }
  logActivity_(user.nama, 'SIMPAN_PENGGUNA', obj.username + ' (' + obj.role + ')', 'Web App');
  return { success: true };
}

function deleteUser(token, idPengguna) {
  var user = requireRole_(token, ['Super Admin']);
  if (user.idPengguna === idPengguna) return { success: false, message: 'Tidak dapat menghapus akun yang sedang login.' };
  var sh = getSpreadsheet_().getSheetByName(SHEETS.PENGGUNA);
  var data = sh.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === idPengguna) {
      sh.deleteRow(i + 1);
      logActivity_(user.nama, 'HAPUS_PENGGUNA', data[i][1], 'Web App');
      return { success: true };
    }
  }
  return { success: false, message: 'Pengguna tidak ditemukan.' };
}

function getLogs(token) {
  requireRole_(token, ['Super Admin', 'Admin Sekolah']);
  var rows = getSheetRows_(SHEETS.LOG).slice(-80).reverse();
  return {
    success: true,
    logs: rows.map(function(r) {
      return { idLog: r[0], waktu: String(r[1]), pengguna: r[2], aktivitas: r[3], keterangan: r[4], deviceInfo: r[5] };
    })
  };
}

/**
 * ============================================================================
 * REKAPITULASI OTOMATIS BULANAN (TIME-DRIVEN TRIGGER)
 * ============================================================================
 */
function installMonthlyRecapTrigger(token) {
  requireRole_(token, ['Super Admin']);
  var triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function(t) {
    if (t.getHandlerFunction() === 'runScheduledMonthlyRecap') {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('runScheduledMonthlyRecap')
    .timeBased()
    .onMonthDay(28)
    .atHour(23)
    .create();
  return { success: true, message: 'Trigger rekapitulasi otomatis akhir bulan berhasil diaktifkan.' };
}

function runScheduledMonthlyRecap() {
  var tz = getSettingsCached_().zonaWaktu || 'Asia/Jakarta';
  var ym = Utilities.formatDate(new Date(), tz, 'yyyy-MM');
  return generateMonthlyRecap(ym);
}

function generateMonthlyRecapForClient(token, yearMonth) {
  requireRole_(token, ['Super Admin', 'Admin Sekolah', 'Guru', 'Kepala Sekolah']);
  return generateMonthlyRecap(yearMonth);
}

function generateMonthlyRecap(yearMonth) {
  var ss = getSpreadsheet_();
  var shRekap = ss.getSheetByName(SHEETS.REKAP_BULANAN);
  var absRows = getSheetRows_(SHEETS.ABSENSI);
  var students = getStudentsCached_();
  var nowStr = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss');

  var map = {};
  students.forEach(function(s) {
    map[s.idSiswa] = {
      student: s, total: 0, lengkap: 0, terlambat: 0,
      tidakLengkap: 0, izin: 0, sakit: 0, dispensasi: 0, tidakHadir: 0
    };
  });

  absRows.forEach(function(r) {
    var tgl = formatDateCell_(r[1]);
    if (tgl.indexOf(yearMonth) !== 0) return;
    var sid = r[2];
    if (!map[sid]) return;
    var bucket = map[sid];
    bucket.total++;
    var st = r[17];
    if (st === 'Hadir Lengkap') bucket.lengkap++;
    else if (st === 'Terlambat') bucket.terlambat++;
    else if (st === 'Hadir Tidak Lengkap') bucket.tidakLengkap++;
    else if (st === 'Izin') bucket.izin++;
    else if (st === 'Sakit') bucket.sakit++;
    else if (st === 'Dispensasi') bucket.dispensasi++;
    else bucket.tidakHadir++;
  });

  var out = [];
  var objects = [];
  Object.keys(map).forEach(function(sid) {
    var b = map[sid];
    var hadirCount = b.lengkap + b.terlambat + b.tidakLengkap + b.dispensasi;
    var pctNum = b.total > 0 ? Math.round((hadirCount / b.total) * 100) : 0;
    out.push([
      'RKP-' + yearMonth + '-' + sid, yearMonth, sid, b.student.nis, b.student.namaSiswa,
      b.student.kelas, b.total, b.lengkap, b.terlambat, b.tidakLengkap,
      b.izin, b.sakit, b.dispensasi, b.tidakHadir, pctNum + '%', nowStr
    ]);
    objects.push({
      idRekap: 'RKP-' + yearMonth + '-' + sid, bulan: yearMonth, nis: b.student.nis,
      namaSiswa: b.student.namaSiswa, namaKelas: b.student.kelas, totalSesi: b.total,
      hadirLengkap: b.lengkap, terlambat: b.terlambat, hadirTidakLengkap: b.tidakLengkap,
      izin: b.izin, sakit: b.sakit, dispensasi: b.dispensasi, tidakHadir: b.tidakHadir,
      persentaseKehadiran: pctNum
    });
  });

  if (out.length > 0) {
    shRekap.getRange(shRekap.getLastRow() + 1, 1, out.length, 16).setValues(out);
  }
  return { success: true, month: yearMonth, rowsWritten: out.length, rows: objects };
}
