import { db, put, uid, now, deviceCode, stamp } from '../db';
import { ymd, startOfDay } from './fmt';
import { effectivePerms, canApprove } from './perms';

export type Actor = { id: string; nama: string };

export const ACC = {
  KAS: '1-101', BANK: '1-102', LUAR: '1-103', PERSEDIAAN: '1-201', UTANG: '2-101', MODAL: '3-101', LABA_DITAHAN: '3-201',
  PENJUALAN: '4-101', RETUR: '4-102', DISKON: '4-103', HPP: '5-101', SELISIH: '5-102', SELISIH_KAS: '5-103', BEBAN: '6-101',
};
export const ACCOUNTS = [
  { kode: ACC.KAS, nama: 'Uang tunai di laci', tipe: 'aset' },
  { kode: ACC.BANK, nama: 'Uang di rekening (QRIS / EDC)', tipe: 'aset' },
  { kode: ACC.LUAR, nama: 'Uang tunai di luar laci', tipe: 'aset' },
  { kode: ACC.PERSEDIAAN, nama: 'Nilai stok obat', tipe: 'aset' },
  { kode: ACC.UTANG, nama: 'Utang ke distributor', tipe: 'kewajiban' },
  { kode: ACC.MODAL, nama: 'Modal pemilik', tipe: 'modal' },
  { kode: ACC.LABA_DITAHAN, nama: 'Untung periode lalu', tipe: 'modal' },
  { kode: ACC.PENJUALAN, nama: 'Penjualan', tipe: 'pendapatan' },
  { kode: ACC.RETUR, nama: 'Barang dikembalikan pelanggan', tipe: 'kontra' },
  { kode: ACC.DISKON, nama: 'Diskon ke pelanggan', tipe: 'kontra' },
  { kode: ACC.HPP, nama: 'Modal barang yang terjual', tipe: 'beban' },
  { kode: ACC.SELISIH, nama: 'Selisih hitung stok', tipe: 'beban' },
  { kode: ACC.SELISIH_KAS, nama: 'Selisih uang laci', tipe: 'beban' },
  { kode: ACC.BEBAN, nama: 'Biaya operasional', tipe: 'beban' },
];
export const accName = (k: string) => ACCOUNTS.find((a) => a.kode === k)?.nama ?? k;

export const METODE = [
  { kode: 'tunai', nama: 'Tunai' },
  { kode: 'qris_mandiri', nama: 'QRIS Mandiri' },
  { kode: 'edc_bri', nama: 'EDC BRI' },
  { kode: 'edc_bca', nama: 'EDC BCA' },
];
export const metodeNama = (k: string) => METODE.find((m) => m.kode === k)?.nama ?? k;
/** Uang laci hanya bergerak dari jualan dan tombol Tambah/Ambil uang. Belanja, utang, dan biaya tunai lain dibayar dari luar laci. */
const cashAcc = (metode: string) => (metode === 'tunai' ? ACC.KAS : ACC.BANK);

/** Izin akun yang sebenarnya, dibaca dari data (bukan dari tampilan): akun nonaktif atau tak dikenal tidak punya izin apa pun. */
export async function izinAktor(a: Actor): Promise<Set<string>> {
  const u = await db.users.get(a.id);
  if (!u || u.aktif === false) return new Set();
  return effectivePerms(u, await db.roles.toArray());
}
export const PESAN_IZIN = 'Hanya pemilik atau apoteker yang bisa mengubah data barang.';
/** Tolak bila akun tidak punya salah satu izin. */
export async function wajibIzin(a: Actor, ...perms: string[]) {
  const izin = await izinAktor(a);
  if (!perms.some((p) => izin.has(p))) throw new Error(PESAN_IZIN);
  return izin;
}

export const tx = <T,>(fn: () => Promise<T>) => db.transaction('rw', db.tables, fn);

// ---------- Log ----------
/** Satu perubahan nilai: label = apa yang berubah (mis. "Harga jual Paracetamol / strip"). */
export type Change = { label: string; field?: string; lama: any; baru: any };
/** Daftar perubahan dari dua objek, hanya untuk field yang nilainya beda. PIN tidak pernah ditulis. */
export function diff(lama: any, baru: any, fields: Record<string, string>, prefix = ''): Change[] {
  const out: Change[] = [];
  for (const [k, nama] of Object.entries(fields)) {
    const a = lama?.[k], b = baru?.[k];
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue;
    const secret = /pin/i.test(k);
    out.push({ label: prefix + nama, lama: secret ? (a ? 'lama' : null) : a ?? null, baru: secret ? 'baru' : b ?? null });
  }
  return out;
}
/**
 * Catatan aktivitas. Setiap baris otomatis berisi waktu, perangkat (dari stamp), akun, aksi, keterangan,
 * dan bila ada daftar perubahan sebelum/sesudah. Tabel ini hanya bisa ditambah, tidak diubah atau dihapus.
 */
