/*
 * Stock opname: mulai sesi, hitung tiap barang per tanggal kedaluwarsa, periksa selisihnya,
 * lalu disetujui. Stok baru berubah setelah disetujui. Toko tetap boleh jualan selama menghitung.
 */
import { db, put, now } from '../db';
import { ymd } from './fmt';
import { canApprove } from './perms';
import { todayYmd } from './core';
import { ACC, tx, consume, restore, addBatch, allocCost, postJournal, logActivity, type Actor } from './core';

export const ALASAN_SELISIH = ['Rusak atau pecah', 'Kedaluwarsa dibuang', 'Hilang', 'Salah catat', 'Barang ketemu'];
/** Catatan lama (sebelum ada sesi) tidak punya status dan dianggap selesai. */
export const opnameSelesai = (o: any) => !o.status || o.status === 'selesai';
export const opnameAktif = async () => (await db.stockOpnames.toArray()).find((o) => o.status === 'berjalan' || o.status === 'menunggu') || null;

export type Baris = { productId: string; nama: string; eds: { ed: string; catatan: number; hitung: number | null; selisih: number | null; nilai: number }[]; lengkap: boolean; mulai: boolean; selisih: number; nilai: number; beda: boolean; alasan: string };

/** Gabungkan hitungan dengan stok tercatat. Selisih memakai stok tercatat pada saat barang itu dihitung. */
export function barisOpname(op: any, products: any[], batches: any[]): Baris[] {
  return (op.productIds as string[]).map((pid) => {
    const h = op.hitungan?.[pid] || {};
    const bs = batches.filter((b) => b.productId === pid);
    // Setelah dikirim, yang dinilai hanya yang dihitung. Barang yang datang sesudahnya tidak ikut.
    const eds = [...new Set([...(op.status === 'berjalan' ? bs.filter((b) => b.qtyPcs > 0).map((b) => b.ed as string) : []), ...Object.keys(h.eds || {})])].sort();
    const cost = (ed: string) => (bs.filter((b) => b.ed === ed).pop() || [...bs].sort((a, b) => a.createdAt - b.createdAt).pop())?.hargaBeliPerPcs || 0;
    const rows = eds.map((ed) => {
      const c = h.eds?.[ed];
      const catatan = c ? c.snap : bs.filter((b) => b.ed === ed).reduce((a, b) => a + b.qtyPcs, 0);
      const selisih = c ? c.pcs - c.snap : null;
      return { ed, catatan, hitung: c ? c.pcs : null, selisih, nilai: Math.round((selisih || 0) * cost(ed)) };
    });
    const nama = products.find((p) => p.id === pid)?.nama || h.nama || '';
    const mulai = rows.some((r) => r.hitung !== null) || !!h.kosong;
    return { productId: pid, nama, eds: rows, mulai, lengkap: mulai && rows.every((r) => r.hitung !== null), selisih: rows.reduce((a, r) => a + (r.selisih || 0), 0), nilai: rows.reduce((a, r) => a + r.nilai, 0), beda: rows.some((r) => !!r.selisih), alasan: h.alasan || '' };
  });
}

export async function startOpname(productIds: string[], cakupan: string, actor: Actor) {
  return tx(async () => {
    if (!productIds.length) throw new Error('Pilih barang yang dihitung');
    if (await opnameAktif()) throw new Error('Masih ada stock opname yang belum selesai');
    const r = await put('stockOpnames', { status: 'berjalan', tanggal: ymd(now()), cakupan, productIds, hitungan: {}, items: [], catatan: '', userId: actor.id, userNama: actor.nama });
    await logActivity(actor, 'Mulai stock opname', `${cakupan} · ${productIds.length} barang`);
    return r;
  });
}

async function ubah(id: string, pid: string, fn: (h: any) => any) {
  const o = await db.stockOpnames.get(id);
  if (!o || o.status !== 'berjalan') throw new Error('Sesi hitung ini sudah dikirim');
  await put('stockOpnames', { ...o, hitungan: { ...o.hitungan, [pid]: fn(o.hitungan?.[pid] || {}) } });
}
/** Catat hitungan satu barang pada satu tanggal kedaluwarsa. pcs null = hapus hitungan. */
export async function countOpname(id: string, pid: string, ed: string, pcs: number | null, actor: Actor) {
  return tx(async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ed)) throw new Error('Isi tanggal kedaluwarsa');
    if (pcs !== null && (!Number.isInteger(pcs) || pcs < 0)) throw new Error('Jumlah tidak valid');
    const snap = (await db.stockBatches.where('productId').equals(pid).toArray()).filter((b) => b.ed === ed).reduce((a, b) => a + b.qtyPcs, 0);
    await ubah(id, pid, (h) => {
      const { [ed]: _lama, ...sisa } = h.eds || {};
      return { ...h, eds: pcs === null ? sisa : { ...sisa, [ed]: { pcs, snap, at: now(), oleh: actor.nama } } };
    });
  });
}
/** Barang yang di catatan maupun di rak memang tidak ada. */
export const markKosong = (id: string, pid: string, kosong: boolean) => tx(() => ubah(id, pid, (h) => ({ ...h, kosong })));
export const setAlasan = (id: string, pid: string, alasan: string) => tx(() => ubah(id, pid, (h) => ({ ...h, alasan })));

