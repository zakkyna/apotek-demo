/*
 * Persiapan apotek baru: mulai dari data kosong, pemilik menyiapkan sendiri langkah demi langkah.
 * Tiap langkah langsung tersimpan. settings.setup berisi langkah yang sedang dikerjakan dan hilang setelah selesai.
 */
import { db, put, store, uid, now } from '../db';
import { ACCOUNTS, logActivity, tx, type Actor } from './core';
import { DEFAULT_ROLES } from './perms';
import { isiLaci } from './laci';

export type Akun = { id?: string | null; nama: string; pin: string };
export const FOOTER_AWAL = 'Terima kasih, semoga lekas sembuh';
/** 1 pemilik, 2 apotek, 3 karyawan, 4 uang laci, 5 struk. */
export const JUMLAH_LANGKAH = 5;

async function cekAkun(a: Akun) {
  const nama = a.nama.trim().replace(/\s+/g, ' ');
  if (!nama) throw new Error('Isi namanya');
  if (!/^\d{4}$/.test(a.pin)) throw new Error('PIN harus 4 angka');
  for (const u of await db.users.toArray()) {
    if (u.id === a.id || u.isSuper) continue;
    if (u.pin === a.pin) throw new Error(`PIN ini sudah dipakai ${u.nama}`);
    if (u.nama.toLowerCase() === nama.toLowerCase()) throw new Error(`${u.nama} sudah ada`);
  }
  return { nama, pin: a.pin, username: nama.toLowerCase().replace(/\s+/g, '') };
}
const akunBaru = { extraPerms: [], revokedPerms: [], aktif: true };

async function ubahSetup(patch: Record<string, any>, lain: Record<string, any> = {}) {
  const s: any = await db.settings.get('main');
  if (!s?.setup) throw new Error('Persiapan sudah selesai.');
  return put('settings', { ...s, ...lain, setup: { ...s.setup, ...patch } });
}
export const keLangkah = (langkah: number) => ubahSetup({ langkah });

/** Langkah 1. Membuat akun pemilik beserta data dasar aplikasi; dipanggil lagi bila pemilik kembali dan mengubahnya. */
export async function simpanPemilik(a: Akun) {
  return tx(async () => {
    const lama = await db.users.filter((u) => u.isOwner && !u.isSuper).first();
    const isi = await cekAkun({ ...a, id: lama?.id });
    if (lama) { const u = await put('users', { ...lama, ...isi }); await keLangkah(2); return u; }
    for (const x of ACCOUNTS) await put('accounts', { id: x.kode, ...x });
    for (const r of DEFAULT_ROLES) await put('roles', r);
    await put('settings', { id: 'main', namaApotek: '', alamat: '', telepon: '', footerStruk: FOOTER_AWAL, lebarKertas: 58, jamKerja: [], mulaiAt: now(), setup: { langkah: 2, laci: null } });
    const u = await put('users', { id: uid(), ...akunBaru, ...isi, roles: [], isOwner: true });
    await logActivity({ id: u.id, nama: u.nama }, 'Tambah akun', `${u.nama} · pemilik`);
    return u;
  });
}

export async function simpanApotek(a: { namaApotek: string; alamat: string; telepon: string }) {
  if (!a.namaApotek.trim()) throw new Error('Isi nama apotek');
  return ubahSetup({ langkah: 3 }, { namaApotek: a.namaApotek.trim(), alamat: a.alamat.trim(), telepon: a.telepon.trim() });
}

export async function simpanKaryawan(a: Akun & { peran: string }, actor: Actor) {
  return tx(async () => {
    const isi = await cekAkun(a);
    if (!DEFAULT_ROLES.some((r) => r.kode === a.peran)) throw new Error('Pilih tugasnya');
    const lama = a.id ? await db.users.get(a.id) : null;
    const u = await put('users', { ...(lama || { id: uid(), ...akunBaru, isOwner: false }), ...isi, roles: [a.peran] });
    if (!lama) await logActivity(actor, 'Tambah akun', u.nama, { akunId: u.id });
    return u;
  });
}
/** Hanya selama persiapan, sebelum akunnya dipakai. */
export async function hapusKaryawan(id: string, actor: Actor) {
  return tx(async () => {
    const u = await db.users.get(id);
    if (!u || u.isOwner || !((await db.settings.get('main')) as any)?.setup) return;
    await db.users.delete(id);
    await logActivity(actor, 'Hapus akun', u.nama);
  });
}

/** Uang laci baru dicatat saat selesai, supaya salah ketik masih bisa diperbaiki. null = diisi nanti. */
export const simpanLaci = (jumlah: number | null) => ubahSetup({ langkah: 5, laci: jumlah });

export async function selesaiSetup(struk: { lebarKertas: number; footerStruk: string }, actor: Actor) {
  return tx(async () => {
    const s: any = await db.settings.get('main');
    if (!s?.setup) return;
    if (s.setup.laci !== null) await isiLaci(s.setup.laci, actor);
    const { setup, ...isi } = s;
    await put('settings', { ...isi, ...struk });
    await logActivity(actor, 'Persiapan apotek selesai', s.namaApotek);
  });
}

/** Kosongkan semuanya di perangkat ini; aplikasi kembali ke persiapan awal. */
export async function mulaiDariAwal() {
  await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear(); });
  for (const k of store.keys()) if (/^(sessionUser|strukTerpakai|belanja:.*|apotek\.setupHidden)$/.test(k)) store.del(k);
}
/** Demo versi lama berisi data contoh. Dibuang sekali; data yang dibuat lewat persiapan (punya mulaiAt) tidak pernah disentuh. */
export async function buangDataContoh() {
  const s: any = await db.settings.get('main');
  if (!s || s.mulaiAt) return false;
  await mulaiDariAwal();
  return true;
}
