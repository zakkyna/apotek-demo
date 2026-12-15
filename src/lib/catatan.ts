/* Catatan dari kasir ke pemilik/apoteker. Sekarang satu jenis: kode barang yang belum terdaftar.
 * Kasir hanya mengirim kode; yang berizin mendaftarkannya, lalu catatan selesai dengan sendirinya. */
import { db, put } from '../db';
import { logActivity, tx, wajibIzin, type Actor } from './core';
import { normCode } from './scan';

export const JENIS_KODE = 'kode-baru';

/** Catatan kode baru yang belum ditangani, terlama dulu. */
export const kodeBelumSelesai = async () => (await db.notes.where('status').equals('baru').toArray()).filter((n) => n.jenis === JENIS_KODE).sort((a, b) => a.createdAt - b.createdAt);

/** Kabari pemilik/apoteker soal kode yang belum terdaftar. Kode yang sama dan masih menunggu tidak dibuat lagi. */
export async function kirimCatatanKode(kode: string, actor: Actor) {
  return tx(async () => {
    const c = normCode(kode);
    if (!c) throw new Error('Kode kosong');
    const ada = (await kodeBelumSelesai()).find((n) => n.kode === c);
    if (ada) return ada;
    const rec = await put('notes', { jenis: JENIS_KODE, kode: c, dariId: actor.id, dariNama: actor.nama, status: 'baru' });
    await logActivity(actor, 'Kabari kode belum terdaftar', c);
    return rec;
  });
}

/** Tandai selesai tanpa mendaftarkan (kodenya salah, atau sudah diurus). Hanya yang berizin ubah data barang. */
export async function selesaikanCatatan(id: string, actor: Actor) {
  return tx(async () => {
    await wajibIzin(actor, 'product.manage');
    const n = await db.notes.get(id);
    if (!n || n.status !== 'baru') return;
    await put('notes', { ...n, status: 'selesai', selesaiOlehId: actor.id, selesaiAt: Date.now() });
    await logActivity(actor, 'Selesaikan catatan kode', n.kode);
  });
}

/** Dipanggil saat barcode terdaftar lewat jalur mana pun: catatan menunggu dengan kode itu otomatis selesai. */
export async function tandaiKodeTerdaftar(kode: string[], actor: Actor) {
  const c = new Set(kode.map(normCode).filter(Boolean));
  if (!c.size) return;
  for (const n of await kodeBelumSelesai()) if (c.has(n.kode)) await put('notes', { ...n, status: 'selesai', selesaiOlehId: actor.id, selesaiAt: Date.now() });
}
