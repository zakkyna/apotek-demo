import { db, put, now } from '../db';
import { ymd, startOfDay, DAY, num, rp } from './fmt';
import { logActivity, todayYmd, type Actor } from './core';

/*
 * Saran belanja: angka sederhana yang bisa dibaca orang awam, bukan "AI".
 * Dasarnya pemakaian nyata (jual + bahan racikan - retur) dalam N hari terakhir,
 * stok yang masih bisa dijual, dan stok yang keburu kedaluwarsa sebelum habis.
 */

export type BuyCfg = { hariData: number; hariStok: number; edBulan: number };
/** Angka contoh untuk demo. Nilai sebenarnya ditentukan pemilik di Pengaturan (TBD). */
export const BUY_DEFAULT: BuyCfg = { hariData: 30, hariStok: 14, edBulan: 3 };
export function buyCfg(settings: any): BuyCfg {
  const b = settings?.belanja || {};
  const n = (v: any, d: number) => (v === '' || v == null || isNaN(Number(v)) || Number(v) <= 0 ? d : Number(v));
  return { hariData: n(b.hariData, BUY_DEFAULT.hariData), hariStok: n(b.hariStok, BUY_DEFAULT.hariStok), edBulan: n(b.edBulan, BUY_DEFAULT.edBulan) };
}

export type Suggestion = {
  productId: string; nama: string; golongan: string;
  terpakaiPcs: number; hariData: number; perHari: number; butuhPcs: number;
  stokPcs: number; edDekatPcs: number; bisaDipakaiPcs: number; minStok: number; kurangPcs: number;
  unitNama: string; isiPcs: number; qty: number;
  supplierId: string | null; supplierNama: string | null; hargaTerakhir: number | null;
  alasan: string; spTerbuka: string | null;
};

const USE_REF = new Set(['sale', 'return', 'production']);

function fmtPcs(pcs: number, units: any[]) {
  const sorted = [...units].sort((a, b) => b.isiPcs - a.isiPcs);
  let r = Math.round(pcs); const parts: string[] = [];
  for (const u of sorted) { const n = Math.floor(r / u.isiPcs); if (n) { parts.push(`${n} ${u.nama}`); r -= n * u.isiPcs; } }
  return parts.join(' ') || '0';
}

export async function purchaseSuggestions(settings: any): Promise<Suggestion[]> {
  const c = buyCfg(settings);
  const t = now();
  const from = startOfDay(t) - (c.hariData - 1) * DAY;
  const today = todayYmd();
  const batasEd = ymd(startOfDay(t) + c.hariStok * DAY);
  const [products, units, batches, moves, purchases, pos] = await Promise.all([
    db.products.filter((p) => p.aktif && p.tipe !== 'racikan').toArray(),
    db.productUnits.toArray(),
    db.stockBatches.filter((b) => b.qtyPcs > 0).toArray(),
    db.stockMoves.where('createdAt').aboveOrEqual(from).toArray(),
    db.purchases.toArray(),
    db.purchaseOrders.toArray(),
  ]);
  // Data penjualan bisa lebih pendek dari N hari (apotek baru mulai). Bagi dengan hari yang benar-benar ada datanya.
  const firstUse = moves.filter((m) => USE_REF.has(m.refType)).reduce((a, m) => Math.min(a, m.createdAt), Infinity);
  const hariAda = firstUse === Infinity ? c.hariData : Math.max(1, Math.min(c.hariData, Math.ceil((t - startOfDay(firstUse)) / DAY)));
  const bought = [...purchases].sort((a, b) => (a.tglFaktur === b.tglFaktur ? a.createdAt - b.createdAt : a.tglFaktur < b.tglFaktur ? -1 : 1));
  const openPo = pos.filter((p) => p.status === 'draft' || p.status === 'dikirim');
  const out: Suggestion[] = [];
  for (const p of products) {
    const us = units.filter((u) => u.productId === p.id);
    if (!us.length) continue;
    const terpakai = Math.max(0, -moves.filter((m) => m.productId === p.id && USE_REF.has(m.refType)).reduce((s, m) => s + m.deltaPcs, 0));
    const bs = batches.filter((b) => b.productId === p.id && b.ed >= today);
    const stok = bs.reduce((s, b) => s + b.qtyPcs, 0);
    const edDekat = bs.filter((b) => b.ed < batasEd).reduce((s, b) => s + b.qtyPcs, 0);
    const bisa = stok - edDekat;
    const perHari = terpakai / hariAda;
    const butuh = Math.ceil(perHari * c.hariStok);
    const target = Math.max(butuh, p.minStok || 0);
    const sps = openPo.filter((o) => o.items.some((i: any) => i.productId === p.id));
    const dipesan = sps.reduce((a, o) => a + o.items.filter((i: any) => i.productId === p.id).reduce((x: number, i: any) => x + i.qty * i.isiPcs, 0), 0);
    const kurang = target - bisa - dipesan;
    if (kurang <= 0) continue;
    let last: any = null, lastSup: any = null;
    for (const pu of bought) for (const it of pu.items || []) if (it.productId === p.id) { last = it; lastSup = pu; }
    const big = [...us].sort((a, b) => b.isiPcs - a.isiPcs)[0];
    const unit = (last && us.find((u) => u.nama === last.unitNama)) || big;
    const qty = Math.max(1, Math.ceil(kurang / unit.isiPcs));
    const bagian: string[] = [];
    bagian.push(terpakai > 0
      ? `Terpakai ${fmtPcs(terpakai, us)} (${num(terpakai)} pcs) dalam ${hariAda} hari terakhir, rata-rata ${num(Math.round(perHari * 10) / 10)} pcs per hari, jadi untuk ${c.hariStok} hari perlu sekitar ${num(butuh)} pcs.`
      : `Tidak terjual dalam ${hariAda} hari terakhir.`);
    if (target > butuh) bagian.push(`Batas minimum stok ${num(p.minStok)} pcs lebih besar, jadi dipakai batas itu.`);
    bagian.push(`Sisa yang bisa dijual ${num(stok)} pcs${edDekat ? `, tapi ${num(edDekat)} pcs kedaluwarsa sebelum ${c.hariStok} hari sehingga tidak dihitung` : ''}.`);
    if (dipesan) bagian.push(`Sudah dipesan ${num(dipesan)} pcs di ${sps.map((o) => o.noSP).join(', ')} yang belum datang.`);
    bagian.push(`Kurang ${num(kurang)} pcs, jadi pesan ${qty} ${unit.nama} (${num(qty * unit.isiPcs)} pcs).`);
    out.push({
      productId: p.id, nama: p.nama, golongan: p.golongan || '',
      terpakaiPcs: terpakai, hariData: hariAda, perHari, butuhPcs: butuh, stokPcs: stok, edDekatPcs: edDekat, bisaDipakaiPcs: bisa, minStok: p.minStok || 0, kurangPcs: kurang,
      unitNama: unit.nama, isiPcs: unit.isiPcs, qty,
      supplierId: lastSup?.supplierId ?? null, supplierNama: lastSup?.supplierNama ?? null, hargaTerakhir: last && last.unitNama === unit.nama ? last.harga : null,
      alasan: bagian.join(' '), spTerbuka: sps.map((o) => o.noSP).join(', ') || null,
    });
  }
  return out.sort((a, b) => b.kurangPcs / (b.butuhPcs || b.minStok || 1) - a.kurangPcs / (a.butuhPcs || a.minStok || 1));
}

