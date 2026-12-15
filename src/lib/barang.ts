/* Data induk barang: satu barang hanya tercatat sekali. Stok ditambahkan ke barang yang sudah ada. */
import { db, put, uid } from '../db';
import { changeCollector, logActivity, tx, wajibIzin, PESAN_IZIN, type Actor } from './core';
import { codesOf, normCode } from './scan';
import { tandaiKodeTerdaftar } from './catatan';

/** Bentuk nama untuk dibandingkan: "Paracetamol 500mg  Tablet" sama dengan "paracetamol 500 mg tablet". Koma desimal dijaga. */
export const normNama = (s: string) => String(s || '').toLowerCase().replace(/(\d)[.,](?=\d)/g, '$1koma').replace(/[^a-z0-9]/g, '');

export class BarangGanda extends Error { constructor(public produk: any, m: string) { super(m); } }

export async function findDuplicate(p: { id?: string | null; nama?: string; sku?: string }, units: any[] = []) {
  const all = (await db.products.toArray()).filter((x) => x.id !== p.id);
  const n = normNama(p.nama || '');
  const a = n && all.find((x) => normNama(x.nama) === n);
  const arsip = (x: any) => (x.aktif === false ? ' (diarsipkan)' : '');
  if (a) return { produk: a, sebab: a.aktif === false ? `${a.nama} sudah ada, tapi diarsipkan.` : `${a.nama} sudah ada di daftar.` };
  const sku = String(p.sku || '').trim().toLowerCase();
  const b = sku && all.find((x) => String(x.sku || '').toLowerCase() === sku);
  if (b) return { produk: b, sebab: `Kode ${p.sku} sudah dipakai ${b.nama}${arsip(b)}.` };
  const kode = units.flatMap(codesOf).map(normCode).filter(Boolean);
  if (kode.length) for (const u of await db.productUnits.toArray()) {
    if (u.productId === p.id) continue;
    const c = codesOf(u).map(normCode).find((x) => kode.includes(x));
    const pr = c && all.find((x) => x.id === u.productId);
    if (pr) return { produk: pr, sebab: `Barcode ${c} sudah dipakai ${pr.nama}${arsip(pr)}.` };
  }
  return null;
}

/** Barang yang namanya mirip, supaya orang memilih yang sudah ada sebelum membuat baru. */
export function similar(nama: string, products: any[], n = 3) {
  const w = String(nama || '').toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length >= 3 && !/^\d/.test(x) && !['tablet', 'kapsul', 'sirup', 'botol', 'strip', 'box'].includes(x));
  if (!w.length) return [];
  return products.filter((p) => w.some((x) => p.nama.toLowerCase().includes(x))).slice(0, n);
}

async function nextSku() {
  const n = (await db.products.toArray()).map((p) => Number(/^BRG-(\d+)$/.exec(p.sku || '')?.[1] || 0));
  return `BRG-${String(Math.max(0, ...n) + 1).padStart(3, '0')}`;
}

const U = (u: any) => ({ ...u, nama: String(u.nama || '').trim(), isiPcs: Number(u.isiPcs) || 0, barcode: u.barcode ? String(u.barcode).trim() : null });

/**
 * Barcode dicatat per barang, bukan per satuan: semua kode dipasang di satuan terkecil (isi 1),
 * jadi scan selalu memasukkan satuan terkecil. Kode utama: milik satuan terkecil, kalau kosong yang pertama terisi.
 */
export function satukanKode(units: any[]) {
  const kecil = units.find((u) => Number(u.isiPcs) === 1) || units[0];
  const utama = kecil?.barcode || units.map((u) => u.barcode).find(Boolean) || null;
  const lain = [...new Set(units.flatMap((u) => u.barcodeLain || []))].filter((c) => c && c !== utama);
  return units.map((u) => {
    if (u === kecil) { const r: any = { ...u, barcode: utama }; if (lain.length || u.barcodeLain) r.barcodeLain = lain; return r; }
    const r: any = { ...u, barcode: null }; if (u.barcodeLain) r.barcodeLain = []; return r;
  });
}

/** Pemilik yang dianggap pengubah untuk perbaikan data otomatis saat aplikasi dibuka (bukan perbuatan akun yang kebetulan sedang masuk). */
export async function pemilikSistem(): Promise<string | undefined> {
  const us = await db.users.toArray();
  return (us.find((u) => u.isOwner && !u.isSuper && u.aktif !== false) || us.find((u) => u.isOwner))?.id;
}