export async function logActivity(actor: Actor | null, aksi: string, detail = '', extra: { perubahan?: Change[]; [k: string]: any } = {}) {
  const { perubahan, ...rest } = extra;
  await put('activityLogs', { userId: actor?.id ?? null, userNama: actor?.nama ?? 'Sistem', aksi, detail, ...(perubahan?.length ? { perubahan } : {}), ...rest });
}
export async function logChange(actor: Actor, entitas: string, entitasId: string, label: string, field: string, lama: any, baru: any): Promise<Change | null> {
  if (String(lama ?? '') === String(baru ?? '')) return null;
  await put('changeLogs', { entitas, entitasId, label, field, nilaiLama: lama ?? null, nilaiBaru: baru ?? null, userId: actor.id, userNama: actor.nama });
  return { label, field, lama: lama ?? null, baru: baru ?? null };
}
/** Kumpulkan perubahan (tersimpan ke Riwayat perubahan) supaya ikut tertulis di catatan aktivitas. */
export function changeCollector(actor: Actor) {
  const list: Change[] = [];
  return {
    list,
    log: async (entitas: string, entitasId: string, label: string, field: string, lama: any, baru: any) => {
      const c = await logChange(actor, entitas, entitasId, label, field, lama, baru);
      if (c) list.push(c);
      return c;
    },
  };
}

// ---------- Jurnal ----------
export async function postJournal(refType: string, refId: string, keterangan: string, lines: { akun: string; debit?: number; kredit?: number }[]) {
  const ls = lines.filter((l) => (l.debit || 0) !== 0 || (l.kredit || 0) !== 0).map((l) => ({ akun: l.akun, debit: Math.round(l.debit || 0), kredit: Math.round(l.kredit || 0) }));
  const d = ls.reduce((s, l) => s + l.debit, 0), k = ls.reduce((s, l) => s + l.kredit, 0);
  if (d !== k) throw new Error(`Jurnal tidak seimbang (${d} vs ${k})`);
  if (!ls.length) return;
  await put('journalEntries', { tanggal: ymd(now()), refType, refId, keterangan, lines: ls });
}
async function reverseJournals(refId: string, keterangan: string) {
  const es = await db.journalEntries.where('refId').equals(refId).toArray();
  for (const e of es) {
    await put('journalEntries', { tanggal: ymd(now()), refType: 'reversal', refId, keterangan, lines: e.lines.map((l: any) => ({ akun: l.akun, debit: l.kredit, kredit: l.debit })) });
  }
}
export async function balances(untilYmd?: string, fromYmd?: string) {
  let es = await db.journalEntries.toArray();
  if (untilYmd) es = es.filter((e) => e.tanggal <= untilYmd);
  if (fromYmd) es = es.filter((e) => e.tanggal >= fromYmd);
  const b: Record<string, number> = {};
  for (const e of es) for (const l of e.lines) b[l.akun] = (b[l.akun] || 0) + l.debit - l.kredit;
  return b; // positif = saldo debit
}

// ---------- Stok ----------
export function todayYmd() { return ymd(now()); }

export async function batchesOf(productId: string) {
  const bs = await db.stockBatches.where('productId').equals(productId).toArray();
  return bs.filter((b) => b.qtyPcs > 0).sort((a, b) => (a.ed < b.ed ? -1 : a.ed > b.ed ? 1 : a.createdAt - b.createdAt));
}
export async function stockOf(productId: string, includeExpired = false) {
  const t = todayYmd();
  return (await batchesOf(productId)).filter((b) => includeExpired || b.ed >= t).reduce((s, b) => s + b.qtyPcs, 0);
}