export type POLine = { productId: string; nama: string; unitNama: string; isiPcs: number; qty: number; hargaPerkiraan?: number | null; alasan?: string };

export async function nextSpNo() {
  const d = new Date(now());
  const ym = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}`;
  const n = await db.purchaseOrders.filter((p) => String(p.noSP || '').startsWith(`SP/${ym}/`)).count();
  return `SP/${ym}/${String(n + 1).padStart(3, '0')}`;
}

/** Buat surat pesanan (SP) ke satu distributor. Belum menambah stok; stok bertambah saat faktur dicatat. */
export async function createPurchaseOrder(input: { supplierId: string; items: POLine[]; catatan?: string; actor: Actor }) {
  if (!input.supplierId) throw new Error('Pilih distributornya dulu.');
  const items = input.items.filter((i) => i.qty > 0);
  if (!items.length) throw new Error('Surat pesanan belum punya barang.');
  const sup = await db.suppliers.get(input.supplierId);
  const noSP = await nextSpNo();
  const po = await put('purchaseOrders', {
    noSP, supplierId: input.supplierId, supplierNama: sup?.nama ?? '', items, catatan: input.catatan || '',
    status: 'draft', dibuatOleh: input.actor.nama, tanggal: ymd(now()),
  });
  await logActivity(input.actor, 'Buat surat pesanan', `${noSP} · ${sup?.nama ?? ''} · ${items.map((i) => `${i.qty} ${i.unitNama} ${i.nama}`).join(', ')}`);
  return po;
}

export const PO_STATUS: Record<string, [string, 'gray' | 'blue' | 'green' | 'red' | 'amber']> = {
  draft: ['Belum dikirim', 'gray'], dikirim: ['Sudah dikirim ke distributor', 'blue'], diterima: ['Barang sudah diterima', 'green'], batal: ['Dibatalkan', 'red'],
};

export async function setPOStatus(id: string, status: 'dikirim' | 'batal', actor: Actor, alasan = '') {
  const po = await db.purchaseOrders.get(id);
  if (!po) throw new Error('Surat pesanan tidak ditemukan.');
  await put('purchaseOrders', { ...po, status, [`${status}At`]: now(), [`${status}Oleh`]: actor.nama, ...(alasan ? { alasanBatal: alasan } : {}) });
  await logActivity(actor, status === 'dikirim' ? 'Kirim surat pesanan' : 'Batalkan surat pesanan', `${po.noSP} · ${po.supplierNama}${alasan ? ` · alasan: ${alasan}` : ''}`);
}

/** Teks siap tempel ke WhatsApp distributor. Penandatanganan SP resmi tetap oleh apoteker penanggung jawab. */
export function poText(po: any, settings: any) {
  const lines = po.items.map((i: any, k: number) => `${k + 1}. ${i.nama}: ${i.qty} ${i.unitNama}`);
  return [
    `SURAT PESANAN ${po.noSP}`,
    `${settings?.namaApotek || 'Apotek'}${settings?.alamat ? `, ${settings.alamat}` : ''}`,
    `Kepada: ${po.supplierNama}`,
    `Tanggal: ${po.tanggal}`,
    '',
    ...lines,
    '',
    po.catatan ? `Catatan: ${po.catatan}` : '',
    `Dipesan oleh: ${po.dibuatOleh}`,
  ].filter((x, i, a) => !(x === '' && a[i - 1] === '')).join('\n').trim();
}

export function waLink(telepon: string, text: string) {
  let d = String(telepon || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return d ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : '';
}

export const poTotal = (po: any) => po.items.reduce((s: number, i: any) => s + (i.hargaPerkiraan || 0) * i.qty, 0);
export const poTotalText = (po: any) => (po.items.every((i: any) => i.hargaPerkiraan) ? rp(poTotal(po)) : 'sebagian belum ada harga');