/** Data lama yang barcodenya per satuan dipindah ke satuan terkecil. Hanya menulis baris yang berubah, aman dijalankan berulang. */
export async function satukanBarcodeLama() {
  const pemilik = await pemilikSistem();
  const semua = await db.productUnits.toArray();
  const per = new Map<string, any[]>();
  for (const u of semua) per.set(u.productId, [...(per.get(u.productId) || []), u]);
  let n = 0;
  for (const us of per.values()) {
    const urut = [...us].sort((a, b) => (a.isiPcs || 0) - (b.isiPcs || 0));
    for (const [i, u] of satukanKode(urut).entries()) {
      if ((u.barcode || null) === (urut[i].barcode || null) && codesOf(u).join() === codesOf(urut[i]).join()) continue;
      await put('productUnits', u, u.olehId || pemilik); n++;
    }
  }
  return n;
}

/** Yang hanya boleh mengubah harga jual (price.change tanpa product.manage): nama, isi, dan barcode satuan tidak disentuh. */
async function ubahHargaSaja(prod: any, unitsIn: any[], actor: Actor) {
  const old = prod.id ? await db.products.get(prod.id) : null;
  if (!old) throw new Error(PESAN_IZIN);
  const orig = await db.productUnits.where('productId').equals(old.id).toArray();
  const units = unitsIn.map(U);
  if (units.length !== orig.length || units.some((u) => { const o = orig.find((x) => x.id === u.id); return !o || o.nama !== u.nama || o.isiPcs !== u.isiPcs; })) throw new Error('Anda hanya bisa mengubah harga jual.');
  const harga = changeCollector(actor);
  for (const u of units) {
    const o = orig.find((x) => x.id === u.id)!;
    if (o.hargaJual === u.hargaJual) continue;
    const rec = await put('productUnits', { ...o, hargaJual: u.hargaJual });
    await harga.log('harga', rec.id, `${old.nama} / ${rec.nama}`, 'hargaJual', o.hargaJual, rec.hargaJual);
  }
  if (harga.list.length) await logActivity(actor, 'Ubah harga jual', `${old.nama} · ${harga.list.length} satuan`, { perubahan: harga.list });
  return old;
}

/** Simpan barang baru atau perubahan barang. Menolak barang yang sudah ada. Hanya akun yang sendiri berizin (product.manage; ubah harga saja: price.change). */
export async function saveProduct(prod: any, unitsIn: any[], actor: Actor) {
  return tx(async () => {
    const izin = await wajibIzin(actor, 'product.manage', 'price.change');
    if (!izin.has('product.manage')) return ubahHargaSaja(prod, unitsIn, actor);
    const nama = String(prod.nama || '').trim().replace(/\s+/g, ' ');
    if (!nama) throw new Error('Isi nama barang');
    const units = satukanKode(unitsIn.map(U));
    if (!units.some((u) => u.isiPcs === 1)) throw new Error('Tambahkan satuan terkecil yang isinya 1');
    if (units.some((u) => !u.nama || !Number.isInteger(u.isiPcs) || u.isiPcs < 1)) throw new Error('Lengkapi nama dan isi tiap satuan');
    if (new Set(units.map((u) => u.nama.toLowerCase())).size !== units.length) throw new Error('Nama satuan tidak boleh sama');
    const kode = units.flatMap(codesOf).map(normCode);
    if (new Set(kode).size !== kode.length) throw new Error('Satu barcode hanya untuk satu satuan');
    const dup = await findDuplicate({ id: prod.id, nama, sku: prod.sku }, units);
    if (dup) throw new BarangGanda(dup.produk, dup.sebab);
    const old = prod.id ? await db.products.get(prod.id) : null;
    const orig = prod.id ? await db.productUnits.where('productId').equals(prod.id).toArray() : [];
    const harga = changeCollector(actor), lain = changeCollector(actor);
    const { _x, ...bersih } = prod;
    const saved = await put('products', { ...bersih, id: prod.id || uid(), nama, sku: String(prod.sku || '').trim() || (await nextSku()), minStok: Number(prod.minStok) || 0 });
    if (old) {
      for (const k of ['nama', 'sku', 'minStok', 'aktif']) await lain.log('produk', saved.id, saved.nama, k, old[k], saved[k]);
      await lain.log('produk', saved.id, saved.nama, 'golongan', old.golongan || 'Bukan obat', saved.golongan || 'Bukan obat');
      const namaKat = async (id?: string) => { const c = id ? await db.categories.get(id) : null; return c && !c.dihapus ? c.nama : 'Tanpa kategori'; };
      await lain.log('produk', saved.id, saved.nama, 'kategori', await namaKat(old.kategoriId), await namaKat(saved.kategoriId));
    }
    else await lain.log('produk', saved.id, saved.nama, 'dibuat', null, saved.nama);
    for (const u of units) {
      const o = orig.find((x) => x.id === u.id);
      const rec = await put('productUnits', { ...u, productId: saved.id });
      if (o) {
        await harga.log('harga', rec.id, `${saved.nama} / ${rec.nama}`, 'hargaJual', o.hargaJual, rec.hargaJual);
        await lain.log('satuan', rec.id, `${saved.nama} / ${rec.nama}`, 'isiPcs', o.isiPcs, rec.isiPcs);
        await lain.log('satuan', rec.id, `${saved.nama} / ${rec.nama}`, 'barcode', codesOf(o).join(', '), codesOf(rec).join(', '));
      } else await lain.log('satuan', rec.id, `${saved.nama} / ${rec.nama}`, 'dibuat', null, `${rec.isiPcs} pcs @ ${rec.hargaJual}`);
    }
    for (const o of orig) if (!units.find((u) => u.id === o.id)) { await db.productUnits.delete(o.id); await lain.log('satuan', o.id, `${saved.nama} / ${o.nama}`, 'dihapus', o.nama, null); }
    if (harga.list.length) await logActivity(actor, 'Ubah harga jual', `${saved.nama} · ${harga.list.length} satuan`, { perubahan: harga.list });
    if (!old || lain.list.length) await logActivity(actor, old ? 'Ubah produk' : 'Tambah produk', saved.nama, { perubahan: lain.list });
    await tandaiKodeTerdaftar(kode, actor);
    return saved;
  });
}