/** Alokasi FEFO: batch ED terdekat dulu, batch kedaluwarsa dilewati (kecuali opname). ed diisi = hanya dari tanggal yang dipilih kasir. */
export async function allocate(productId: string, pcs: number, includeExpired = false, ed?: string) {
  const t = todayYmd();
  const bs = (await batchesOf(productId)).filter((b) => (includeExpired || b.ed >= t) && (!ed || b.ed === ed));
  const alloc: { batchId: string; pcs: number; cost: number; ed: string }[] = [];
  let need = pcs;
  for (const b of bs) {
    if (need <= 0) break;
    const take = Math.min(b.qtyPcs, need);
    alloc.push({ batchId: b.id, pcs: take, cost: b.hargaBeliPerPcs, ed: b.ed });
    need -= take;
  }
  if (need > 0) {
    const p = await db.products.get(productId);
    throw new Error(`Stok ${p?.nama ?? ''} kurang ${need} pcs (${ed ? `kedaluwarsa ${ed}` : 'yang belum kedaluwarsa'}).`);
  }
  return alloc;
}
export async function consume(productId: string, alloc: { batchId: string; pcs: number }[], alasan: string, refType: string, refId: string, actor: Actor) {
  for (const a of alloc) {
    const b = await db.stockBatches.get(a.batchId);
    await put('stockBatches', { ...b, qtyPcs: b.qtyPcs - a.pcs });
    await put('stockMoves', { productId, batchId: a.batchId, deltaPcs: -a.pcs, alasan, refType, refId, userId: actor.id });
  }
}
export async function restore(productId: string, alloc: { batchId: string; pcs: number }[], alasan: string, refType: string, refId: string, actor: Actor) {
  for (const a of alloc) {
    const b = await db.stockBatches.get(a.batchId);
    await put('stockBatches', { ...b, qtyPcs: b.qtyPcs + a.pcs });
    await put('stockMoves', { productId, batchId: a.batchId, deltaPcs: a.pcs, alasan, refType, refId, userId: actor.id });
  }
}
export async function addBatch(productId: string, pcs: number, ed: string, noBatch: string | null, costPerPcs: number, sumber: string, refType: string, refId: string, actor: Actor) {
  const b = await put('stockBatches', { productId, qtyPcs: pcs, qtyAwal: pcs, ed, noBatch: noBatch || null, hargaBeliPerPcs: costPerPcs, sumber });
  await put('stockMoves', { productId, batchId: b.id, deltaPcs: pcs, alasan: sumber, refType, refId, userId: actor.id });
  return b;
}
export const allocCost = (alloc: { pcs: number; cost: number }[]) => alloc.reduce((s, a) => s + a.pcs * a.cost, 0);

// ---------- Penjualan ----------
export async function nextStrukNo() {
  const code = deviceCode();
  const t0 = startOfDay(now());
  const n = await db.sales.where('createdAt').aboveOrEqual(t0).filter((s) => s.deviceId === code).count();
  const d = new Date(now());
  const yymmdd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `${code}-${yymmdd}-${String(n + 1).padStart(3, '0')}`;
}

export type CartLineIn = { productId: string; nama: string; unitNama: string; isiPcs: number; qty: number; hargaSatuan: number; diskonPromo: number; diskonMember: number; promoNama?: string; promoId?: string; ed?: string };

