// Superadmin: masuk dengan kunci, tidak tampil ke karyawan, dan cadangan bisa dipulihkan utuh.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import { pbkdf2Sync } from 'node:crypto';
import { PERMS, effectivePerms } from '../src/lib/perms';

let dbm: any, sa: any, s: any, izin: any, brg: any;
const garam = '00112233445566778899aabbccddeeff';
const K = { garam, putaran: 1000, hash: pbkdf2Sync('abcd2345efgh6789', Buffer.from(garam, 'hex'), 1000, 32, 'sha256').toString('hex') };
const SA = { id: 'superadmin', nama: 'Superadmin' };

beforeAll(async () => {
  dbm = await import('../src/db'); await dbm.initDb('apotek-super-test');
  sa = await import('../src/lib/superadmin'); s = await import('../src/lib/setup'); izin = await import('../src/lib/izin'); brg = await import('../src/lib/barang');
});

describe('superadmin', () => {
  it('kunci salah ditolak tanpa jejak akun; kunci benar diterima walau ditulis beda', async () => {
    await expect(sa.masukSuper('salah', K)).rejects.toThrow('Kunci salah');
    await expect(sa.masukSuper('', K)).rejects.toThrow('Kunci salah');
    expect(await dbm.db.users.count()).toBe(0);
    expect(await sa.masukSuper('ABCD-2345 efgh-6789', K)).toBe('superadmin');
    const u = await dbm.db.users.get('superadmin');
    expect(effectivePerms(u, []).size).toBe(PERMS.length);
    expect((await dbm.db.activityLogs.toArray()).map((l: any) => l.userNama)).toContain('Superadmin');
  });
  it('masuk sebelum persiapan tidak dianggap pemilik, dan tidak muncul sebagai pemberi izin', async () => {
    const u = await s.simpanPemilik({ nama: 'Bu Wati', pin: '1234' });
    expect(u.id).not.toBe('superadmin');
    expect((await izin.approversOf('stock.adjust')).map((x: any) => x.nama)).toEqual(['Bu Wati']);
  });
  it('cadangan dipulihkan utuh; file yang bukan cadangan ditolak sebelum data disentuh', async () => {
    await brg.saveProduct({ nama: 'Paracetamol', golongan: 'Bebas', tipe: 'obat', aktif: true }, [{ id: 'a', nama: 'pcs', isiPcs: 1, hargaJual: 1000 }], SA);
    const teks = await sa.buatCadangan(SA);
    for (const x of ['bukan json', '{}', '{"app":"apotek","tabel":{"users":[],"settings":[],"asing":[]}}', '{"app":"apotek","tabel":{"users":[{}],"settings":[]}}']) expect(() => sa.bacaCadangan(x)).toThrow();
    await s.mulaiDariAwal();
    expect(await dbm.db.products.count()).toBe(0);
    await sa.pulihkanCadangan(sa.bacaCadangan(teks), SA);
    expect((await dbm.db.products.toArray()).map((p: any) => p.nama)).toEqual(['Paracetamol']);
    expect((await dbm.db.users.toArray()).map((u: any) => u.nama).sort()).toEqual(['Bu Wati', 'Superadmin']);
  });
  it('pemeriksaan data menemukan stok yang tidak cocok', async () => {
    expect((await sa.periksaData()).count).toBe(0);
    await dbm.db.stockBatches.put({ id: 'x', productId: 'p', qtyPcs: 5, ed: '2030-01-01', updatedAt: 1 });
    expect((await sa.periksaData()).problems[0].kind).toBe('stok-tidak-cocok');
  });
});
