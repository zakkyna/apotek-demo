import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { join } from 'node:path';
import { D1Store } from '../server/store-d1.mjs';
import { SqliteStore } from '../server/store-sqlite.mjs';
import { MIGRATIONS } from '../server/migrations.mjs';
import { checkIntegrity } from '../server/integrity.mjs';
import { FakeD1 } from './d1-shim.mjs';
import { tempDir, row, quietLog } from './helpers.mjs';

let d1, s;
beforeEach(async () => { d1 = new FakeD1(); s = await D1Store.open(d1); });
afterEach(() => d1.close());

/** Pemeriksaan data memakai store.all yang sinkron: siapkan dulu isinya. */
async function integrity(store) {
  const c = {};
  for (const t of ['journalEntries', 'stockMoves', 'stockBatches', 'sales']) c[t] = await store.all(t);
  return checkIntegrity({ all: (t) => c[t] || [] });
}

describe('D1: migrasi', () => {
  it('semua migrasi diterapkan sekali; membuka ulang tidak mengubah apa pun', async () => {
    expect(s.schemaVersion).toBe(MIGRATIONS.at(-1).v);
    const again = await D1Store.open(d1);
    expect(again.schemaVersion).toBe(s.schemaVersion);
    expect((await d1.prepare('SELECT COUNT(*) AS n FROM schema_migrations').first()).n).toBe(MIGRATIONS.length);
    expect(await s.isEmpty()).toBe(true);
    expect(await s.headSeq()).toBe(0);
  });
});