export async function createSale(input: {
  items: CartLineIn[]; memberId?: string | null; memberNama?: string | null; memberTypeNama?: string | null;
  diskonManual: number; metodeBayar: string; dibayar: number; refBayar?: string; actor: Actor; approvedBy?: Actor | null; shiftId?: string | null;
  alasanDiskon?: string; memberCara?: string | null;
}) {
  return tx(async () => {
    // Diskon kasir dan promo khusus harus punya penyetuju. Diperiksa di sini juga, bukan hanya di layar.
    const khusus = (await db.promos.bulkGet([...new Set(input.items.map((i) => i.promoId).filter(Boolean))] as string[])).some((p) => p?.butuhIzin);
    if (input.diskonManual > 0 || khusus) {
      const [me, by, roles] = [await db.users.get(input.actor.id), input.approvedBy ? await db.users.get(input.approvedBy.id) : null, await db.roles.toArray()];
      if (!effectivePerms(me, roles).has('sale.discount') && !(by && canApprove(by, 'sale.discount', roles, todayYmd()))) throw new Error('Diskon ini perlu izin.');
    }
    const saleId = uid();
    const items: any[] = [];
    let subtotal = 0, dPromo = 0, dMember = 0;
    for (const it of input.items) {
      const qtyPcs = it.qty * it.isiPcs;
      const alloc = await allocate(it.productId, qtyPcs, false, it.ed);
      await consume(it.productId, alloc, 'penjualan', 'sale', saleId, input.actor);
      const gross = it.qty * it.hargaSatuan;
      subtotal += gross; dPromo += it.diskonPromo; dMember += it.diskonMember;
      items.push({ ...it, qtyPcs, gross, netSebelumManual: gross - it.diskonPromo - it.diskonMember, modal: Math.round(allocCost(alloc)), batchAlloc: alloc, returnedQty: 0 });
    }
    const before = items.reduce((s, i) => s + i.netSebelumManual, 0);
    const manual = Math.min(Math.round(input.diskonManual || 0), before);
    let sisa = manual;
    items.forEach((i, idx) => {
      const share = idx === items.length - 1 ? sisa : Math.round((manual * i.netSebelumManual) / (before || 1));
      i.diskonManual = share; sisa -= share;
      i.netTotal = i.netSebelumManual - share;
    });
    const total = before - manual;
    if (input.metodeBayar === 'tunai' && input.dibayar < total) throw new Error('Uang dibayar kurang dari total.');
    const modal = items.reduce((s, i) => s + i.modal, 0);
    const sale = stamp({
      id: saleId, noStruk: await nextStrukNo(), kasirId: input.actor.id, kasirNama: input.actor.nama,
      memberId: input.memberId || null, memberNama: input.memberNama || null, memberTypeNama: input.memberTypeNama || null,
      items, subtotal, diskonPromo: dPromo, diskonMember: dMember, diskonManual: manual, total, modal,
      metodeBayar: input.metodeBayar, dibayar: input.metodeBayar === 'tunai' ? input.dibayar : total,
      kembali: input.metodeBayar === 'tunai' ? input.dibayar - total : 0, refBayar: input.refBayar || null,
      status: 'selesai', approvedBy: input.approvedBy?.nama ?? null, cetak: 0,
      alasanDiskon: input.alasanDiskon || null, memberCara: input.memberCara || null,
      // Ada potongan = pembeli wajib menerima struk, supaya potongannya benar-benar sampai ke pembeli.
      strukWajib: dPromo + dMember + manual > 0, shiftId: input.shiftId || null,
    });
    await db.sales.put(sale);
    await postJournal('sale', saleId, `Penjualan ${sale.noStruk}`, [
      { akun: cashAcc(input.metodeBayar), debit: total },
      { akun: ACC.DISKON, debit: dPromo + dMember + manual },
      { akun: ACC.PENJUALAN, kredit: subtotal },
      { akun: ACC.HPP, debit: modal },
      { akun: ACC.PERSEDIAAN, kredit: modal },
    ]);
    await logActivity(input.actor, 'Penjualan', `${sale.noStruk} · ${items.length} item · ${input.metodeBayar} · total ${total}${input.approvedBy ? ` · disetujui ${input.approvedBy.nama}` : ''}`);
    return sale;
  });
}

export async function voidSale(saleId: string, alasan: string, actor: Actor) {
  return tx(async () => {
    const s = await db.sales.get(saleId);
    if (!s || s.status !== 'selesai') throw new Error('Transaksi ini tidak bisa dibatalkan.');
    if (startOfDay(s.createdAt) !== startOfDay(now())) throw new Error('Pembatalan hanya untuk transaksi hari ini. Untuk transaksi lama, pakai retur.');
    if (s.items.some((i: any) => i.returnedQty > 0)) throw new Error('Transaksi ini sudah ada barang yang dikembalikan, jadi tidak bisa dibatalkan.');
    for (const i of s.items) await restore(i.productId, i.batchAlloc, 'void', 'sale', saleId, actor);
    await reverseJournals(saleId, `Void ${s.noStruk}`);
    await put('sales', { ...s, status: 'void', voidBy: actor.nama, voidReason: alasan, voidAt: now() });
    await logActivity(actor, 'Void transaksi', `${s.noStruk} · ${alasan}`);
  });
}

