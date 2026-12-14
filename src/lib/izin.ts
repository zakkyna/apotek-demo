/*
 * Minta izin tanpa harus berdiri di samping yang punya wewenang: karyawan mengirim permintaan,
 * pemilik atau karyawan yang diberi wewenang menyetujui dari layarnya sendiri.
 * Satu persetujuan hanya untuk satu tindakan yang sama persis (kunci) dan hanya sekali pakai.
 */
import { db, put, now } from '../db';
import { logActivity, todayYmd, tx, type Actor } from './core';
import { canApprove, permName } from './perms';
import { gerakLaci } from './laci';

export const BERLAKU = 12 * 3600000;
export const masihBerlaku = (r: any) => now() - r.createdAt < BERLAKU;

export async function approversOf(perm: string, selain?: string) {
  const roles = await db.roles.toArray();
  return (await db.users.toArray()).filter((u) => !u.isSuper && u.id !== selain && canApprove(u, perm, roles, todayYmd()));
}

export async function askApproval(perm: string, alasan: string, kunci: string, dari: Actor, data?: any) {
  const ada = (await db.requests.where('dariId').equals(dari.id).toArray()).find((r) => r.status === 'menunggu' && r.perm === perm && r.kunci === kunci && masihBerlaku(r));
  if (ada) return ada;
  const r = await put('requests', { perm, alasan, kunci, dariId: dari.id, dariNama: dari.nama, status: 'menunggu', ...(data ? { data } : {}) });
  await logActivity(dari, 'Minta izin', `${permName(perm)} · ${alasan}`);
  return r;
}

/** Permintaan uang laci membawa datanya, jadi begitu disetujui langsung tercatat tanpa mengulang langkah. */
export async function decideRequest(id: string, setuju: boolean, oleh: Actor, biaya = false) {
  return tx(async () => {
  const r = await db.requests.get(id);
  if (!r || r.status !== 'menunggu' || !masihBerlaku(r)) throw new Error('Permintaan ini sudah tidak berlaku.');
  if (r.dariId === oleh.id) throw new Error('Permintaan sendiri tidak bisa disetujui sendiri.');
  if (!canApprove(await db.users.get(oleh.id), r.perm, await db.roles.toArray(), todayYmd())) throw new Error('Akun ini tidak punya wewenang menyetujui.');
  if (setuju && r.data?.laci) await gerakLaci({ ...r.data.laci, biaya }, { id: r.dariId, nama: r.dariNama }, oleh);
  const x = await put('requests', { ...r, ...(setuju && r.data?.laci ? { dipakaiAt: now() } : {}), status: setuju ? 'disetujui' : 'ditolak', olehId: oleh.id, olehNama: oleh.nama, diputusAt: now() });
  await logActivity(oleh, setuju ? 'Persetujuan' : 'Tolak permintaan izin', `${r.dariNama} · ${permName(r.perm)} · ${r.alasan}`);
  return x;
  });
}

/** Ambil persetujuan yang belum dipakai untuk tindakan ini. Hasilnya akun penyetuju, atau null. */
export async function ambilPersetujuan(perm: string, kunci: string, dariId: string) {
  return db.transaction('rw', db.requests, db.users, async () => {
    const r = (await db.requests.where('dariId').equals(dariId).toArray()).find((x) => x.status === 'disetujui' && x.perm === perm && x.kunci === kunci && !x.dipakaiAt && masihBerlaku(x));
    if (!r) return null;
    await put('requests', { ...r, dipakaiAt: now() });
    return (await db.users.get(r.olehId)) || null;
  });
}
export async function cancelRequest(id: string) {
  const r = await db.requests.get(id);
  if (r?.status === 'menunggu') await put('requests', { ...r, status: 'batal' });
}
