// Saran belanja, surat pesanan, faktur ganda, dan tanda stok & pembelian.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import { checkIntegrity } from '../server/integrity.mjs';

let dbm: any, core: any, buy: any, sig: any, actor: any;
const snapshot = async () => {
  const rows: Record<string, any[]> = {};
  for (const t of dbm.TABLE_NAMES) rows[t] = await dbm.db[t].toArray();
  return checkIntegrity({ all: (t: string) => rows[t] || [] });
};

beforeAll(async () => {
  dbm = await import('../src/db');
  await dbm.initDb('apotek-buy-test');
  const seed = await import('../src/seed');
  core = await import('../src/lib/core');
  buy = await import('../src/lib/buy');
  sig = await import('../src/lib/signals');
  await seed.seedIfEmpty();
  actor = { id: 'u-owner', nama: 'Rina (Owner)' };
});

describe('saran belanja dan surat pesanan', () => {
  it('saran punya alasan yang bisa dibaca dan jumlah dalam satuan beli', async () => {
    const s = await dbm.db.settings.get('main');
    const rows = await buy.purchaseSuggestions(s);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.kurangPcs).toBeGreaterThan(0);
      expect(r.qty * r.isiPcs).toBeGreaterThanOrEqual(r.kurangPcs);
      expect(r.alasan).toMatch(/pesan \d+ /);
    }
    expect(rows.some((r: any) => r.productId === 'p-rac-a')).toBe(false);
  });
  it('stok yang keburu kedaluwarsa tidak dihitung sebagai stok', async () => {
    const s = await dbm.db.settings.get('main');
    const rows = await buy.purchaseSuggestions({ ...s, belanja: { hariData: 30, hariStok: 60, edBulan: 3 } });
    const dexa = rows.find((r: any) => r.productId === 'p-dexa');
    expect(dexa).toBeTruthy();
    expect(dexa.edDekatPcs).toBeGreaterThan(0);
    expect(dexa.bisaDipakaiPcs).toBe(dexa.stokPcs - dexa.edDekatPcs);
  });
  it('surat pesanan tidak menambah stok; terima barang menambah stok dan menutup SP', async () => {
    const before = await core.stockOf('p-amox');
    const po = await buy.createPurchaseOrder({ supplierId: 's-sehat', actor, items: [{ productId: 'p-amox', nama: 'Amoxicillin 500 mg kapsul', unitNama: 'box', isiPcs: 100, qty: 2, hargaPerkiraan: 86000 }] });
    expect(po.noSP).toMatch(/^SP\/\d{4}\/\d{3}$/);
    expect(await core.stockOf('p-amox')).toBe(before);
    await buy.setPOStatus(po.id, 'dikirim', actor);
    const ed = core.todayYmd().replace(/^(\d{4})/, (y: string) => String(Number(y) + 2));
    const f = await core.createPurchase({ supplierId: 's-sehat', noFaktur: 'SS-UJI-1', tglFaktur: core.todayYmd(), metode: 'tunai', actor, poId: po.id, items: [{ productId: 'p-amox', nama: 'Amoxicillin 500 mg kapsul', unitNama: 'box', isiPcs: 100, qty: 2, harga: 86000, ed }] });
    expect(await core.stockOf('p-amox')).toBe(before + 200);
    const after = await dbm.db.purchaseOrders.get(po.id);
    expect(after.status).toBe('diterima');
    expect(after.purchaseId).toBe(f.id);
    expect((await snapshot()).problems).toEqual([]);
  });
  it('faktur bernomor sama dari distributor yang sama ditolak kecuali dikonfirmasi', async () => {
    const ed = core.todayYmd().replace(/^(\d{4})/, (y: string) => String(Number(y) + 2));
    const item = { productId: 'p-ctm', nama: 'CTM 4 mg tablet', unitNama: 'box', isiPcs: 100, qty: 1, harga: 14000, ed };
    await expect(core.createPurchase({ supplierId: 's-sehat', noFaktur: 'ss uji-1', tglFaktur: core.todayYmd(), metode: 'tunai', actor, items: [item] })).rejects.toThrow(/sudah pernah dicatat/);
    const p = await core.createPurchase({ supplierId: 's-sehat', noFaktur: 'ss uji-1', tglFaktur: core.todayYmd(), metode: 'tunai', actor, items: [item], bolehGanda: true });
    expect(p.nomorGanda).toBe(true);
    const signals = sig.stockSignals({ opnames: await dbm.db.stockOpnames.toArray(), purchases: await dbm.db.purchases.toArray() }, Date.now());
    expect(signals.some((x: any) => x.jenis === 'ganda')).toBe(true);
  });
  it('tanda stok menyebut kurang berulang dan harga beli naik beserta alasannya', async () => {
    const signals = sig.stockSignals({ opnames: await dbm.db.stockOpnames.toArray(), purchases: await dbm.db.purchases.toArray() }, Date.now());
    const vit = signals.find((x: any) => x.jenis === 'opname' && x.judul.startsWith('Vitamin C'));
    expect(vit.judul).toMatch(/2 kali/);
    expect(signals.some((x: any) => x.jenis === 'harga' && /naik/.test(x.judul))).toBe(true);
    for (const x of signals) expect(x.alasan.length).toBeGreaterThan(20);
  });
});
