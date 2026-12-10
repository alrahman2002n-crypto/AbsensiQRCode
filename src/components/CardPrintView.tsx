import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CreditCard, Download, Printer } from 'lucide-react';
import { apiFetch } from '../api';
import type { Kelas, Pengaturan, Siswa } from '../types';

export const CardPrintView: React.FC = () => {
  const [students, setStudents] = useState<Siswa[]>([]);
  const [classes, setClasses] = useState<Kelas[]>([]);
  const [settings, setSettings] = useState<Pengaturan | null>(null);
  const [selectedKelas, setSelectedKelas] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});

  useEffect(() => {
    async function load() {
      const [masterRes, stuRes] = await Promise.all([
        apiFetch<{ success: boolean; settings: Pengaturan; kelas: Kelas[] }>('/api/master'),
        apiFetch<{ success: boolean; rows: Siswa[] }>('/api/students?pageSize=500'),
      ]);
      if (masterRes.success) {
        setSettings(masterRes.settings);
        setClasses(masterRes.kelas);
      }
      if (stuRes.success) {
        setStudents(stuRes.rows);
        const generated: Record<string, string> = {};
        for (const s of stuRes.rows) {
          generated[s.idSiswa] = await QRCode.toDataURL(s.tokenQr, { width: 140, margin: 1 });
        }
        setQrMap(generated);
      }
    }
    load();
  }, []);

  const filteredStudents = students.filter((s) => {
    if (selectedKelas && s.kelas !== selectedKelas) return false;
    if (selectedIds.length > 0 && !selectedIds.includes(s.idSiswa)) return false;
    return true;
  });

  const toggleStudentSelection = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-6">
      {/* Control bar (hidden on print) */}
      <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#0F294A] dark:text-emerald-400" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Cetak Kartu Absensi Siswa (Ukuran CR80 · 85,6 × 54 mm)
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Layout A4 otomatis dengan garis potong kartu. Gunakan "Save as PDF" pada dialog cetak untuk mengunduh PDF resolusi tinggi.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => window.print()}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Download PDF
            </button>
            <button
              onClick={() => window.print()}
              className="px-4 py-2 bg-[#0F294A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" /> Cetak Kartu
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-500">Filter Kelas:</label>
            <select
              value={selectedKelas}
              onChange={(e) => {
                setSelectedKelas(e.target.value);
                setSelectedIds([]);
              }}
              className="px-3 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="">Semua Kelas</option>
              {classes.map((k) => (
                <option key={k.idKelas} value={k.namaKelas}>
                  {k.namaKelas}
                </option>
              ))}
            </select>
          </div>
          {selectedIds.length > 0 && (
            <button
              onClick={() => setSelectedIds([])}
              className="text-xs text-rose-600 hover:underline"
            >
              Reset pilihan ({selectedIds.length} siswa)
            </button>
          )}
        </div>

        {/* Specific student selector chips */}
        <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pt-1">
          {students
            .filter((s) => !selectedKelas || s.kelas === selectedKelas)
            .map((s) => {
              const active = selectedIds.includes(s.idSiswa);
              return (
                <button
                  key={s.idSiswa}
                  onClick={() => toggleStudentSelection(s.idSiswa)}
                  className={`px-2.5 py-1 text-[11px] rounded-md border transition-colors ${
                    active
                      ? 'bg-[#0F294A] text-white border-[#0F294A]'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {s.namaSiswa} ({s.kelas})
                </button>
              );
            })}
        </div>
      </div>

      {/* Printable CR80 A4 Grid */}
      <div className="print-cr80-sheet grid grid-cols-1 md:grid-cols-2 gap-6 justify-items-center">
        {filteredStudents.map((s) => (
          <div
            key={s.idSiswa}
            className="print-cr80-card w-[342px] h-[216px] bg-white text-slate-900 border border-dashed border-slate-400 rounded-xl overflow-hidden flex flex-col justify-between shadow-sm"
          >
            {/* Card header */}
            <div className="bg-[#0F294A] text-white px-3.5 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={settings?.logoSekolah || '/src/assets/images/school_crest_logo_1796808595024.jpg'}
                  alt="Logo"
                  className="w-7 h-7 rounded bg-white p-0.5 object-contain shrink-0"
                  referrerPolicy="no-referrer"
                />
                <div className="min-w-0">
                  <div className="text-[8px] font-semibold tracking-wider text-emerald-300 uppercase">
                    KARTU ABSENSI SISWA
                  </div>
                  <div className="text-[11px] font-bold truncate">
                    {settings?.namaSekolah || 'SMP Negeri 1 Nusantara'}
                  </div>
                </div>
              </div>
              <div className="text-[9px] font-mono bg-white/10 px-1.5 py-0.5 rounded shrink-0">
                {settings?.tahunPelajaran || '2026/2027'}
              </div>
            </div>

            {/* Card body */}
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 flex-1">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-14 h-16 rounded-md border border-slate-300 bg-slate-100 overflow-hidden shrink-0">
                  <img
                    src={s.fotoSiswa}
                    alt={s.namaSiswa}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-bold text-slate-900 truncate">{s.namaSiswa}</div>
                  <div className="text-[10px] font-mono text-slate-600">NIS: {s.nis}</div>
                  <div className="text-[10px] font-mono text-slate-600">NISN: {s.nisn || '-'}</div>
                  <div className="text-[10px] font-semibold text-emerald-700 pt-0.5">Kelas {s.kelas}</div>
                </div>
              </div>

              <div className="p-1 bg-white border border-slate-200 rounded shrink-0">
                {qrMap[s.idSiswa] && (
                  <img src={qrMap[s.idSiswa]} alt={`QR ${s.namaSiswa}`} className="w-[74px] h-[74px]" />
                )}
              </div>
            </div>

            {/* Footer stripe */}
            <div className="bg-emerald-600 h-2 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
};