export async function returnSale(saleId: string, lines: { idx: number; qty: number }[], alasan: string, actor: Actor) {
  return tx(async () => {
    const s = await db.sales.get(saleId);
    if (!s || s.status !== 'selesai') throw new Error('Transaksi tidak bisa diretur.');
    const retId = uid();
    let amount = 0, cost = 0;
    const rItems: any[] = [];
    for (const l of lines) {
      if (!l.qty) continue;
      const it = s.items[l.idx];
      if (l.qty > it.qty - it.returnedQty) throw new Error(`Jumlah ${it.nama} yang dikembalikan melebihi yang dibeli.`);
      let pcs = l.qty * it.isiPcs;
      // kembalikan ke batch asal, dari alokasi terakhir
      const done = (it.returnedPcsAlloc || []) as { batchId: string; pcs: number }[];
      const back: { batchId: string; pcs: number; cost: number }[] = [];
      for (const a of [...it.batchAlloc].reverse()) {
        if (pcs <= 0) break;
        const used = done.filter((d) => d.batchId === a.batchId).reduce((x, d) => x + d.pcs, 0);
        const avail = a.pcs - used;
        const take = Math.min(avail, pcs);
        if (take > 0) { back.push({ batchId: a.batchId, pcs: take, cost: a.cost }); pcs -= take; }
      }
      await restore(it.productId, back, 'retur', 'return', retId, actor);
      const amt = Math.round((it.netTotal * l.qty) / it.qty);
      const c = Math.round(allocCost(back));
      amount += amt; cost += c;
      it.returnedQty += l.qty;
      it.returnedPcsAlloc = [...done, ...back.map((b) => ({ batchId: b.batchId, pcs: b.pcs }))];
      rItems.push({ nama: it.nama, unitNama: it.unitNama, qty: l.qty, jumlah: amt });
    }
    if (!rItems.length) throw new Error('Pilih barang yang dikembalikan.');
    await put('sales', s);
    await put('returns', { id: retId, saleId, noStruk: s.noStruk, items: rItems, total: amount, alasan, userId: actor.id, userNama: actor.nama });
    await postJournal('return', retId, `Retur ${s.noStruk}`, [
      { akun: ACC.RETUR, debit: amount }, { akun: ACC.KAS, kredit: amount },
      { akun: ACC.PERSEDIAAN, debit: cost }, { akun: ACC.HPP, kredit: cost },
    ]);
    await logActivity(actor, 'Retur penjualan', `${s.noStruk} · ${rItems.map((r) => `${r.qty} ${r.unitNama} ${r.nama}`).join(', ')} · ${alasan}`);
    return amount;
  });
}

