/*
 * Langkah awal perangkat di mode terpasang: cek server, lisensi, sambung perangkat, isi data.
 * Hasilnya salah satu "layar" yang harus ditampilkan sebelum aplikasi bisa dipakai.
 */
import { db, store, TABLE_NAMES } from '../db';
import { api, ApiError, type Health, type LicenseStatus } from '../platform/api';
import { session, desktop } from '../platform/host';
import { seedIfEmpty } from '../seed';
import { pullOnce, pushOnce } from './engine';
import { clientLog } from '../platform/clientLog';

export type Gate =
  | { kind: 'ready'; health: Health | null }
  | { kind: 'unreachable'; message: string }
  | { kind: 'license'; status: LicenseStatus }
  | { kind: 'pair'; health: Health; error?: string }
  | { kind: 'mismatch'; health: Health };

export async function localHasData() { return !!(await db.settings.get('main')); }

export async function evaluate(): Promise<Gate> {
  const hasLocal = await localHasData();
  let health: Health;
  try { health = await api<Health>('/api/health', { auth: false, timeoutMs: 5000 }); }
  catch (e: any) {
    // Sudah pernah tersambung dan punya data: tetap bisa jualan offline.
    if (session.token && hasLocal) return { kind: 'ready', health: null };
    return { kind: 'unreachable', message: e.message };
  }
  if (!health.licensed) return { kind: 'license', status: await api<LicenseStatus>('/api/license', { auth: false }) };
  if (session.storeId && session.storeId !== health.storeId) return { kind: 'mismatch', health };
  if (!session.token) {
    if (desktop && health.mode === 'desktop') { const r = await pair('', 'PC desktop'); if (r) return { kind: 'pair', health, error: r }; }
    else return { kind: 'pair', health };
  }
  await firstData(health);
  return { kind: 'ready', health };
}

/** Sambungkan perangkat dengan kode sambung. Mengembalikan pesan error, atau null bila berhasil. */
export async function pair(key: string, name: string): Promise<string | null> {
  try {
    const r = await api<{ token: string; deviceCode: string; storeId: string }>('/api/pair', { body: { key, name }, auth: false });
    session.token = r.token; session.storeId = r.storeId;
    store.set('deviceCode', r.deviceCode); // kode dari server: unik di toko ini
    clientLog('info', 'perangkat tersambung', { deviceCode: r.deviceCode, name });
    return null;
  } catch (e: any) { return e instanceof ApiError ? e.message : String(e); }
}

/** Isi data pertama kali: tarik dari induk, atau (induk kosong) isi data contoh lalu kirim. */
async function firstData(health: Health) {
  if (await localHasData()) return;
  if (!health.empty) { await pullOnce(); if (await localHasData()) return; }
  // TBD: alur "mulai kosong" dengan membuat akun owner. Untuk prototype, induk kosong diisi data contoh.
  await seedIfEmpty();
  await pushOnce();
  await pullOnce();
}

/** Hapus data perangkat ini (dipakai saat pindah ke toko lain). Induk tidak tersentuh. */
export async function resetLocal() {
  await db.transaction('rw', TABLE_NAMES.map((t) => (db as any)[t]), async () => { for (const t of TABLE_NAMES) await (db as any)[t].clear(); });
  session.token = null; session.storeId = null; session.seq = 0;
}