describe('D1: push dan pull', () => {
  it('nomor urut naik dan pull mengembalikan sejak nomor tertentu', async () => {
    await s.push([{ t: 'products', r: row({ id: 'p1', nama: 'A' }) }, { t: 'products', r: row({ id: 'p2', nama: 'B' }) }], 'AAA');
    const all = await s.pull(0);
    expect(all.rows.map((x) => x.r.id)).toEqual(['p1', 'p2']);
    expect(all.rows.every((x) => x.r.syncStatus === 'synced')).toBe(true);
    expect((await s.pull(all.next)).rows).toHaveLength(0);
    const page = await s.pull(0, 1);
    expect(page.more).toBe(true);
    expect((await s.pull(page.next)).rows.map((x) => x.r.id)).toEqual(['p2']);
  });
  it('perubahan terakhir menang; kiriman lama tidak menimpa', async () => {
    await s.push([{ t: 'products', r: row({ id: 'p1', nama: 'Baru', updatedAt: 2000 }) }], 'AAA');
    const r = await s.push([{ t: 'products', r: row({ id: 'p1', nama: 'Lama', updatedAt: 1000 }) }], 'BBB');
    expect(r).toMatchObject({ accepted: 0, kept: 1 });
    expect((await s.all('products'))[0].nama).toBe('Baru');
  });
  it('baris yang berubah lagi terambil lagi oleh perangkat lain', async () => {
    await s.push([{ t: 'products', r: row({ id: 'p1', nama: 'A', updatedAt: 1000 }) }], 'AAA');
    const seen = (await s.pull(0)).next;
    await s.push([{ t: 'products', r: row({ id: 'p1', nama: 'B', updatedAt: 2000 }) }], 'BBB');
    const next = await s.pull(seen);
    expect(next.rows.map((x) => x.r.nama)).toEqual(['B']);
    expect(next.next).toBeGreaterThan(seen);
  });
  it('sisa stok batch dihitung ulang dari mutasi: dua kasir offline tidak saling menimpa', async () => {
    await s.push([{ t: 'stockBatches', r: row({ id: 'b1', productId: 'p1', qtyPcs: 100 }) }, { t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: 100 }) }], 'AAA');
    await s.push([{ t: 'stockBatches', r: row({ id: 'b1', productId: 'p1', qtyPcs: 90 }) }, { t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: -10 }) }], 'AAA');
    await s.push([{ t: 'stockBatches', r: row({ id: 'b1', productId: 'p1', qtyPcs: 95 }) }, { t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: -5 }) }], 'BBB');
    expect((await s.all('stockBatches'))[0].qtyPcs).toBe(85);
    expect((await integrity(s)).ok).toBe(true);
    // Perangkat yang menarik setelahnya mendapat angka hitungan server, bukan angka kiriman terakhir.
    const pulled = (await s.pull(0)).rows.filter((x) => x.t === 'stockBatches');
    expect(pulled.map((x) => x.r.qtyPcs)).toEqual([85]);
  });
  it('stok minus ditandai lalu tanda hilang setelah dikoreksi', async () => {
    await s.push([{ t: 'stockBatches', r: row({ id: 'b1', productId: 'p1', qtyPcs: 1 }) }, { t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: 1 }) }], 'AAA');
    await s.push([{ t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: -1 }) }], 'AAA');
    await s.push([{ t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: -1 }) }], 'BBB');
    const f = await s.flags();
    expect(f.map((x) => x.kind)).toEqual(['stok-minus']);
    expect(JSON.parse(f[0].detail)).toEqual({ productId: 'p1', qtyPcs: -1 });
    await s.push([{ t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: 1 }) }], 'OWN');
    expect(await s.flags()).toHaveLength(0);
  });
  it('terbayar dan status faktur tempo dihitung dari cicilan; faktur batal tetap batal', async () => {
    await s.push([{ t: 'purchases', r: row({ id: 'f1', metode: 'tempo', total: 1000, terbayar: 0, status: 'belum' }) }], 'AAA');
    await s.push([{ t: 'payablePayments', r: row({ purchaseId: 'f1', jumlah: 400 }) }], 'AAA');
    expect((await s.all('purchases'))[0]).toMatchObject({ terbayar: 400, status: 'sebagian' });
    await s.push([{ t: 'payablePayments', r: row({ purchaseId: 'f1', jumlah: 600 }) }], 'BBB');
    expect((await s.all('purchases'))[0]).toMatchObject({ terbayar: 1000, status: 'lunas' });
    await s.push([{ t: 'purchases', r: row({ id: 'f2', metode: 'tempo', total: 500, status: 'void' }) }, { t: 'payablePayments', r: row({ purchaseId: 'f2', jumlah: 100 }) }], 'AAA');
    expect((await s.all('purchases')).find((p) => p.id === 'f2')).toMatchObject({ terbayar: 100, status: 'void' });
  });
  it('kiriman besar dipecah tetapi tetap satu batch, nomor urut tetap unik dan berurutan', async () => {
    const big = 'x'.repeat(150_000);
    const changes = Array.from({ length: 25 }, (_, i) => ({ t: 'products', r: row({ id: 'p' + i, catatan: big }) }));
    const r = await s.push(changes, 'AAA');
    expect(r.accepted).toBe(25);
    const pulled = (await s.pull(0, 100)).rows;
    expect(pulled).toHaveLength(25);
    const seqs = (await d1.prepare('SELECT seq FROM rows ORDER BY seq').all()).results.map((x) => x.seq);
    expect(new Set(seqs).size).toBe(25);
    expect(r.seq).toBeGreaterThanOrEqual(seqs.at(-1));
  });
  it('kiriman kosong atau tanpa id tidak menyentuh apa pun', async () => {
    expect(await s.push([{ t: 'products', r: { nama: 'tanpa id' } }], 'AAA')).toEqual({ accepted: 0, kept: 0, seq: 0 });
    expect(await s.isEmpty()).toBe(true);
  });
});

