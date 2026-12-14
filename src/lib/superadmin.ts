/*
 * Superadmin: akun penyedia aplikasi, di atas pemilik. Bisa semua yang pemilik bisa, ditambah Perawatan
 * (catatan error, pemeriksaan data, cadangan) dan mengubah akun pemilik. Masuknya dengan kunci panjang, bukan PIN,
 * dan selalu tercatat di Aktivitas karyawan.
 */
import { db, put, deviceCode, now, TABLE_NAMES } from '../db';
import { clientLog, takeLogs } from '../platform/clientLog';
import { logActivity, type Actor } from './core';
import { KUNCI } from './superadmin-key';
import { checkIntegrity } from '../../server/integrity.mjs';

export const SUPER_ID = 'superadmin';
const bytes = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));

export async function cekKunci(kunci: string, k = KUNCI) {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('Buka lewat alamat https untuk masuk sebagai superadmin.');
  const bahan = await s.importKey('raw', new TextEncoder().encode(kunci.toLowerCase().replace(/[^a-z0-9]/g, '')), 'PBKDF2', false, ['deriveBits']);
  const h = new Uint8Array(await s.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(k.garam), iterations: k.putaran }, bahan, 256));
  return bytes(k.hash).every((x, i) => x === h[i]);
}

const barisSuper = () => ({ id: SUPER_ID, nama: 'Superadmin', username: SUPER_ID, pin: null, roles: [], extraPerms: [], revokedPerms: [], isOwner: true, isSuper: true, aktif: true });

/** Akunnya baru dibuat di perangkat ini saat pertama kali dipakai. */
export async function masukSuper(kunci: string, k = KUNCI): Promise<string> {
  if (!(await cekKunci(kunci, k))) throw new Error('Kunci salah');
  if (!(await db.users.get(SUPER_ID))) await put('users', barisSuper());
  await logActivity({ id: SUPER_ID, nama: 'Superadmin' }, 'Masuk', `Perangkat ${deviceCode()}`);
  return SUPER_ID;
}

const semuaBaris = async () => { const t: Record<string, any[]> = {}; for (const n of TABLE_NAMES) t[n] = await (db as any)[n].toArray(); return t; };

export async function periksaData(): Promise<{ count: number; problems: any[] }> {
  const t = await semuaBaris();
  return checkIntegrity({ all: (n: string) => t[n] || [] });
}

// ---------- Cadangan ----------
export async function buatCadangan(actor: Actor) {
  const isi = { app: 'apotek', dibuatAt: now(), perangkat: deviceCode(), browser: globalThis.navigator?.userAgent || '', error: takeLogs(200), tabel: await semuaBaris() };
  await logActivity(actor, 'Unduh cadangan', `Perangkat ${deviceCode()}`);
  return JSON.stringify(isi);
}

export function bacaCadangan(teks: string) {
  let d: any;
  try { d = JSON.parse(teks); } catch { throw new Error('File ini bukan cadangan aplikasi.'); }
  if (d?.app !== 'apotek' || !d.tabel || !Array.isArray(d.tabel.users) || !Array.isArray(d.tabel.settings)) throw new Error('File ini bukan cadangan aplikasi.');
  const asing = Object.keys(d.tabel).filter((n) => !TABLE_NAMES.includes(n));
  if (asing.length) throw new Error(`Cadangan dari versi lain (${asing.join(', ')}).`);
  for (const n of Object.keys(d.tabel)) if (!Array.isArray(d.tabel[n]) || d.tabel[n].some((r: any) => !r || typeof r.id !== 'string')) throw new Error(`Isi cadangan rusak (${n}).`);
  return d as { dibuatAt: number; perangkat: string; browser: string; error: any[]; tabel: Record<string, any[]> };
}

/** Ganti seluruh data perangkat ini dengan isi cadangan. Semua atau tidak sama sekali. */
export async function pulihkanCadangan(d: ReturnType<typeof bacaCadangan>, actor: Actor) {
  await db.transaction('rw', db.tables, async () => {
    for (const n of TABLE_NAMES) { await (db as any)[n].clear(); await (db as any)[n].bulkPut(d.tabel[n] || []); }
    await put('users', barisSuper());
    await logActivity(actor, 'Pulihkan cadangan', `Dari perangkat ${d.perangkat}`);
  });
  clientLog('info', 'cadangan dipulihkan', { dari: d.perangkat, dibuatAt: d.dibuatAt });
}
