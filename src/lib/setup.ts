/*
 * Persiapan apotek baru: superadmin menyiapkan dari data kosong, langkah demi langkah, dan hanya membuat username.
 * PIN dibuat sendiri oleh tiap orang saat pertama masuk. Tiap langkah langsung tersimpan;
 * settings.setup berisi langkah yang sedang dikerjakan dan hilang setelah selesai.
 */
import { db, put, store, uid, now, deviceCode } from '../db';
import { ACCOUNTS, logActivity, tx, type Actor } from './core';
import { DEFAULT_ROLES } from './perms';
import { cekPinBaru, cekUsername, namaDari } from './masuk';
import { KAT_ALKES } from './kategori';
import { cocokTotp, rahasiaBaru } from './totp';

export const FOOTER_AWAL = 'Terima kasih, semoga lekas sembuh';
/** 1 apotek, 2 superadmin, 3 authenticator, 4 pemilik, 5 karyawan, 6 struk, 7 bagikan username. */
export const JUMLAH_LANGKAH = 7;
const akunBaru = { pin: null, extraPerms: [], revokedPerms: [], aktif: true };

async function ubahSetup(langkah: number, lain: Record<string, any> = {}) {
  const s: any = await db.settings.get('main');
  if (!s?.setup) throw new Error('Persiapan sudah selesai.');
  return put('settings', { ...s, ...lain, setup: { langkah } });
}
export const keLangkah = (langkah: number) => ubahSetup(langkah);

/** Langkah 1. Nama apotek beserta data dasar aplikasi. Didahulukan karena nama ini yang muncul di aplikasi authenticator. */
export async function simpanApotek(a: { namaApotek: string; alamat: string; telepon: string }) {
  const isi = { namaApotek: a.namaApotek.trim(), alamat: a.alamat.trim(), telepon: a.telepon.trim() };
  if (!isi.namaApotek) throw new Error('Isi nama apotek');
  return tx(async () => {
    if (!(await db.settings.get('main'))) {
      for (const x of ACCOUNTS) await put('accounts', { id: x.kode, ...x });
      for (const r of DEFAULT_ROLES) await put('roles', r);
      await put('settings', { id: 'main', footerStruk: FOOTER_AWAL, lebarKertas: 58, jamKerja: [], mulaiAt: now(), versi: 2, setup: { langkah: 1 } });
    }
    return ubahSetup(2, isi);
  });
}

/** Langkah 2. Dipanggil lagi bila kembali dan mengubahnya. Yang membuatnya langsung masuk. */
export async function simpanSuper(a: { username: string; pin: string; ulang: string }) {
  return tx(async () => {
    const lama = await db.users.filter((u) => !!u.isSuper).first();
    const username = await cekUsername(a.username, lama?.id);
    cekPinBaru(a.pin);
    if (a.pin !== a.ulang) throw new Error('PIN yang diulang tidak sama');
    const u = await put('users', { ...akunBaru, id: uid(), ...(lama || {}), nama: 'Superadmin', username, pin: a.pin, roles: [], isOwner: true, isSuper: true, totp: lama?.totp || rahasiaBaru(), totpAktif: false });
    await ubahSetup(3);
    if (!lama) await logActivity({ id: u.id, nama: u.nama }, 'Tambah akun', `${u.nama} · superadmin`);
    if (store.get('sessionUser') !== u.id) await logActivity({ id: u.id, nama: u.nama }, 'Masuk', `Perangkat ${deviceCode()}`);
    return u;
  });
}

/** Langkah 3. Baru aktif setelah satu kode cocok, supaya tidak terkunci di luar. */
export async function pasangAuthenticator(kode: string) {
  const u = await db.users.filter((x) => !!x.isSuper).first();
  if (!u || !(await cocokTotp(u.totp, kode))) throw new Error('Kode salah, coba kode yang baru');
  await put('users', { ...u, totpAktif: true });
  return ubahSetup(4);
}

async function simpanAkun(lama: any, usernameBaru: string, isi: any, actor: Actor) {
  const username = await cekUsername(usernameBaru, lama?.id);
  const nama = lama && lama.nama !== namaDari(lama.username) ? lama.nama : namaDari(username);
  const u = await put('users', { ...akunBaru, id: uid(), ...(lama || {}), ...isi, username, nama });
  if (!lama) await logActivity(actor, 'Tambah akun', `${u.nama}${u.isOwner ? ' · pemilik' : ''}`, { akunId: u.id });
  return u;
}
export async function simpanPemilik(username: string, actor: Actor) {
  return tx(async () => {
    const u = await simpanAkun(await db.users.filter((x) => x.isOwner && !x.isSuper).first(), username, { isOwner: true, roles: [] }, actor);
    await ubahSetup(5);
    return u;
  });
}
export async function simpanKaryawan(a: { id?: string | null; username: string; peran: string }, actor: Actor) {
  return tx(async () => {
    if (!DEFAULT_ROLES.some((r) => r.kode === a.peran)) throw new Error('Pilih tugasnya');
    return simpanAkun(a.id ? await db.users.get(a.id) : null, a.username, { isOwner: false, roles: [a.peran] }, actor);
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
export const simpanStruk = (struk: { lebarKertas: number; footerStruk: string }) => ubahSetup(7, struk);

/** Selesai berarti superadmin juga keluar dari perangkat ini. */
export async function selesaiSetup(actor: Actor) {
  return tx(async () => {
    const s: any = await db.settings.get('main');
    if (!s?.setup) return;
    const { setup, ...isi } = s;
    await put('settings', isi);
    if (!(await db.categories.get(KAT_ALKES))) await put('categories', { id: KAT_ALKES, nama: 'Alat kesehatan' });
    await logActivity(actor, 'Persiapan apotek selesai', s.namaApotek);
    await logActivity(actor, 'Keluar', `Perangkat ${deviceCode()}`);
  });
}

/** Kosongkan semuanya di perangkat ini; aplikasi kembali ke persiapan awal. */
export async function mulaiDariAwal() {
  await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear(); });
  for (const k of store.keys()) if (/^(sessionUser|strukTerpakai|belanja:.*|gagal:.*|apotek\.setupHidden)$/.test(k)) store.del(k);
}
/**
 * Data dari demo versi lama. Data contoh (tanpa mulaiAt) dibuang. Data buatan sendiri tetap utuh, tetapi
 * persiapannya diulang dari langkah 1 karena dulu belum ada superadmin, authenticator, dan PIN 6 angka.
 */
export async function sesuaikanDemoLama() {
  const s: any = await db.settings.get('main');
  if (!s) return;
  // Persiapan yang berhenti sebelum nama apotek diisi (dulu langkah ketiga) diulang dari nama apotek.
  if (s.versi === 2) { if (s.setup && !s.namaApotek) await keLangkah(1); return; }
  if (!s.mulaiAt) return mulaiDariAwal();
  await tx(async () => {
    for (const u of await db.users.toArray()) await put('users', { ...u, pin: /^\d{6}$/.test(u.pin || '') ? u.pin : null });
    await put('settings', { ...s, versi: 2, setup: { langkah: 1 } });
  });
  store.del('sessionUser');
}