// ---------- Pembelian PBF ----------
const normFaktur = (s: string) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Faktur dengan nomor sama (abaikan spasi, tanda baca, huruf besar kecil) dari distributor yang sama. */
export async function findDuplicateFaktur(supplierId: string, noFaktur: string) {
  const n = normFaktur(noFaktur);
  if (!n || !supplierId) return null;
  return (await db.purchases.where('supplierId').equals(supplierId).toArray()).find((p) => normFaktur(p.noFaktur) === n) || null;
}
/** Satu barang dengan satu tanggal kedaluwarsa. qtyPcs = jumlah pasti dalam pcs; qty boleh pecahan (10 strip 2 pcs = 10,2 strip). */
export type LotIn = { productId: string; nama: string; unitNama: string; isiPcs: number; qty: number; harga: number; ed: string; noBatch?: string; qtyPcs?: number };
export const lotPcs = (i: LotIn) => i.qtyPcs ?? i.qty * i.isiPcs;
export const lotNilai = (i: LotIn) => Math.round((lotPcs(i) / i.isiPcs) * i.harga);
function checkLots(items: LotIn[]) {
  for (const i of items) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(i.ed || '')) throw new Error(`Tanggal kedaluwarsa (ED) ${i.nama} wajib diisi.`);
    if (!Number.isInteger(lotPcs(i)) || lotPcs(i) <= 0) throw new Error(`Isi jumlah ${i.nama}.`);
  }
}
/** Stok yang sudah ada di rak tapi belum tercatat (tanpa faktur). Nilainya masuk sebagai modal pemilik. */
export async function addStock(items: LotIn[], actor: Actor, approvedBy?: Actor | null) {
  return tx(async () => {
    if (!items.length) throw new Error('Pilih barangnya.');
    checkLots(items);
    const id = uid();
    for (const i of items) await addBatch(i.productId, lotPcs(i), i.ed, i.noBatch || null, i.harga / i.isiPcs, 'stok awal', 'stock', id, actor);
    const total = items.reduce((s, i) => s + lotNilai(i), 0);
    await postJournal('stock', id, 'Stok yang sudah ada', [{ akun: ACC.PERSEDIAAN, debit: total }, { akun: ACC.MODAL, kredit: total }]);
    const ok = approvedBy && approvedBy.id !== actor.id ? { disetujuiId: approvedBy.id, disetujuiNama: approvedBy.nama } : {};
    await logActivity(actor, 'Tambah stok tanpa faktur', items.map((i) => `${i.nama} ${lotPcs(i)} pcs, ED ${i.ed}`).join(' · '), ok);
  });
}
export async function createPurchase(input: {
  supplierId: string; noFaktur: string; tglFaktur: string; metode: 'tunai' | 'tempo'; jatuhTempo?: string;
  items: LotIn[]; actor: Actor;
  poId?: string | null; bolehGanda?: boolean;
}) {
  return tx(async () => {
    if (!input.items.length) throw new Error('Faktur belum punya item.');
    const ganda = await findDuplicateFaktur(input.supplierId, input.noFaktur);
    if (ganda && !input.bolehGanda) throw new Error(`Faktur ${input.noFaktur} dari distributor ini sudah pernah dicatat pada ${ganda.tglFaktur}.`);
    if (input.metode === 'tempo' && !input.jatuhTempo) throw new Error('Isi tanggal jatuh tempo.');
    checkLots(input.items);
    const id = uid();
    const total = input.items.reduce((s, i) => s + lotNilai(i), 0);
    // Bandingkan harga beli dengan faktur terakhir untuk barang + satuan yang sama.
    const before = (await db.purchases.toArray()).sort((a, b) => (a.tglFaktur === b.tglFaktur ? a.createdAt - b.createdAt : a.tglFaktur < b.tglFaktur ? -1 : 1));
    const harga: Change[] = [];
    for (const i of input.items) {
      let last: any = null;
      for (const p of before) for (const it of p.items || []) if (it.productId === i.productId && it.unitNama === i.unitNama) last = it;
      const dup = input.items.slice(0, input.items.indexOf(i)).some((x) => x.productId === i.productId && x.unitNama === i.unitNama && x.harga === i.harga);
      if (!dup && last && last.harga !== i.harga) { const c = await logChange(input.actor, 'harga beli', i.productId, `${i.nama} / ${i.unitNama}`, 'hargaBeli', last.harga, i.harga); if (c) harga.push(c); }
    }
    for (const i of input.items) await addBatch(i.productId, lotPcs(i), i.ed, i.noBatch || null, i.harga / i.isiPcs, 'pembelian', 'purchase', id, input.actor);
    const sup = await db.suppliers.get(input.supplierId);
    const p = await put('purchases', {
      id, supplierId: input.supplierId, supplierNama: sup?.nama, noFaktur: input.noFaktur, tglFaktur: input.tglFaktur, items: input.items, total,
      metode: input.metode, jatuhTempo: input.metode === 'tempo' ? input.jatuhTempo : null,
      terbayar: input.metode === 'tunai' ? total : 0, status: input.metode === 'tunai' ? 'lunas' : 'belum', userNama: input.actor.nama,
      poId: input.poId || null, nomorGanda: !!ganda,
    });
    if (input.poId) {
      const po = await db.purchaseOrders.get(input.poId);
      if (po) await put('purchaseOrders', { ...po, status: 'diterima', purchaseId: id, diterimaAt: now(), diterimaOleh: input.actor.nama });
    }
    await postJournal('purchase', id, `Faktur ${input.noFaktur} ${sup?.nama ?? ''}`, [
      { akun: ACC.PERSEDIAAN, debit: total }, { akun: input.metode === 'tunai' ? ACC.LUAR : ACC.UTANG, kredit: total },
    ]);
    await logActivity(input.actor, ganda ? 'Input faktur PBF (nomor ganda)' : 'Input faktur PBF', `${input.noFaktur} · ${sup?.nama} · ${input.metode} · ${total}${harga.length ? ` · ${harga.length} harga beli berubah` : ''}${ganda ? ` · nomor sama dengan faktur tanggal ${ganda.tglFaktur}` : ''}`, { perubahan: harga });
    return p;
  });
}

