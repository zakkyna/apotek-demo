// Uji ujung ke ujung: dua perangkat (kode tampilan asli + Dexie di fake-indexeddb) melawan server sungguhan.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createApp } from '../server/app.mjs';
import { checkIntegrity } from '../server/integrity.mjs';
import { tempDir, quietLog } from './helpers.mjs';

type Device = Awaited<ReturnType<typeof device>>;
let base = '', A: any, t: any;

/** Muat ulang semua modul tampilan supaya tiap perangkat punya db, penyimpanan lokal dan sesi sendiri. */
async function device(name: string) {
  vi.resetModules();
  const dbm = await import('../src/db');
  dbm.store.set('apotek.server', base);
  await dbm.initDb('apotek-' + name);
  const boot = await import('../src/sync/bootstrap');
  const engine = await import('../src/sync/engine');
  const core = await import('../src/lib/core');
  const logs = await import('../src/platform/clientLog');
  const perangkat = await import('../src/lib/perangkat');
  return { name, dbm, boot, engine, core, logs, perangkat, get db() { return dbm.db; } };
}

async function sellOne(d: Device, productId: string, nama: string) {
  const kasir = await d.db.users.filter((u: any) => u.aktif !== false).first();
  return d.core.createSale({
    items: [{ productId, nama, unitNama: 'pcs', isiPcs: 1, qty: 1, hargaSatuan: 1000, diskonPromo: 0, diskonMember: 0 }],
    diskonManual: 0, metodeBayar: 'tunai', dibayar: 1000, actor: { id: kasir.id, nama: kasir.nama } as any,
  });
}

beforeAll(async () => {
  t = tempDir();
  A = createApp({ mode: 'cloud', dataDir: t.dir, log: quietLog(), daily: false, pairKey: 'SYNC2345' });
  base = `http://127.0.0.1:${await A.listen(0, '127.0.0.1')}`;
});
afterAll(async () => { await A.close(); t.cleanup(); });

