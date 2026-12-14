// Persiapan apotek baru dari data kosong, sampai jualan pertama.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import { checkIntegrity } from '../server/integrity.mjs';
import { effectivePerms } from '../src/lib/perms';

let dbm: any, s: any, core: any, laci: any, brg: any;
const set = () => dbm.db.settings.get('main');
const masalah = async () => { const rows: Record<string, any[]> = {}; for (const t of dbm.TABLE_NAMES) rows[t] = await dbm.db[t].toArray(); return checkIntegrity({ all: (t: string) => rows[t] || [] }).problems; };
let BU: any;

beforeAll(async () => {
  dbm = await import('../src/db'); await dbm.initDb('apotek-setup-test');
  s = await import('../src/lib/setup'); core = await import('../src/lib/core'); laci = await import('../src/lib/laci'); brg = await import('../src/lib/barang');
});

describe('persiapan apotek', () => {
  it('akun pemilik: nama dan PIN wajib, lalu data dasar dibuat tanpa barang contoh', async () => {
    await expect(s.simpanPemilik({ nama: ' ', pin: '1234' })).rejects.toThrow('nama');
    await expect(s.simpanPemilik({ nama: 'Bu Wati', pin: '12' })).rejects.toThrow('4 angka');
    expect(await dbm.db.users.count()).toBe(0);
    expect(await set()).toBeUndefined();
    const u = await s.simpanPemilik({ nama: ' Bu  Wati ', pin: '1234' });
    BU = { id: u.id, nama: u.nama };
    expect([u.nama, u.isOwner]).toEqual(['Bu Wati', true]);
    for (const t of ['products', 'suppliers', 'members', 'promos', 'sales', 'cashMoves']) expect(await dbm.db[t].count()).toBe(0);
    expect((await set()).setup.langkah).toBe(2);
  });
  it('kembali ke langkah 1 mengubah akun yang sama, bukan membuat pemilik kedua', async () => {
    await s.simpanPemilik({ nama: 'Bu Wati', pin: '4321' });
    const us = await dbm.db.users.toArray();
    expect(us.map((u: any) => [u.id, u.pin])).toEqual([[BU.id, '4321']]);
  });
  it('karyawan mendapat izin sesuai tugasnya; PIN dan nama tidak boleh kembar', async () => {
    await expect(s.simpanApotek({ namaApotek: '', alamat: '', telepon: '' })).rejects.toThrow('nama apotek');
    await s.simpanApotek({ namaApotek: 'Apotek Wati', alamat: 'Jl. Melati 3', telepon: '' });
    await expect(s.simpanKaryawan({ nama: 'Tono', pin: '4321', peran: 'kasir' }, BU)).rejects.toThrow('sudah dipakai Bu Wati');
    const t = await s.simpanKaryawan({ nama: 'Tono', pin: '1111', peran: 'kasir' }, BU);
    await expect(s.simpanKaryawan({ nama: 'tono', pin: '2222', peran: 'kasir' }, BU)).rejects.toThrow('sudah ada');
    const roles = await dbm.db.roles.toArray();
    expect([...effectivePerms(t, roles)]).toEqual(['sale.create']);
    const t2 = await s.simpanKaryawan({ id: t.id, nama: 'Tono', pin: '1111', peran: 'apoteker' }, BU);
    expect(effectivePerms(t2, roles).has('product.manage')).toBe(true);
    const x = await s.simpanKaryawan({ nama: 'Salah', pin: '9999', peran: 'kasir' }, BU);
    await s.hapusKaryawan(x.id, BU); await s.hapusKaryawan(BU.id, BU);
    expect((await dbm.db.users.toArray()).map((u: any) => u.nama).sort()).toEqual(['Bu Wati', 'Tono']);
  });
  it('uang laci bisa diperbaiki sebelum selesai, dan baru dicatat sekali di akhir', async () => {
    await s.simpanLaci(5000000); await s.simpanLaci(500000);
    expect(await laci.laciSiap()).toBe(false);
    await s.selesaiSetup({ lebarKertas: 80, footerStruk: 'Semoga sehat' }, BU);
    await s.selesaiSetup({ lebarKertas: 58, footerStruk: 'x' }, BU);
    expect(await laci.saldoLaci()).toBe(500000);
    const k = await set();
    expect([k.setup, k.namaApotek, k.lebarKertas, k.footerStruk]).toEqual([undefined, 'Apotek Wati', 80, 'Semoga sehat']);
    await expect(s.simpanLaci(1)).rejects.toThrow('sudah selesai');
  });
  it('barang pertama, stok tanpa faktur, lalu jualan pertama jalan dan pembukuannya cocok', async () => {
    const p = await brg.saveProduct({ nama: 'Paracetamol', golongan: 'Bebas', tipe: 'obat', aktif: true }, [{ id: 'a', nama: 'pcs', isiPcs: 1, hargaJual: 1000 }], BU);
    await core.addStock([{ productId: p.id, nama: p.nama, unitNama: 'pcs', isiPcs: 1, qty: 20, harga: 500, ed: '2030-01-01' }], BU);
    await core.createSale({ items: [{ productId: p.id, nama: p.nama, unitNama: 'pcs', isiPcs: 1, qty: 2, hargaSatuan: 1000, diskonPromo: 0, diskonMember: 0 }], diskonManual: 0, metodeBayar: 'tunai', dibayar: 2000, actor: BU });
    expect(await laci.saldoLaci()).toBe(502000);
    expect(await masalah()).toEqual([]);
  });
  it('data buatan sendiri tidak ikut terbuang; data contoh versi lama dibuang', async () => {
    expect(await s.buangDataContoh()).toBe(false);
    expect(await dbm.db.sales.count()).toBe(1);
    const { mulaiAt, ...lama } = await set();
    await dbm.db.settings.put({ ...lama, seedVersion: 7 });
    expect(await s.buangDataContoh()).toBe(true);
    for (const t of dbm.TABLE_NAMES) expect(await dbm.db[t].count()).toBe(0);
    expect(await s.buangDataContoh()).toBe(false);
  });
  it('laci boleh dilewati', async () => {
    const u = await s.simpanPemilik({ nama: 'Pak Edi', pin: '1234' });
    await s.simpanApotek({ namaApotek: 'Apotek Edi', alamat: '', telepon: '' }); await s.simpanLaci(null);
    await s.selesaiSetup({ lebarKertas: 58, footerStruk: 'ok' }, { id: u.id, nama: u.nama });
    expect(await laci.laciSiap()).toBe(false);
  });
});