export async function submitOpname(id: string, actor: Actor) {
  return tx(async () => {
    const o = await db.stockOpnames.get(id);
    if (!o || o.status !== 'berjalan') throw new Error('Sesi hitung ini sudah dikirim');
    const rows = barisOpname(o, await db.products.toArray(), await db.stockBatches.toArray());
    const separuh = rows.find((r) => r.mulai && !r.lengkap);
    if (separuh) throw new Error(`${separuh.nama} belum dihitung untuk semua tanggal kedaluwarsa`);
    if (!rows.some((r) => r.lengkap)) throw new Error('Belum ada barang yang dihitung');
    const tanpa = rows.find((r) => r.beda && !r.alasan);
    if (tanpa) throw new Error(`Pilih penyebab selisih ${tanpa.nama}`);
    await put('stockOpnames', { ...o, status: 'menunggu', dikirimAt: now(), dikirimOleh: actor.nama, dikirimOlehId: actor.id });
    await logActivity(actor, 'Kirim hasil stock opname', `${rows.filter((r) => r.lengkap).length} barang dihitung, ${rows.filter((r) => r.beda).length} selisih`);
  });
}

/** Kembalikan ke penghitung. Hitungan barang yang ditunjuk dikosongkan supaya dihitung ulang dari awal. */
export async function recountOpname(id: string, pids: string[], actor: Actor) {
  return tx(async () => {
    const o = await db.stockOpnames.get(id);
    if (!o || o.status !== 'menunggu') throw new Error('Sesi ini tidak sedang menunggu persetujuan');
    const hitungan = Object.fromEntries(Object.entries(o.hitungan).filter(([k]) => !pids.includes(k)));
    await put('stockOpnames', { ...o, status: 'berjalan', hitungan, ulang: pids, ulangOleh: actor.nama });
    await logActivity(actor, 'Minta hitung ulang', `${pids.length} barang`);
  });
}
export async function cancelOpname(id: string, actor: Actor) {
  return tx(async () => {
    const o = await db.stockOpnames.get(id);
    if (!o || opnameSelesai(o) || o.status === 'batal') throw new Error('Sesi ini sudah selesai');
    await put('stockOpnames', { ...o, status: 'batal', batalOleh: actor.nama });
    await logActivity(actor, 'Batalkan stock opname', `${o.cakupan} · stok tidak berubah`);
  });
}

/** Setujui: stok tiap tanggal kedaluwarsa disesuaikan sebesar selisihnya, lalu nilainya dicatat. */
export async function approveOpname(id: string, actor: Actor) {
  return tx(async () => {
    const o = await db.stockOpnames.get(id);
    if (!o || o.status !== 'menunggu') throw new Error('Sesi ini tidak sedang menunggu persetujuan');
    const me = await db.users.get(actor.id);
    if (!canApprove(me, 'stock.adjust', await db.roles.toArray(), todayYmd())) throw new Error('Akun ini tidak punya wewenang menyetujui.');
    if (!me.isOwner && o.dikirimOlehId === actor.id) throw new Error('Hitungan sendiri harus disetujui orang lain.');
    const products = await db.products.toArray();
    const rows = barisOpname(o, products, await db.stockBatches.toArray()).filter((r) => r.lengkap);
    let minus = 0, plus = 0;
    const items: any[] = [];
    for (const r of rows) {
      let nilai = 0;
      for (const e of r.eds) {
        if (!e.selisih) continue;
        const bs = (await db.stockBatches.where('productId').equals(r.productId).toArray()).sort((a, b) => a.createdAt - b.createdAt);
        const sama = bs.filter((b) => b.ed === e.ed);
        if (e.selisih < 0) {
          let need = -e.selisih;
          const alloc: { batchId: string; pcs: number; cost: number }[] = [];
          for (const b of sama) { const t = Math.min(need, b.qtyPcs); if (t > 0) { alloc.push({ batchId: b.id, pcs: t, cost: b.hargaBeliPerPcs }); need -= t; } }
          if (alloc.length) await consume(r.productId, alloc, 'opname', 'opname', id, actor);
          const c = allocCost(alloc); minus += c; nilai -= c;
        } else {
          const b = sama[sama.length - 1];
          const cost = (b || bs[bs.length - 1])?.hargaBeliPerPcs || 0;
          if (b) await restore(r.productId, [{ batchId: b.id, pcs: e.selisih }], 'opname', 'opname', id, actor);
          else await addBatch(r.productId, e.selisih, e.ed, null, cost, 'opname', 'opname', id, actor);
          const c = e.selisih * cost; plus += c; nilai += c;
        }
      }
      items.push({ productId: r.productId, nama: r.nama, fisikPcs: r.eds.reduce((a, e) => a + (e.hitung || 0), 0), sistemPcs: r.eds.reduce((a, e) => a + e.catatan, 0), selisih: r.selisih, nilai: Math.round(nilai), catatan: r.beda ? r.alasan : '', eds: r.eds.map((e) => ({ ed: e.ed, sistemPcs: e.catatan, fisikPcs: e.hitung, selisih: e.selisih })) });
    }
    minus = Math.round(minus); plus = Math.round(plus);
    await put('stockOpnames', { ...o, status: 'selesai', items, disetujuiOleh: actor.nama, disetujuiAt: now() });
    await postJournal('opname', id, 'Stock opname', [
      { akun: ACC.SELISIH, debit: minus }, { akun: ACC.PERSEDIAAN, kredit: minus },
      { akun: ACC.PERSEDIAAN, debit: plus }, { akun: ACC.SELISIH, kredit: plus },
    ]);
    await logActivity(actor, 'Setujui stock opname', `${items.length} barang, ${items.filter((i) => i.eds.some((e: any) => e.selisih)).length} disesuaikan`);
    return items;
  });
}