/** Daftarkan kode hasil scan ke barang yang sudah ada (disimpan di satuan terkecilnya), supaya scan berikutnya langsung ketemu. */
export async function linkBarcode(unitId: string, code: string, actor: Actor) {
  return tx(async () => {
    await wajibIzin(actor, 'product.manage');
    const c = normCode(code);
    const u0 = await db.productUnits.get(unitId);
    if (!c || !u0) throw new Error('Barcode kosong');
    // Barcode per barang: selalu dipasang di satuan terkecil barang itu.
    const u = (await db.productUnits.where('productId').equals(u0.productId).toArray()).find((x) => x.isiPcs === 1) || u0;
    const dup = await findDuplicate({ id: null }, [{ barcode: c }]);
    if (dup) throw new BarangGanda(dup.produk, dup.sebab);
    const rec = await put('productUnits', u.barcode ? { ...u, barcodeLain: [...(u.barcodeLain || []), c] } : { ...u, barcode: c });
    const p = await db.products.get(u.productId);
    const col = changeCollector(actor);
    await col.log('satuan', u.id, `${p?.nama} / ${u.nama}`, 'barcode', codesOf(u).join(', '), codesOf(rec).join(', '));
    await logActivity(actor, 'Daftarkan barcode', `${p?.nama} / ${u.nama} · ${c}`, { perubahan: col.list });
    await tandaiKodeTerdaftar([c], actor);
    return rec;
  });
}

// ---------- Hapus dan arsip ----------
/** Pernah ada stok, pembelian, penjualan, pesanan, hitungan, atau dipakai di racikan: datanya harus tetap ada untuk laporan. */
export async function punyaRiwayat(id: string): Promise<boolean> {
  if (await db.stockMoves.where('productId').equals(id).count()) return true;
  if (await db.stockBatches.where('productId').equals(id).count()) return true;
  const isi = (x: any) => (x.items || []).some((i: any) => i.productId === id);
  for (const t of [db.sales, db.purchases, db.purchaseOrders, db.stockOpnames]) if (await t.filter(isi).first()) return true;
  if (await db.reports.filter((r) => r.productId === id).first()) return true;
  return !!(await db.recipes.filter((r) => r.komponen.some((k: any) => k.productId === id)).first());
}
async function wajibPemilik(a: Actor) { if (!(await db.users.get(a.id))?.isOwner) throw new Error('Hanya pemilik yang bisa menghapus atau memulihkan barang.'); }

