/* Kategori barang: daftar milik pemilik (mis. Susu, Perawatan bayi), terpisah dari golongan obat resmi.
 * Hapus hanya menandai dihapus (supaya ikut tersinkron); barang yang memakainya dipindah dulu. */
import { db, put } from '../db';
import { changeCollector, logActivity, tx, type Actor } from './core';
import { pemilikSistem } from './barang';

/** Id tetap supaya semua perangkat memakai baris yang sama, tidak dobel. */
export const KAT_ALKES = 'kat-alkes';
export const TANPA_KATEGORI = 'Tanpa kategori';

const rapi = (s: string) => String(s || '').trim().replace(/\s+/g, ' ');

async function wajibPemilik(a: Actor) {
  if (!(await db.users.get(a.id))?.isOwner) throw new Error('Hanya pemilik yang bisa mengelola kategori.');
}
const aktif = (c: any) => c && !c.dihapus;

/** Nama sah: tidak kosong dan tidak sama (huruf besar/kecil diabaikan) dengan kategori lain yang belum dihapus. */
async function cekNama(nama: string, selfId?: string) {
  const n = rapi(nama);
  if (!n) throw new Error('Isi nama kategori');
  const ada = (await db.categories.toArray()).find((c) => aktif(c) && c.id !== selfId && c.nama.toLowerCase() === n.toLowerCase());
  if (ada) throw new Error(`Kategori ${ada.nama} sudah ada`);
  return n;
}

export async function tambahKategori(nama: string, actor: Actor) {
  return tx(async () => {
    await wajibPemilik(actor);
    const n = await cekNama(nama);
    const rec = await put('categories', { nama: n });
    await logActivity(actor, 'Tambah kategori', n);
    return rec;
  });
}

export async function ubahNamaKategori(id: string, nama: string, actor: Actor) {
  return tx(async () => {
    await wajibPemilik(actor);
    const c = await db.categories.get(id);
    if (!aktif(c)) throw new Error('Kategori tidak ditemukan.');
    const n = await cekNama(nama, id);
    if (n === c!.nama) return c!;
    const rec = await put('categories', { ...c, nama: n });
    const col = changeCollector(actor);
    await col.log('kategori', id, c!.nama, 'nama', c!.nama, n);
    await logActivity(actor, 'Ubah kategori', n, { perubahan: col.list });
    return rec;
  });
}

/** Barang yang memakai kategori ini (termasuk yang diarsipkan). */
export const barangDiKategori = (id: string) => db.products.filter((p) => p.kategoriId === id).toArray();

/** Hapus kategori; barangnya dipindah ke penggantiId ('' = Tanpa kategori). */
export async function hapusKategori(id: string, penggantiId: string, actor: Actor) {
  return tx(async () => {
    await wajibPemilik(actor);
    const c = await db.categories.get(id);
    if (!aktif(c)) throw new Error('Kategori tidak ditemukan.');
    let tujuan = TANPA_KATEGORI;
    if (penggantiId) {
      const g = await db.categories.get(penggantiId);
      if (penggantiId === id || !aktif(g)) throw new Error('Pilih kategori pengganti yang lain.');
      tujuan = g!.nama;
    }
    const isi = await barangDiKategori(id);
    for (const p of isi) await put('products', { ...p, kategoriId: penggantiId });
    await put('categories', { ...c, dihapus: true });
    await logActivity(actor, 'Hapus kategori', `${c!.nama}${isi.length ? ` · ${isi.length} barang pindah ke ${tujuan}` : ''}`);
    return isi.length;
  });
}

/**
 * Data lama: golongan "Alkes" jadi kategori Alat kesehatan (golongan obat dikosongkan).
 * Idempoten; hanya menulis baris yang berubah. Mengembalikan jumlah baris yang ditulis.
 */
export async function pindahkanGolonganLama() {
  return tx(async () => {
    const lama = (await db.products.toArray()).filter((p) => p.golongan === 'Alkes');
    const pemilik = await pemilikSistem();
    let kat = await db.categories.get(KAT_ALKES);
    let n = 0;
    if (!kat) {
      const s: any = await db.settings.get('main');
      if (lama.length || (s && !s.setup)) { kat = await put('categories', { id: KAT_ALKES, nama: 'Alat kesehatan' }, pemilik); n++; }
    }
    const kid = aktif(kat) ? KAT_ALKES : '';
    for (const p of lama) { await put('products', { ...p, golongan: '', kategoriId: kid }, p.olehId || pemilik); n++; }
    return n;
  });
}

/** Kelompok untuk opname dan laporan: golongan bila ada, kalau tidak nama kategori (yang belum dihapus), kalau tidak "Lainnya". */
export function kelompokBarang(p: any, namaKategori: (id: string) => string | undefined): string {
  return p?.golongan || (p?.kategoriId ? namaKategori(p.kategoriId) : undefined) || 'Lainnya';
}
