import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { join } from 'node:path';
import { existsSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { SqliteStore } from '../server/store-sqlite.mjs';
import { migrate, MIGRATIONS } from '../server/migrations.mjs';
import { checkIntegrity } from '../server/integrity.mjs';
import { tempDir, row, quietLog } from './helpers.mjs';

let t, s;
beforeEach(() => { t = tempDir(); s = new SqliteStore(join(t.dir, 'apotek.db'), { log: quietLog() }); });
afterEach(() => { s.close(); t.cleanup(); });

describe('migrasi', () => {
  it('semua migrasi diterapkan sekali, menjalankan ulang tidak mengubah apa pun', () => {
    expect(s.schemaVersion).toBe(MIGRATIONS.at(-1).v);
    expect(migrate(s.db)).toBe(s.schemaVersion);
    const n = s.db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get().n;
    expect(n).toBe(MIGRATIONS.length);
  });
  it('nomor migrasi berurutan dan unik', () => {
    MIGRATIONS.forEach((m, i) => expect(m.v).toBe(i + 1));
  });
  it('database versi lama dinaikkan ke versi terbaru tanpa kehilangan data', () => {
    const f = join(t.dir, 'lama.db');
    const old = new DatabaseSync(f);
    old.exec('CREATE TABLE schema_migrations (v INTEGER PRIMARY KEY, name TEXT, appliedAt INTEGER)');
    old.exec(MIGRATIONS[0].sql);
    old.prepare('INSERT INTO schema_migrations VALUES (1, ?, 0)').run(MIGRATIONS[0].name);
    old.prepare("INSERT INTO rows VALUES ('products', 'p1', '{\"id\":\"p1\"}', 1, 1, 'X')").run();
    old.close();
    const s2 = new SqliteStore(f);
    expect(s2.schemaVersion).toBe(MIGRATIONS.at(-1).v);
    expect(s2.all('products')).toHaveLength(1);
    s2.close();
  });
  it('baris dengan JSON rusak ditolak database', () => {
    expect(() => s.db.prepare("INSERT INTO rows VALUES ('x', 'y', '{rusak', 1, 999, 'X')").run()).toThrow();
  });
});

describe('push dan pull', () => {
  it('nomor urut naik dan pull mengembalikan sejak nomor tertentu', () => {
    s.push([{ t: 'products', r: row({ id: 'p1', nama: 'A' }) }, { t: 'products', r: row({ id: 'p2', nama: 'B' }) }], 'AAA');
    const all = s.pull(0);
    expect(all.rows.map((x) => x.r.id)).toEqual(['p1', 'p2']);
    expect(all.rows.every((x) => x.r.syncStatus === 'synced')).toBe(true);
    expect(s.pull(all.rows.length ? all.next : 0).rows).toHaveLength(0);
    const page = s.pull(0, 1);
    expect(page.more).toBe(true);
    expect(s.pull(page.next).rows.map((x) => x.r.id)).toEqual(['p2']);
  });
  it('perubahan terakhir menang untuk data master; kiriman lama tidak menimpa', () => {
    s.push([{ t: 'products', r: row({ id: 'p1', nama: 'Baru', updatedAt: 2000 }) }], 'AAA');
    const r = s.push([{ t: 'products', r: row({ id: 'p1', nama: 'Lama', updatedAt: 1000 }) }], 'BBB');
    expect(r.kept).toBe(1);
    expect(s.all('products')[0].nama).toBe('Baru');
  });
  it('sisa stok batch dihitung ulang dari mutasi: dua kasir offline tidak saling menimpa', () => {
    s.push([{ t: 'stockBatches', r: row({ id: 'b1', productId: 'p1', qtyPcs: 100 }) }, { t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: 100 }) }], 'AAA');
    // Kasir A dan B sama-sama melihat 100, masing-masing jual dan mengirim batch dengan angkanya sendiri.
    s.push([{ t: 'stockBatches', r: row({ id: 'b1', productId: 'p1', qtyPcs: 90 }) }, { t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: -10 }) }], 'AAA');
    s.push([{ t: 'stockBatches', r: row({ id: 'b1', productId: 'p1', qtyPcs: 95 }) }, { t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: -5 }) }], 'BBB');
    expect(s.all('stockBatches')[0].qtyPcs).toBe(85);
    expect(checkIntegrity(s).ok).toBe(true);
  });
  it('stok minus ditandai lalu tanda hilang setelah dikoreksi', () => {
    s.push([{ t: 'stockBatches', r: row({ id: 'b1', productId: 'p1', qtyPcs: 1 }) }, { t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: 1 }) }], 'AAA');
    s.push([{ t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: -1 }) }], 'AAA');
    s.push([{ t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: -1 }) }], 'BBB');
    expect(s.flags().map((f) => f.kind)).toContain('stok-minus');
    s.push([{ t: 'stockMoves', r: row({ batchId: 'b1', deltaPcs: 1 }) }], 'OWN');
    expect(s.flags()).toHaveLength(0);
  });
  it('terbayar dan status faktur tempo dihitung dari cicilan', () => {
    s.push([{ t: 'purchases', r: row({ id: 'f1', metode: 'tempo', total: 1000, terbayar: 0, status: 'belum' }) }], 'AAA');
    s.push([{ t: 'payablePayments', r: row({ purchaseId: 'f1', jumlah: 400 }) }], 'AAA');
    expect(s.all('purchases')[0]).toMatchObject({ terbayar: 400, status: 'sebagian' });
    s.push([{ t: 'payablePayments', r: row({ purchaseId: 'f1', jumlah: 600 }) }], 'BBB');
    expect(s.all('purchases')[0]).toMatchObject({ terbayar: 1000, status: 'lunas' });
  });
  it('kiriman gagal di tengah dibatalkan seluruhnya', () => {
    s.push([{ t: 'products', r: row({ id: 'p1' }) }], 'AAA');
    const before = s.headSeq();
    const bad = { id: 'x', updatedAt: Date.now(), toJSON() { throw new Error('boom'); } };
    expect(() => s.push([{ t: 'products', r: row({ id: 'p2' }) }, { t: 'products', r: bad }], 'AAA')).toThrow();
    expect(s.all('products').map((p) => p.id)).toEqual(['p1']);
    expect(s.headSeq()).toBe(before);
  });
});