describe('sinkron dua perangkat', () => {
  let d1: Device, d2: Device;

  it('perangkat pertama tersambung, induk kosong diisi data contoh dan terkirim', async () => {
    d1 = await device('kasir1');
    expect((await d1.boot.evaluate()).kind).toBe('pair');
    expect(await d1.boot.pair('SALAH', 'x')).toMatch(/salah/i);
    expect(await d1.boot.pair('SYNC-2345', 'Kasir 1')).toBeNull();
    expect((await d1.boot.evaluate()).kind).toBe('ready');
    expect(await d1.engine.pendingCount()).toBe(0);
    expect(A.store.isEmpty()).toBe(false);
    const r = checkIntegrity(A.store);
    expect(r.problems).toEqual([]);
  });

  it('perangkat kedua menarik data yang sama', async () => {
    d2 = await device('kasir2');
    expect(await d2.boot.pair('SYNC2345', 'Kasir 2')).toBeNull();
    expect((await d2.boot.evaluate()).kind).toBe('ready');
    for (const tbl of ['products', 'stockBatches', 'sales', 'journalEntries', 'users']) {
      expect(await d2.db[tbl].count(), tbl).toBe(A.store.all(tbl).length);
    }
    expect(d2.dbm.deviceCode()).not.toBe(d1.dbm.deviceCode());
  });

  it('kedua perangkat saling terlihat; nama yang diganti dari perangkat lain tidak tertimpa saat perangkatnya dipakai', async () => {
    await d1.perangkat.daftarPerangkat('chrome-windows'); await d1.engine.syncNow();
    await d2.engine.syncNow(); await d2.perangkat.daftarPerangkat('chrome-windows');
    const [c1, c2] = [d1.dbm.deviceCode(), d2.dbm.deviceCode()];
    const [a, b] = (await d1.db.users.toArray()).map((u: any) => ({ id: u.id, nama: u.nama }));
    await d1.core.logActivity(a, 'Masuk'); await d2.core.logActivity(b, 'Masuk');
    await d2.engine.syncNow(); await d1.engine.syncNow();
    const lihat = async () => (await d1.perangkat.daftarPerangkatAkun(a)).map((d: any) => [d.id, d.nama, d.akun.filter((x: any) => x.sedangMasuk).map((x: any) => x.nama)]);
    expect(await lihat()).toEqual([[c1, 'chrome1-windows', [a.nama]], [c2, 'chrome2-windows', [b.nama]]]);
    await d1.perangkat.gantiNamaPerangkat(c2, 'Kasir depan', a);
    await d2.perangkat.daftarPerangkat('chrome-windows'); await d2.core.logActivity(b, 'Keluar');
    await d1.engine.syncNow(); await d2.engine.syncNow(); await d1.engine.syncNow();
    expect((await lihat())[1]).toEqual([c2, 'Kasir depan', []]);
    expect([(await d2.db.devices.get(c2)).nama, d2.dbm.deviceCode()]).toEqual(['Kasir depan', c2]);
  });

  it('keduanya offline menjual dari batch yang sama, setelah online stok di semua tempat cocok', async () => {
    // Pilih batch yang sama-sama terlihat di kedua perangkat, ED masih lama.
    const b = (await d1.db.stockBatches.toArray()).filter((x: any) => x.qtyPcs > 5).sort((x: any, y: any) => (x.ed < y.ed ? -1 : 1))[0];
    const p = await d1.db.products.get(b.productId);
    const before = (await d1.core.stockOf(p.id));
    const s1 = await sellOne(d1, p.id, p.nama);
    const s2 = await sellOne(d2, p.id, p.nama);
    expect(s1.noStruk.split('-')[0]).not.toBe(s2.noStruk.split('-')[0]); // nomor struk tidak bentrok
    expect(await d1.core.stockOf(p.id)).toBe(before - 1);
    // Online lagi: kirim berurutan, lalu masing-masing tarik.
    await d1.engine.syncNow();
    await d2.engine.syncNow();
    await d1.engine.syncNow();
    expect(await d1.core.stockOf(p.id)).toBe(before - 2);
    expect(await d2.core.stockOf(p.id)).toBe(before - 2);
    expect(await d1.engine.pendingCount()).toBe(0);
    expect(await d2.engine.pendingCount()).toBe(0);
    expect(checkIntegrity(A.store).problems).toEqual([]);
    expect(await d2.db.sales.get(s1.id)).toBeTruthy();
  });

  it('perubahan data master: yang terakhir diubah menang', async () => {
    const p = await d1.db.products.toCollection().first();
    await d1.dbm.put('products', { ...p, nama: p.nama + ' (A)' });
    await new Promise((r) => setTimeout(r, 5));
    const p2 = await d2.db.products.get(p.id);
    await d2.dbm.put('products', { ...p2, nama: p.nama + ' (B)' });
    await d1.engine.syncNow(); await d2.engine.syncNow(); await d1.engine.syncNow();
    expect((await d1.db.products.get(p.id)).nama).toBe(p.nama + ' (B)');
    expect((await d2.db.products.get(p.id)).nama).toBe(p.nama + ' (B)');
  });

  it('server mati: penjualan tetap jalan dan menunggu; error tampilan dikirim sebagai log', async () => {
    d1.dbm.store.set('apotek.server', 'http://127.0.0.1:9'); // alamat yang pasti tidak menjawab
    const p = (await d1.db.products.toArray()).find((x: any) => x.tipe !== 'racikan');
    const stock = await d1.core.stockOf(p.id);
    if (stock > 0) await sellOne(d1, p.id, p.nama);
    await d1.engine.syncNow();
    expect(d1.engine.syncState().errorCode).toBe('offline');
    expect(await d1.engine.pendingCount()).toBeGreaterThan(0);
    d1.logs.clientLog('error', 'uji error tampilan', { where: 'test' });
    d1.dbm.store.set('apotek.server', base);
    await d1.engine.syncNow();
    expect(await d1.engine.pendingCount()).toBe(0);
    expect(A.store.clientLogs().some((l: any) => l.msg === 'uji error tampilan')).toBe(true);
    expect(checkIntegrity(A.store).problems).toEqual([]);
  });

  it('perangkat dari toko lain terdeteksi', async () => {
    d2.dbm.store.set('apotek.storeId', 'toko-lain');
    expect((await d2.boot.evaluate()).kind).toBe('mismatch');
  });
});
