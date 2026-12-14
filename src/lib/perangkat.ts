/*
 * Perangkat yang memakai aplikasi. Kodenya (3 huruf) dipakai di nomor struk dan tidak pernah berubah.
 * Namanya dibuat dari browser dan sistemnya, misalnya chrome1-windows, dan boleh diganti pemilik.
 * Barisnya hanya ditulis saat didaftarkan dan diganti nama. Siapa yang masuk dibaca dari catatan aktivitas,
 * supaya perangkat yang sedang dipakai tidak menimpa nama yang baru diganti dari perangkat lain.
 */
import { db, put, deviceCode } from '../db';
import { desktop } from '../platform/host';
import { logActivity, tx, type Actor } from './core';

type Cara = { terpasang?: boolean; layarSentuh?: boolean; aplikasi?: boolean };
/** "chrome-windows", "browser-android", "webapp-android" (dipasang di layar utama), "aplikasi-windows" (desktop). */
export function jenisPerangkat(ua: string, { terpasang, layarSentuh, aplikasi }: Cara = {}) {
  const os = /Android/.test(ua) ? 'android'
    : /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && layarSentuh) ? 'ios' // iPad mengaku sebagai Mac
      : /Windows/.test(ua) ? 'windows' : /Macintosh/.test(ua) ? 'macos' : /CrOS/.test(ua) ? 'chromeos' : /Linux/.test(ua) ? 'linux' : 'lain';
  const hp = os === 'android' || os === 'ios';
  const apa = aplikasi ? 'aplikasi' : terpasang ? 'webapp' : hp ? 'browser'
    : /Edg\//.test(ua) ? 'edge' : /OPR\//.test(ua) ? 'opera' : /Firefox\//.test(ua) ? 'mozilla' : /Chrome\//.test(ua) ? 'chrome' : /Safari\//.test(ua) ? 'safari' : 'browser';
  return `${apa}-${os}`;
}
function jenisIni() {
  const nav: any = globalThis.navigator || {};
  return jenisPerangkat(nav.userAgent || '', { aplikasi: !!desktop, layarSentuh: nav.maxTouchPoints > 1, terpasang: !!nav.standalone || !!globalThis.matchMedia?.('(display-mode: standalone)').matches });
}
const namaAwal = (jenis: string, urut: number) => jenis.replace('-', `${urut}-`);

/** Dipanggil tiap aplikasi dibuka. Hanya menulis kalau belum terdaftar, atau baru dipasang di layar utama dan namanya belum diganti orang. */
export async function daftarPerangkat(jenis = jenisIni()) {
  return db.transaction('rw', db.devices, async () => {
    const id = deviceCode();
    const lama = await db.devices.get(id);
    if (lama && (lama.jenis === jenis || !jenis.startsWith('webapp') || lama.nama !== namaAwal(lama.jenis, lama.urut))) return lama;
    const urut = Math.max(0, ...(await db.devices.toArray()).filter((d) => d.jenis === jenis).map((d) => d.urut)) + 1;
    return put('devices', { ...(lama || {}), id, jenis, urut, nama: namaAwal(jenis, urut) });
  });
}

export async function gantiNamaPerangkat(id: string, nama: string, actor: Actor) {
  const baru = nama.trim();
  if (!baru) throw new Error('Isi nama perangkat');
  return tx(async () => {
    const d = await db.devices.get(id);
    if (!d) throw new Error('Perangkat tidak ditemukan');
    if (d.nama === baru) return d;
    if (await db.devices.filter((x) => x.id !== id && x.nama.toLowerCase() === baru.toLowerCase()).first()) throw new Error(`Nama ${baru} sudah dipakai`);
    const r = await put('devices', { ...d, nama: baru });
    await logActivity(actor, 'Ganti nama perangkat', `Kode ${id}`, { perubahan: [{ label: 'Nama', lama: d.nama, baru }] });
    return r;
  });
}

export type AkunPerangkat = { id: string; nama: string; masukAt: number | null; sedangMasuk: boolean };
/** Semua perangkat beserta akun yang pernah dan sedang masuk di sana. `sini` = akun yang sedang membuka perangkat ini. */
export async function daftarPerangkatAkun(sini: Actor) {
  const [devices, logs] = await Promise.all([db.devices.toArray(), db.activityLogs.orderBy('createdAt').toArray()]);
  return devices.map((d) => {
    const ini = d.id === deviceCode();
    const punya = logs.filter((a) => a.deviceId === d.id);
    const akun = new Map<string, AkunPerangkat>();
    let sedang: string | null = null;
    for (const a of punya) {
      if (a.aksi === 'Masuk') { akun.set(a.userId, { id: a.userId, nama: a.userNama, masukAt: a.createdAt, sedangMasuk: false }); sedang = a.userId; }
      if (a.aksi === 'Keluar') sedang = null;
    }
    if (ini) { sedang = sini.id; if (!akun.has(sini.id)) akun.set(sini.id, { id: sini.id, nama: sini.nama, masukAt: null, sedangMasuk: true }); }
    const daftar = [...akun.values()].map((a) => ({ ...a, sedangMasuk: a.id === sedang })).sort((a, b) => Number(b.sedangMasuk) - Number(a.sedangMasuk) || (b.masukAt || 0) - (a.masukAt || 0));
    return { id: d.id, nama: d.nama as string, ini, akun: daftar, terakhirAt: (punya[punya.length - 1]?.createdAt ?? d.createdAt) as number };
  }).sort((a, b) => Number(b.ini) - Number(a.ini) || b.terakhirAt - a.terakhirAt);
}
