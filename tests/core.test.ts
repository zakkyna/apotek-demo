// Aturan bisnis inti di perangkat (tanpa server): setiap aksi harus menjaga stok = mutasi dan jurnal seimbang.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import { checkIntegrity } from '../server/integrity.mjs';

let dbm: any, core: any, seed: any, actor: any;
const snapshot = async () => {
  const rows: Record<string, any[]> = {};
  for (const t of dbm.TABLE_NAMES) rows[t] = await dbm.db[t].toArray();
  return checkIntegrity({ all: (t: string) => rows[t] || [] });
};

beforeAll(async () => {
  dbm = await import('../src/db');
  await dbm.initDb('apotek-core-test');
  seed = await import('../src/seed');
  core = await import('../src/lib/core');
  await seed.seedIfEmpty();
  const u = await dbm.db.users.toCollection().first();
  actor = { id: u.id, nama: u.nama };
});

describe('aturan inti', () => {
  it('data contoh lolos pemeriksaan data', async () => {
    expect((await snapshot()).problems).toEqual([]);
  });
  it('jual lalu void: stok kembali, jurnal tetap seimbang', async () => {
    const b = (await dbm.db.stockBatches.toArray()).find((x: any) => x.qtyPcs > 3 && x.ed >= core.todayYmd());
    const p = await dbm.db.products.get(b.productId);
    const before = await core.stockOf(p.id);
    const sale = await core.createSale({ items: [{ productId: p.id, nama: p.nama, unitNama: 'pcs', isiPcs: 1, qty: 2, hargaSatuan: 500, diskonPromo: 0, diskonMember: 0 }], diskonManual: 0, metodeBayar: 'tunai', dibayar: 1000, actor });
    expect(await core.stockOf(p.id)).toBe(before - 2);
    await core.voidSale(sale.id, 'uji', actor);
    expect(await core.stockOf(p.id)).toBe(before);
    expect((await snapshot()).problems).toEqual([]);
  });
  it('stok kurang ditolak dan tidak meninggalkan data setengah jadi', async () => {
    const p = await dbm.db.products.toCollection().first();
    const nSales = await dbm.db.sales.count();
    const nMoves = await dbm.db.stockMoves.count();
    await expect(core.createSale({ items: [{ productId: p.id, nama: p.nama, unitNama: 'pcs', isiPcs: 1, qty: 1e7, hargaSatuan: 1, diskonPromo: 0, diskonMember: 0 }], diskonManual: 0, metodeBayar: 'tunai', dibayar: 1e8, actor })).rejects.toThrow(/kurang/);
    expect(await dbm.db.sales.count()).toBe(nSales);
    expect(await dbm.db.stockMoves.count()).toBe(nMoves);
  });
  it('uang tunai kurang dari total ditolak', async () => {
    const b = (await dbm.db.stockBatches.toArray()).find((x: any) => x.qtyPcs > 1 && x.ed >= core.todayYmd());
    await expect(core.createSale({ items: [{ productId: b.productId, nama: 'x', unitNama: 'pcs', isiPcs: 1, qty: 1, hargaSatuan: 5000, diskonPromo: 0, diskonMember: 0 }], diskonManual: 0, metodeBayar: 'tunai', dibayar: 100, actor })).rejects.toThrow(/kurang/);
  });
  it('bayar cicilan utang PBF mengurangi sisa utang', async () => {
    const f = (await dbm.db.purchases.toArray()).find((x: any) => x.metode === 'tempo' && x.terbayar < x.total && x.status !== 'void');
    if (!f) return;
    await core.payPayable(f.id, 1000, 'tunai', actor);
    expect((await dbm.db.purchases.get(f.id)).terbayar).toBe(f.terbayar + 1000);
    expect((await snapshot()).problems).toEqual([]);
  });
  it('hitung stok: penjualan saat menghitung tidak dianggap selisih', async () => {
    const b = (await dbm.db.stockBatches.toArray()).find((x: any) => x.qtyPcs > 5 && x.ed >= core.todayYmd());
    const p = await dbm.db.products.get(b.productId);
    const snap = await core.stockOf(p.id, true);
    // Kasir menjual 2 pcs setelah petugas mencatat jumlah di layar hitung, sebelum disimpan.
    await core.createSale({ items: [{ productId: p.id, nama: p.nama, unitNama: 'pcs', isiPcs: 1, qty: 2, hargaSatuan: 500, diskonPromo: 0, diskonMember: 0 }], diskonManual: 0, metodeBayar: 'tunai', dibayar: 1000, actor });
    await core.saveOpname([{ productId: p.id, nama: p.nama, fisikPcs: snap, sistemSaatHitung: snap, catatan: 'uji' }], 'uji hitung', actor);
    const op = (await dbm.db.stockOpnames.toArray()).sort((a: any, b: any) => b.createdAt - a.createdAt)[0];
    expect(op.items[0].selisih).toBe(0);
    expect(op.items[0].sistemSaatSimpan).toBe(snap - 2);
    expect(op.items[0].catatan).toBe('uji');
    expect(await core.stockOf(p.id, true)).toBe(snap - 2);
    expect((await snapshot()).problems).toEqual([]);
  });
});
