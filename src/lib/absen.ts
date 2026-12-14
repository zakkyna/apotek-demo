/*
 * Absensi: mulai dan selesai kerja per orang. Tidak ada hubungannya dengan uang laci.
 * Catatan kerja memakai tabel shifts. Yang lupa menutup, ditutup sendiri saat keluar akun atau di akhir jam kerjanya.
 */
import { db, put, now } from '../db';
import { logActivity, type Actor } from './core';
import { startOfDay } from './fmt';

export type JamKerja = { mulai: string; selesai: string };
const DAY = 86400000;
const menit = (s: string) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };
const pada = (t: number, hm: string) => { const d = new Date(startOfDay(t)); d.setMinutes(menit(hm)); return d.getTime(); };
export const jamKerja = (settings: any): JamKerja[] => (settings?.jamKerja || []).filter((j: any) => /^\d\d:\d\d$/.test(j?.mulai) && /^\d\d:\d\d$/.test(j?.selesai) && menit(j.selesai) > menit(j.mulai));

/** Akhir jam kerja untuk orang yang mulai pada waktu t: jadwal yang jam mulainya paling dekat dan belum lewat. Tanpa jadwal: akhir hari. */
export function akhirKerja(t: number, settings: any): number {
  const js = jamKerja(settings).filter((j) => pada(t, j.selesai) > t).sort((a, b) => Math.abs(pada(t, a.mulai) - t) - Math.abs(pada(t, b.mulai) - t));
  return js.length ? pada(t, js[0].selesai) : startOfDay(t) + DAY - 60000;
}
/** Jam tutup toko hari itu: akhir jadwal yang paling malam. */
export function jamTutup(settings: any, t: number): number {
  const js = jamKerja(settings);
  return js.length ? Math.max(...js.map((j) => pada(t, j.selesai))) : startOfDay(t) + DAY;
}

export const kerjaSekarang = (userId: string) => db.shifts.where('kasirId').equals(userId).filter((s) => s.status === 'buka').first();

export async function mulaiKerja(actor: Actor) {
  return db.transaction('rw', db.tables, async () => {
    const ada = await kerjaSekarang(actor.id);
    if (ada) return ada;
    const s = await put('shifts', { kasirId: actor.id, kasirNama: actor.nama, mulaiAt: now(), status: 'buka' });
    await logActivity(actor, 'Mulai kerja');
    return s;
  });
}
export async function selesaiKerja(userId: string, otomatis: null | 'keluar' | 'jam' = null, pukul = now()) {
  return db.transaction('rw', db.tables, async () => {
    const s = await kerjaSekarang(userId);
    if (!s) return null;
    const r = await put('shifts', { ...s, status: 'tutup', tutupAt: Math.max(pukul, s.mulaiAt), otomatis });
    await logActivity({ id: s.kasirId, nama: s.kasirNama }, 'Selesai kerja', otomatis ? 'ditutup otomatis' : '');
    return r;
  });
}
/** Dipanggil berkala: yang jam kerjanya sudah habis ditutup tepat di jam itu, walau aplikasinya baru dibuka lagi besok. */
export async function tutupLewatJam(settings: any) {
  for (const s of await db.shifts.where('status').equals('buka').toArray()) {
    const akhir = akhirKerja(s.mulaiAt, settings);
    if (now() >= akhir) await selesaiKerja(s.kasirId, 'jam', akhir);
  }
}
export const durasi = (ms: number) => { const m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60); return h ? `${h} jam${m % 60 ? ` ${m % 60} menit` : ''}` : `${m} menit`; };