describe('D1 sama hasilnya dengan SQLite di server Node', () => {
  let t, sq;
  beforeEach(() => { t = tempDir(); sq = new SqliteStore(join(t.dir, 'apotek.db'), { log: quietLog() }); });
  afterEach(() => { sq.close(); t.cleanup(); });
  it('urutan kiriman yang sama menghasilkan isi tabel yang sama', async () => {
    const steps = [
      [{ t: 'stockBatches', r: row({ id: 'b1', productId: 'p1', qtyPcs: 10 }) }, { t: 'stockMoves', r: row({ id: 'm1', batchId: 'b1', deltaPcs: 10 }) }, { t: 'products', r: row({ id: 'p1', nama: 'A', updatedAt: 5 }) }],
      [{ t: 'stockMoves', r: row({ id: 'm2', batchId: 'b1', deltaPcs: -12 }) }, { t: 'purchases', r: row({ id: 'f1', metode: 'tempo', total: 300 }) }],
      [{ t: 'payablePayments', r: row({ id: 'q1', purchaseId: 'f1', jumlah: 300 }) }, { t: 'products', r: row({ id: 'p1', nama: 'lama', updatedAt: 1 }) }],
      [{ t: 'stockBatches', r: row({ id: 'b1', productId: 'p1', qtyPcs: 999, ed: '2027-01' }) }, { t: 'purchases', r: row({ id: 'f3', metode: 'tunai', total: 50 }) }],
    ];
    const a = [], b = [];
    for (const st of steps) { a.push(sq.push(st, 'DEV')); b.push(await s.push(st, 'DEV')); }
    expect(b.map((x) => [x.accepted, x.kept])).toEqual(a.map((x) => [x.accepted, x.kept]));
    for (const tbl of ['products', 'stockBatches', 'stockMoves', 'purchases', 'payablePayments']) {
      const sort = (xs) => xs.sort((x, y) => x.id.localeCompare(y.id));
      expect(sort(await s.all(tbl))).toEqual(sort(sq.all(tbl)));
    }
    expect((await s.flags()).map((f) => [f.id, f.kind, JSON.parse(f.detail)])).toEqual(sq.flags().map((f) => [f.id, f.kind, JSON.parse(f.detail)]));
    expect((await integrity(s)).problems.map((p) => p.kind)).toEqual(checkIntegrity(sq).problems.map((p) => p.kind));
  });
});

describe('D1: perangkat, log, reset', () => {
  it('perangkat yang dicabut tidak bisa dipakai lagi', async () => {
    await s.addDevice('tok', 'Kasir 1', 'AAA');
    expect((await s.device('tok')).code).toBe('AAA');
    expect(await s.deviceCount()).toBe(1);
    expect(await s.revokeDevice('AAA')).toBe(true);
    expect(await s.device('tok')).toBeNull();
    expect(await s.deviceCount()).toBe(0);
  });
  it('log perangkat disimpan dan dipotong bila terlalu panjang', async () => {
    await s.clientLogMany('AAA', [{ level: 'error', msg: 'x'.repeat(1000), detail: { a: 1 } }]);
    const [l] = await s.clientLogs();
    expect(l.msg).toHaveLength(500);
    expect(JSON.parse(l.detail)).toEqual({ a: 1 });
  });
  it('reset mengosongkan data dan mengganti storeId; nomor urut tidak mundur, perangkat tetap tersambung', async () => {
    await s.meta('storeId', 'lama');
    await s.addDevice('tok', 'Kasir 1', 'AAA');
    await s.push([{ t: 'products', r: row({ id: 'p1' }) }, { t: 'stockBatches', r: row({ id: 'b1', qtyPcs: 0 }) }, { t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: -1 }) }], 'AAA');
    await s.clientLogMany('AAA', [{ level: 'warn', msg: 'x' }]);
    const before = await s.headSeq();
    await s.reset('baru');
    expect(await s.isEmpty()).toBe(true);
    expect(await s.flags()).toHaveLength(0);
    expect(await s.clientLogs()).toHaveLength(0);
    expect(await s.meta('storeId')).toBe('baru');
    expect(await s.headSeq()).toBe(before);
    expect((await s.device('tok')).code).toBe('AAA');
    await s.push([{ t: 'products', r: row({ id: 'p2' }) }], 'AAA');
    expect((await s.pull(0)).rows.map((x) => x.r.id)).toEqual(['p2']);
  });
});