/** Tanpa riwayat: hilang selamanya. Punya riwayat: diarsipkan, laporan lama tetap utuh dan bisa dipulihkan. */
export async function hapusBarang(id: string, actor: Actor): Promise<'dihapus' | 'diarsipkan'> {
  return tx(async () => {
    await wajibPemilik(actor);
    const p = await db.products.get(id);
    if (!p) throw new Error('Barang tidak ditemukan.');
    const sisa = (await db.stockBatches.where('productId').equals(id).toArray()).reduce((a, b) => a + b.qtyPcs, 0);
    const col = changeCollector(actor);
    if (await punyaRiwayat(id)) {
      await put('products', { ...p, aktif: false });
      await col.log('produk', id, p.nama, 'aktif', 'ya', 'tidak');
      await logActivity(actor, 'Arsipkan barang', `${p.nama}${sisa ? ` · masih ada stok ${sisa} pcs` : ''}`, { perubahan: col.list });
      return 'diarsipkan';
    }
    for (const u of await db.productUnits.where('productId').equals(id).toArray()) await db.productUnits.delete(u.id);
    for (const r of await db.recipes.where('productId').equals(id).toArray()) await db.recipes.delete(r.id);
    await db.products.delete(id);
    await col.log('produk', id, p.nama, 'dihapus', p.nama, null);
    await logActivity(actor, 'Hapus barang permanen', p.nama, { perubahan: col.list });
    return 'dihapus';
  });
}
export async function pulihkanBarang(id: string, actor: Actor) {
  return tx(async () => {
    await wajibPemilik(actor);
    const p = await db.products.get(id);
    if (!p || p.aktif) return;
    await put('products', { ...p, aktif: true });
    const col = changeCollector(actor);
    await col.log('produk', id, p.nama, 'aktif', 'tidak', 'ya');
    await logActivity(actor, 'Pulihkan barang', p.nama, { perubahan: col.list });
  });
}

// ---------- Racikan ----------
export type Bahan = { productId: string; nama: string; unitNama: string; qty: number; qtyPcs: number };
export type RacikanIn = { id?: string | null; productId?: string | null; nama: string; satuanHasil: string; hasilPerResep: number; biayaRacik: number; komponen: Bahan[]; hargaJual: number };

/** Simpan racikan: nama, isi, dan harga jual. Stok bahan maupun stok racikan tidak berubah. */
export async function saveRacikan(r: RacikanIn, actor: Actor) {
  return tx(async () => {
    await wajibIzin(actor, 'recipe.manage', 'product.manage');
    const nama = String(r.nama || '').trim().replace(/\s+/g, ' ');
    if (!nama) throw new Error('Isi nama racikan');
    if (!r.komponen.length || r.komponen.some((k) => !k.productId || !(k.qtyPcs > 0))) throw new Error('Lengkapi isi racikannya');
    if (new Set(r.komponen.map((k) => k.productId)).size !== r.komponen.length) throw new Error('Ada obat yang dimasukkan dua kali');
    if (!(r.hargaJual > 0)) throw new Error('Isi harga jual');
    if (!(r.hasilPerResep >= 1)) throw new Error('Isi sekali buat jadi berapa');
    const old = r.id ? await db.recipes.get(r.id) : null;
    const pid = old?.productId || null;
    const dup = await findDuplicate({ id: pid, nama });
    if (dup) throw new BarangGanda(dup.produk, dup.sebab);
    const satuan = r.satuanHasil.trim() || 'bungkus';
    let p = pid ? await db.products.get(pid) : null;
    if (!p) {
      const n = await db.products.where('tipe').equals('racikan').count();
      p = await put('products', { sku: `RAC-${String(n + 1).padStart(3, '0')}`, nama, tipe: 'racikan', golongan: 'Racikan', minStok: 0, aktif: true });
    } else if (p.nama !== nama) p = await put('products', { ...p, nama });
    const u0 = (await db.productUnits.where('productId').equals(p!.id).toArray())[0];
    const u = await put('productUnits', { ...(u0 || { productId: p!.id, isiPcs: 1, barcode: null }), nama: satuan, hargaJual: r.hargaJual });
    const { hargaJual, ...isi } = r;
    const saved = await put('recipes', { ...(old || {}), ...isi, id: r.id || undefined, nama, satuanHasil: satuan, productId: p!.id });
    const col = changeCollector(actor);
    const desc = (x: any) => (x ? `${x.komponen.map((k: any) => `${k.nama} ${k.qty} ${k.unitNama}`).join(' + ')} → ${x.hasilPerResep} ${x.satuanHasil}` : null);
    await col.log('racikan', saved.id, nama, 'isi racikan', desc(old), desc(saved));
    if (u0) await col.log('harga', u.id, `${nama} / ${satuan}`, 'hargaJual', u0.hargaJual, hargaJual);
    await logActivity(actor, old ? 'Ubah racikan' : 'Tambah racikan', nama, { perubahan: col.list });
    return saved;
  });
}