export async function payPayable(purchaseId: string, jumlah: number, metode: 'tunai' | 'transfer', actor: Actor) {
  return tx(async () => {
    const p = await db.purchases.get(purchaseId);
    const sisa = p.total - p.terbayar;
    if (jumlah <= 0 || jumlah > sisa) throw new Error('Jumlah bayar tidak valid.');
    const pay = await put('payablePayments', { purchaseId, tanggal: ymd(now()), jumlah, metode, userNama: actor.nama });
    const terbayar = p.terbayar + jumlah;
    await put('purchases', { ...p, terbayar, status: terbayar >= p.total ? 'lunas' : 'sebagian' });
    await postJournal('payable', pay.id, `Bayar utang ${p.noFaktur}`, [{ akun: ACC.UTANG, debit: jumlah }, { akun: metode === 'tunai' ? ACC.LUAR : ACC.BANK, kredit: jumlah }]);
    await logActivity(actor, 'Bayar utang PBF', `${p.noFaktur} · ${p.supplierNama} · ${jumlah}`);
  });
}

// ---------- Racikan ----------
export async function recipeEstimate(recipe: any, kali = 1) {
  let modal = 0;
  const lines: any[] = [];
  for (const k of recipe.komponen) {
    const need = k.qtyPcs * kali;
    let cost = 0, ok = true;
    try { cost = allocCost(await allocate(k.productId, need)); } catch { ok = false; const bs = await batchesOf(k.productId); cost = need * (bs[0]?.hargaBeliPerPcs ?? 0); }
    modal += cost;
    lines.push({ ...k, need, cost, ok });
  }
  const hasil = (recipe.hasilPerResep || 1) * kali;
  const modalPerHasil = modal / hasil;
  const hargaDefault = Math.ceil((modalPerHasil * 1.25 + (recipe.biayaRacik || 0)) / 100) * 100;
  return { lines, modal, hasil, modalPerHasil, hargaDefault, cukup: lines.every((l) => l.ok) };
}

export async function produceRecipe(recipeId: string, kali: number, actor: Actor) {
  return tx(async () => {
    const r = await db.recipes.get(recipeId);
    const prodId = uid();
    const used: any[] = [];
    let modal = 0, edMin = '9999-12-31';
    for (const k of r.komponen) {
      const alloc = await allocate(k.productId, k.qtyPcs * kali);
      await consume(k.productId, alloc, 'produksi racikan', 'production', prodId, actor);
      modal += allocCost(alloc);
      for (const a of alloc) if (a.ed < edMin) edMin = a.ed;
      used.push({ productId: k.productId, nama: k.nama, alloc });
    }
    const hasil = (r.hasilPerResep || 1) * kali;
    const batch = await addBatch(r.productId, hasil, edMin, null, modal / hasil, 'produksi', 'production', prodId, actor);
    const pr = await put('productions', { id: prodId, recipeId, productId: r.productId, nama: r.nama, kali, qtyHasil: hasil, modalTotal: Math.round(modal), edHasil: edMin, komponenTerpakai: used, batchId: batch.id, status: 'selesai', userNama: actor.nama });
    await logActivity(actor, 'Produksi racikan', `${r.nama} · ${hasil} hasil · modal ${Math.round(modal)} · ED ${edMin}`);
    return pr;
  });
}

export async function voidProduction(prodId: string, actor: Actor) {
  return tx(async () => {
    const pr = await db.productions.get(prodId);
    const b = await db.stockBatches.get(pr.batchId);
    if (pr.status !== 'selesai' || !b || b.qtyPcs !== pr.qtyHasil) throw new Error('Racikan dari pembuatan ini sudah ada yang terjual, jadi tidak bisa dibatalkan.');
    await put('stockBatches', { ...b, qtyPcs: 0 });
    await put('stockMoves', { productId: pr.productId, batchId: b.id, deltaPcs: -pr.qtyHasil, alasan: 'void produksi', refType: 'production', refId: prodId, userId: actor.id });
    for (const u of pr.komponenTerpakai) await restore(u.productId, u.alloc, 'void produksi', 'production', prodId, actor);
    await put('productions', { ...pr, status: 'void' });
    await logActivity(actor, 'Void produksi racikan', `${pr.nama} · ${pr.qtyHasil} hasil`);
  });
}

// ---------- Stock opname ----------
/**
 * Simpan hasil hitung stok. Toko boleh tetap jualan saat menghitung: kalau sistemSaatHitung diisi,
 * selisih dihitung terhadap stok catatan pada saat barang itu dihitung, lalu stok sekarang disesuaikan sebesar selisih itu.
 * Jadi barang yang terjual di tengah hitungan tidak terbaca sebagai selisih.
 */
