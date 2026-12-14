/*
 * Superadmin: akun pengembang aplikasi, di atas pemilik. Bisa semua yang pemilik bisa, ditambah Perawatan
 * (catatan error, pemeriksaan data, cadangan) dan mereset PIN pemilik. Kegiatannya tercatat di Aktivitas karyawan.
 */
import { db, put, deviceCode, now, TABLE_NAMES } from '../db';
import { clientLog, takeLogs } from '../platform/clientLog';
import { logActivity, type Actor } from './core';
import { checkIntegrity } from '../../server/integrity.mjs';

const semuaBaris = async () => { const t: Record<string, any[]> = {}; for (const n of TABLE_NAMES) t[n] = await (db as any)[n].toArray(); return t; };

export async function periksaData(): Promise<{ count: number; problems: any[] }> {
  const t = await semuaBaris();
  return checkIntegrity({ all: (n: string) => t[n] || [] });
}

// ---------- Cadangan ----------
/** Tanpa PIN, akun superadmin, dan rahasia authenticator: file ini bisa berpindah tangan. */
export async function buatCadangan(actor: Actor) {
  const tabel = await semuaBaris();
  tabel.users = tabel.users.filter((u) => !u.isSuper).map((u) => ({ ...u, pin: null }));
  const isi = { app: 'apotek', dibuatAt: now(), perangkat: deviceCode(), browser: globalThis.navigator?.userAgent || '', error: takeLogs(200), tabel };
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

/** Ganti seluruh data perangkat ini dengan isi cadangan. Semua atau tidak sama sekali. Superadmin, PIN, dan nama perangkat ini dipertahankan. */
export async function pulihkanCadangan(d: ReturnType<typeof bacaCadangan>, actor: Actor) {
  await db.transaction('rw', db.tables, async () => {
    const sini = await db.users.toArray(), ini = await db.devices.get(deviceCode());
    for (const n of TABLE_NAMES) { await (db as any)[n].clear(); await (db as any)[n].bulkPut(d.tabel[n] || []); }
    for (const u of await db.users.toArray()) await put('users', { ...u, pin: sini.find((x) => x.id === u.id)?.pin || null });
    for (const u of sini) if (u.isSuper) await put('users', u);
    if (ini) await put('devices', ini);
    await logActivity(actor, 'Pulihkan cadangan', `Dari perangkat ${d.perangkat}`);
  });
  clientLog('info', 'cadangan dipulihkan', { dari: d.perangkat, dibuatAt: d.dibuatAt });
}
