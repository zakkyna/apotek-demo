/*
 * Mesin sinkron: perangkat <-> induk. Dipakai sama persis oleh desktop, mini server dan cloud.
 *  1. push: kirim baris berstatus 'local' (dibuat/diubah di perangkat ini), per paket maks 500.
 *     Setelah diterima, tandai 'synced' HANYA bila baris belum berubah lagi selama dikirim.
 *  2. pull: ambil baris yang berubah di induk sejak nomor urut terakhir, simpan sebagai 'synced'.
 *     Baris lokal yang lebih baru dan belum terkirim tidak ditimpa (akan dikirim di putaran berikut).
 *  Angka turunan (sisa stok batch, terbayar faktur) dihitung ulang di induk, jadi versi induk menang.
 */
import { db, TABLE_NAMES } from '../db';
import { api, ApiError } from '../platform/api';
import { session } from '../platform/host';
import { clientLog, takeLogs, dropLogs } from '../platform/clientLog';

const DERIVED = new Set(['stockBatches', 'purchases']);
const BATCH = 500;

export type SyncState = { running: boolean; lastOk: number | null; lastError: string | null; errorCode: string | null; pending: number; online: boolean };
let state: SyncState = { running: false, lastOk: null, lastError: null, errorCode: null, pending: 0, online: false };
const listeners = new Set<() => void>();
export const syncState = () => state;
export const onSync = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
function set(p: Partial<SyncState>) { state = { ...state, ...p }; listeners.forEach((f) => f()); }

const T = (t: string) => (db as any)[t];
/** Toko di induk, ikut dikirim supaya induk demo bersama bisa menolak data dari sebelum reset. Server Node mengabaikannya. */
const toko = () => (session.storeId ? 'store=' + encodeURIComponent(session.storeId) : '');
let storeGone: (() => void) | null = null;
/** Dipanggil saat induk menjawab bahwa datanya sudah dikosongkan (kode 'store'). */
export function onStoreGone(f: () => void) { storeGone = f; }

export async function pendingCount() {
  let n = 0;
  for (const t of TABLE_NAMES) n += await T(t).where('syncStatus').equals('local').count();
  return n;
}

export async function pushOnce(): Promise<number> {
  let sent = 0;
  for (;;) {
    const changes: { t: string; r: any }[] = [];
    for (const t of TABLE_NAMES) {
      if (changes.length >= BATCH) break;
      const rows = await T(t).where('syncStatus').equals('local').limit(BATCH - changes.length).toArray();
      for (const r of rows) changes.push({ t, r });
    }
    if (!changes.length) return sent;
    const jawab = await api<{ rejected?: { t: string; id: string; r: any }[] }>('/api/sync/push?' + toko(), { body: { changes }, timeoutMs: 60000 });
    await db.transaction('rw', TABLE_NAMES.map(T), async () => {
      // Baris yang ditolak induk (pengubahnya tak berizin): pakai versi induk, atau buang bila induk belum punya. Tidak dikirim ulang.
      for (const x of jawab?.rejected || []) {
        if (!TABLE_NAMES.includes(x.t)) continue;
        const sent = changes.find((c) => c.t === x.t && c.r.id === x.id);
        const cur = await T(x.t).get(x.id);
        if (!cur || !sent || cur.updatedAt !== sent.r.updatedAt || cur.syncStatus !== 'local') continue;
        if (x.r) await T(x.t).put({ ...x.r, syncStatus: 'synced' }); else await T(x.t).delete(x.id);
        clientLog('warn', `perubahan ${x.t} ditolak induk, dikembalikan ke versi induk`, { id: x.id });
      }
      for (const { t, r } of changes) {
        const cur = await T(t).get(r.id);
        if (cur && cur.updatedAt === r.updatedAt && cur.syncStatus === 'local') await T(t).update(r.id, { syncStatus: 'synced' });
      }
    });
    sent += changes.length;
    if (changes.length < BATCH) return sent;
  }
}

export async function pullOnce(): Promise<number> {
  let got = 0;
  for (;;) {
    const r = await api<{ rows: { t: string; r: any }[]; next: number; more: boolean }>(`/api/sync/pull?since=${session.seq}&limit=1000&${toko()}`, { timeoutMs: 60000 });
    if (r.rows.length) {
      await db.transaction('rw', TABLE_NAMES.map(T), async () => {
        for (const { t, r: row } of r.rows) {
          if (!TABLE_NAMES.includes(t)) continue;
          const cur = await T(t).get(row.id);
          if (cur && cur.syncStatus === 'local' && cur.updatedAt > row.updatedAt && !DERIVED.has(t)) continue;
          if (cur && cur.syncStatus === 'local' && DERIVED.has(t)) continue; // tunggu push dulu, induk menghitung ulang
          await T(t).put({ ...row, syncStatus: 'synced' });
        }
      });
      got += r.rows.length;
    }
    session.seq = r.next;
    if (!r.more) return got;
  }
}

async function flushLogs() {
  const q = takeLogs(100);
  if (!q.length) return;
  await api('/api/log', { body: { entries: q } });
  dropLogs(q.length);
}

let inFlight: Promise<void> | null = null;
/** Satu putaran: push, pull, kirim log. Aman dipanggil bersamaan (digabung). */
export function syncNow(): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    set({ running: true });
    try {
      await pushOnce();
      await pullOnce();
      await flushLogs().catch(() => {});
      set({ lastOk: Date.now(), lastError: null, errorCode: null, online: true });
    } catch (e: any) {
      const code = e instanceof ApiError ? e.code || (e.status === 0 ? 'offline' : String(e.status)) : 'client';
      if (code === 'store' && storeGone) return storeGone();
      if (code !== 'offline') clientLog('error', 'sinkron gagal: ' + e.message, { code, detail: e?.detail });
      set({ lastError: e.message, errorCode: code, online: code !== 'offline' });
    } finally {
      set({ running: false, pending: await pendingCount().catch(() => state.pending) });
      inFlight = null;
    }
  })();
  return inFlight;
}

let timer: any = null;
export function startSync(everyMs = 5000) {
  if (timer) return;
  const tick = () => { if (typeof navigator === 'undefined' || navigator.onLine !== false || location.hostname === '127.0.0.1') syncNow(); };
  timer = setInterval(tick, everyMs);
  globalThis.addEventListener?.('online', tick);
  globalThis.addEventListener?.('focus', tick);
  tick();
}
export function stopSync() { clearInterval(timer); timer = null; }
