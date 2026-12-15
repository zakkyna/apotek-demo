// Perangkat kasir yang memaksa menulis data barang: induk menolak, perangkat memakai versi induk dan tidak mengirim ulang.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createApp } from '../server/app.mjs';
import { tempDir, quietLog } from './helpers.mjs';

let base = '', A: any, t: any, d: any;

async function device(name: string) {
  vi.resetModules();
  const dbm = await import('../src/db');
  dbm.store.set('apotek.server', base);
  await dbm.initDb('apotek-' + name);
  const boot = await import('../src/sync/bootstrap');
  const engine = await import('../src/sync/engine');
  const logs = await import('../src/platform/clientLog');
  return { dbm, boot, engine, logs, get db() { return dbm.db; } };
}

beforeAll(async () => {
  t = tempDir();
  A = createApp({ mode: 'cloud', dataDir: t.dir, log: quietLog(), daily: false, pairKey: 'SYNC2345' });
  base = `http://127.0.0.1:${await A.listen(0, '127.0.0.1')}`;
  d = await device('hak');
  expect(await d.boot.pair('SYNC2345', 'Kasir')).toBeNull();
  expect((await d.boot.evaluate()).kind).toBe('ready');
});
afterAll(async () => { await A.close(); t.cleanup(); });

describe('baris barang ditolak induk', () => {
  it('ubahan kasir dikembalikan ke versi induk, barang baru dari kasir dibuang, tidak dikirim ulang', async () => {
    const p = await d.db.products.toCollection().first();
    const asli = A.store.all('products').find((x: any) => x.id === p.id);
    d.dbm.store.set('sessionUser', 'u-sari');
    await d.dbm.put('products', { ...p, nama: 'Dibuat kasir' });
    await d.dbm.put('products', { id: 'p-kasir-baru', sku: 'K-1', nama: 'Barang kasir', tipe: 'obat', aktif: true });
    await d.dbm.put('productUnits', { id: 'u-kasir-baru', productId: 'p-kasir-baru', nama: 'pcs', isiPcs: 1, hargaJual: 1 });
    expect(await d.engine.pendingCount()).toBe(3);
    await d.engine.syncNow();
    expect((await d.db.products.get(p.id)).nama).toBe(asli.nama);
    expect((await d.db.products.get(p.id)).syncStatus).toBe('synced');
    expect(await d.db.products.get('p-kasir-baru')).toBeUndefined();
    expect(await d.db.productUnits.get('u-kasir-baru')).toBeUndefined();
    expect(await d.engine.pendingCount()).toBe(0);
    expect(A.store.all('products').some((x: any) => x.id === 'p-kasir-baru')).toBe(false);
    expect(A.store.all('products').find((x: any) => x.id === p.id).nama).toBe(asli.nama);
    expect(A.store.clientLogs().some((l: any) => l.level === 'warn' && /ditolak induk/.test(l.msg))).toBe(true); // log terkirim ke induk
  });
  it('perubahan pemilik yang sama diterima dan sampai ke induk', async () => {
    const p = await d.db.products.toCollection().first();
    d.dbm.store.set('sessionUser', 'u-owner');
    await d.dbm.put('products', { ...p, nama: 'Dibuat pemilik' });
    await d.engine.syncNow();
    expect(A.store.all('products').find((x: any) => x.id === p.id).nama).toBe('Dibuat pemilik');
    expect(await d.engine.pendingCount()).toBe(0);
  });
});