describe('perangkat, log, backup', () => {
  it('perangkat yang dicabut tidak bisa dipakai lagi', () => {
    s.addDevice('tok', 'Kasir 1', 'AAA');
    expect(s.device('tok').code).toBe('AAA');
    expect(s.revokeDevice('AAA')).toBe(true);
    expect(s.device('tok')).toBeUndefined();
    expect(s.deviceCount()).toBe(0);
  });
  it('log perangkat disimpan dan dipotong bila terlalu panjang', () => {
    s.clientLog('AAA', 'error', 'x'.repeat(1000), { a: 1 });
    const [l] = s.clientLogs();
    expect(l.msg).toHaveLength(500);
    expect(JSON.parse(l.detail)).toEqual({ a: 1 });
  });
  it('backup harian bisa dibuka dan isinya sama', () => {
    s.push([{ t: 'products', r: row({ id: 'p1' }) }], 'AAA');
    const f = s.dailyBackup(join(t.dir, 'backup'), 2);
    expect(existsSync(f)).toBe(true);
    const b = new SqliteStore(f);
    expect(b.all('products')).toHaveLength(1);
    b.close();
    expect(readdirSync(join(t.dir, 'backup'))).toHaveLength(1);
  });
});

describe('pemeriksaan data', () => {
  it('menemukan jurnal tidak seimbang, stok tidak cocok, mutasi tanpa batch, penjualan tanpa jurnal', () => {
    const put = (tbl, r) => s.q.put.run(tbl, r.id, JSON.stringify(r), r.updatedAt, s.nextSeq(), 'X');
    put('journalEntries', row({ id: 'j1', refId: 'zz', lines: [{ akun: 'kas', debit: 100 }, { akun: 'jual', kredit: 90 }] }));
    put('stockBatches', row({ id: 'b1', qtyPcs: 5 }));
    put('stockMoves', row({ batchId: 'hilang', deltaPcs: 1 }));
    put('sales', row({ id: 's1', status: 'selesai', noStruk: 'AAA-1' }));
    const kinds = checkIntegrity(s).problems.map((p) => p.kind).sort();
    expect(kinds).toEqual(['jurnal-tidak-seimbang', 'mutasi-tanpa-batch', 'neraca-tidak-seimbang', 'penjualan-tanpa-jurnal', 'stok-tidak-cocok']);
  });
});
