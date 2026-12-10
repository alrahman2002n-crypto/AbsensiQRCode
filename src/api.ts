import Swal from 'sweetalert2';

const TOKEN_KEY = 'SIAKAD_ABSENQR_TOKEN';
const OFFLINE_QUEUE_KEY = 'SIAKAD_ABSENQR_OFFLINE_QUEUE';

export function getAuthToken(): string {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setAuthToken(token: string): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch<T = Record<string, unknown>>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const resp = await fetch(url, { ...options, headers });
  const contentType = resp.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return {
      success: false,
      message: `Server mengembalikan respons non-JSON (HTTP ${resp.status}). Pastikan backend API /api aktif.`,
    } as T;
  }
  const data = await resp.json();
  if (!resp.ok && data && typeof data.success === 'boolean') {
    return data as T;
  }
  return data as T;
}

export interface OfflineScanItem {
  jadwalId: string;
  mode: 'MASUK' | 'PULANG';
  qrToken: string;
  sessionQrToken?: string;
  tanggal: string;
  clientTime: string;
}

export function getOfflineQueue(): OfflineScanItem[] {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]') as OfflineScanItem[];
  } catch {
    return [];
  }
}

export function enqueueOfflineScan(item: OfflineScanItem): OfflineScanItem[] {
  const q = getOfflineQueue();
  q.push(item);
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q));
  return q;
}

export function clearOfflineQueue(): void {
  localStorage.removeItem(OFFLINE_QUEUE_KEY);
}

export function notifySuccess(title: string, text?: string) {
  return Swal.fire({
    icon: 'success',
    title,
    text,
    timer: 2000,
    showConfirmButton: false,
    confirmButtonColor: '#0F294A',
  });
}

export function notifyError(title: string, text?: string) {
  return Swal.fire({
    icon: 'error',
    title,
    text,
    confirmButtonColor: '#0F294A',
  });
}