export async function saveOpname(items: { productId: string; nama: string; fisikPcs: number; sistemSaatHitung?: number; catatan?: string }[], catatan: string, actor: Actor) {
  return tx(async () => {
    const id = uid();
    const rows: any[] = [];
    let minus = 0, plus = 0;
    for (const it of items) {
      const sekarang = await stockOf(it.productId, true);
      const acuan = typeof it.sistemSaatHitung === 'number' ? it.sistemSaatHitung : sekarang;
      const sel = it.fisikPcs - acuan;
      let nilai = 0;
      if (sel < 0) {
        const take = Math.min(-sel, sekarang);
        if (take > 0) {
          const alloc = await allocate(it.productId, take, true);
          await consume(it.productId, alloc, 'opname', 'opname', id, actor);
          nilai = -allocCost(alloc); minus += -nilai;
        }
      } else if (sel > 0) {
        const bs = await db.stockBatches.where('productId').equals(it.productId).toArray();
        const t = todayYmd();
        const cand = bs.filter((b) => b.ed >= t).sort((a, b) => (a.ed < b.ed ? -1 : 1))[0];
        const last = bs.sort((a, b) => b.createdAt - a.createdAt)[0];
        const cost = cand?.hargaBeliPerPcs ?? last?.hargaBeliPerPcs ?? 0;
        if (cand) await restore(it.productId, [{ batchId: cand.id, pcs: sel }], 'opname', 'opname', id, actor);
        else await addBatch(it.productId, sel, ymd(now() + 365 * 86400000), null, cost, 'opname', 'opname', id, actor);
        nilai = sel * cost; plus += nilai;
      }
      rows.push({ productId: it.productId, nama: it.nama, fisikPcs: it.fisikPcs, sistemPcs: acuan, sistemSaatSimpan: sekarang, selisih: sel, nilai: Math.round(nilai), catatan: it.catatan || '' });
    }
    await put('stockOpnames', { id, tanggal: ymd(now()), items: rows, catatan, userNama: actor.nama });
    await postJournal('opname', id, 'Stock opname', [
      { akun: ACC.SELISIH, debit: minus }, { akun: ACC.PERSEDIAAN, kredit: minus },
      { akun: ACC.PERSEDIAAN, debit: plus }, { akun: ACC.SELISIH, kredit: plus },
    ]);
    await logActivity(actor, 'Stock opname', `${rows.filter((r) => r.selisih !== 0).length} produk selisih dari ${rows.length}`);
  });
}

// ---------- Keuangan opsional ----------
export async function addExpense(e: { kategori: string; jumlah: number; keterangan: string; jenis: 'beban' | 'modal' }, actor: Actor) {
  return tx(async () => {
    const x = await put('expenses', { ...e, tanggal: ymd(now()), userNama: actor.nama });
    if (e.jenis === 'modal') await postJournal('modal', x.id, `Setoran modal: ${e.keterangan}`, [{ akun: ACC.LUAR, debit: e.jumlah }, { akun: ACC.MODAL, kredit: e.jumlah }]);
    else await postJournal('expense', x.id, `${e.kategori}: ${e.keterangan}`, [{ akun: ACC.BEBAN, debit: e.jumlah }, { akun: ACC.LUAR, kredit: e.jumlah }]);
    await logActivity(actor, e.jenis === 'modal' ? 'Catat modal' : 'Catat biaya', `${e.kategori} · ${e.jumlah}`);
  });
}

// ---------- Barcode ----------
export function ean13(base12: string) {
  const s = base12.split('').map(Number).reduce((a, d, i) => a + d * (i % 2 ? 3 : 1), 0);
  return base12 + ((10 - (s % 10)) % 10);
}
export async function newBarcode() {
  for (;;) {
    const code = ean13('200' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0'));
    if (!(await db.productUnits.where('barcode').equals(code).count())) return code;
  }
}

// ---------- Pengaturan ----------
/** Simpan sebagian pengaturan di atas data terbaru, supaya bagian lain tidak ikut berubah. */
export async function saveSettings(patch: Record<string, any>, actor: Actor, bagian: string, label: Record<string, string>) {
  const old = await db.settings.get('main');
  const baru = { ...(old || {}), ...patch, id: 'main' };
  await put('settings', baru);
  const nested = Object.keys(patch).length === 1 && typeof Object.values(patch)[0] === 'object' ? Object.keys(patch)[0] : null;
  await logActivity(actor, 'Ubah pengaturan', bagian, { perubahan: nested ? diff((old as any)?.[nested], patch[nested], label) : diff(old || {}, baru, label) });
}
