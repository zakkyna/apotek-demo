/*
 * Masuk: username + PIN 6 angka. Akun baru belum punya PIN; orangnya membuat sendiri saat pertama masuk.
 * Superadmin ditambah kode authenticator. Salah lima kali: tunggu semenit.
 */
import { db, put, store, now } from '../db';
import { logActivity } from './core';
import { cocokTotp } from './totp';

export const rapi = (u: string) => String(u || '').trim().toLowerCase();
/** "bu.wati" menjadi "Bu Wati", dipakai di struk dan catatan sampai namanya diganti. */
export const namaDari = (u: string) => rapi(u).split(/[._-]+/).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1)).join(' ');

export async function cekUsername(username: string, id?: string | null) {
  const u = rapi(username);
  if (!u) throw new Error('Isi username');
  if (!/^[a-z0-9][a-z0-9._-]{2,19}$/.test(u)) throw new Error('Username 3 sampai 20 huruf atau angka, tanpa spasi');
  if (await db.users.filter((x) => x.id !== id && rapi(x.username) === u).first()) throw new Error(`Username ${u} sudah dipakai`);
  return u;
}

export function cekPinBaru(pin: string) {
  if (!/^\d{6}$/.test(pin)) throw new Error('PIN harus 6 angka');
  const beda = [...pin].slice(1).map((c, i) => Number(c) - Number(pin[i]));
  if (beda.every((x) => x === beda[0] && Math.abs(x) <= 1)) throw new Error('PIN terlalu mudah ditebak');
  return pin;
}

export const cariAkun = async (username: string) => (await db.users.filter((u) => u.aktif && rapi(u.username) === rapi(username)).first()) || null;

const BATAS = 5, JEDA = 60000;
const kunciGagal = (u: string) => 'gagal:' + rapi(u);
const baca = (u: string): { n: number; sampai: number } => { try { return JSON.parse(store.get(kunciGagal(u)) || '') || { n: 0, sampai: 0 }; } catch { return { n: 0, sampai: 0 }; } };
async function coba(username: string, benar: () => Promise<boolean> | boolean, salah: string) {
  const g = baca(username);
  if (g.sampai > now()) throw new Error(`Terlalu banyak salah. Coba lagi ${Math.ceil((g.sampai - now()) / 1000)} detik lagi.`);
  if (await benar()) return;
  const n = g.n + 1;
  store.set(kunciGagal(username), JSON.stringify(n >= BATAS ? { n: 0, sampai: now() + JEDA } : { n, sampai: 0 }));
  throw new Error(salah);
}
const lupakan = (username: string) => store.del(kunciGagal(username));

/** Username yang tidak ada dijawab sama dengan PIN salah. */
export async function cobaPin(username: string, pin: string) {
  const u = await cariAkun(username);
  await coba(username, () => !!u?.pin && u.pin === pin, 'Username atau PIN salah');
  if (!u!.totpAktif) lupakan(username);
  return u!;
}
export async function cobaKode(username: string, kode: string) {
  const u = await cariAkun(username);
  await coba(username, async () => !!u?.totp && cocokTotp(u.totp, kode), 'Kode salah, coba kode yang baru');
  lupakan(username);
  return u!;
}

/** Hanya untuk akun yang belum punya PIN. */
export async function buatPin(id: string, pin: string) {
  cekPinBaru(pin);
  const u = await db.users.get(id);
  if (!u || u.pin) throw new Error('PIN sudah dibuat.');
  const r = await put('users', { ...u, pin });
  await logActivity({ id: r.id, nama: r.nama }, 'Buat PIN', r.nama);
  return r;
}
