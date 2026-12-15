// Kategori barang: pindah data Alkes, tambah/ganti nama/hapus, hak pemilik, catatan aktivitas, dan pengelompokan.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';

let dbm: any, kat: any, brg: any;
const RINA = { id: 'u-owner', nama: 'Rina' }, SARI = { id: 'u-sari', nama: 'Sari' };
const satu = (id: string) => [{ id, nama: 'pcs', isiPcs: 1, hargaJual: 1000 }];
const log = async (aksi: string) => (await dbm.db.activityLogs.toArray()).filter((l: any) => l.aksi === aksi);

beforeAll(async () => {
  dbm = await import('../src/db'); await dbm.initDb('apotek-kategori-test');
  kat = await import('../src/lib/kategori'); brg = await import('../src/lib/barang');
  await dbm.put('users', { id: RINA.id, nama: 'Rina', isOwner: true, aktif: true });
  await dbm.put('users', { id: SARI.id, nama: 'Sari', isOwner: false, aktif: true, roles: ['kasir'] });
});

describe('pindah golongan Alkes lama', () => {
  it('barang Alkes pindah ke kategori Alat kesehatan, barang lain utuh, jalan kedua tidak menulis apa pun', async () => {
    await dbm.put('products', { id: 'a1', sku: 'A1', nama: 'Kasa steril', tipe: 'obat', golongan: 'Alkes', aktif: true });
    await dbm.put('products', { id: 'a2', sku: 'A2', nama: 'Plester', tipe: 'obat', golongan: 'Alkes', aktif: true });
    await dbm.put('products', { id: 'b1', sku: 'B1', nama: 'Paracetamol', tipe: 'obat', golongan: 'Bebas', aktif: true });
    const sebelum = await dbm.db.products.get('b1');
    expect(await kat.pindahkanGolonganLama()).toBe(3); // 2 barang + kategori
    expect((await dbm.db.categories.get(kat.KAT_ALKES)).nama).toBe('Alat kesehatan');
    for (const id of ['a1', 'a2']) expect(await dbm.db.products.get(id)).toMatchObject({ golongan: '', kategoriId: 'kat-alkes' });
    expect(await dbm.db.products.get('b1')).toEqual(sebelum);
    const t = async () => JSON.stringify([await dbm.db.products.toArray(), await dbm.db.categories.toArray()]);
    const s1 = await t();
    expect(await kat.pindahkanGolonganLama()).toBe(0);
    expect(await t()).toBe(s1);
  });
  it('kategori yang sudah dihapus tidak dihidupkan lagi; barang Alkes baru jadi Tanpa kategori', async () => {
    await kat.hapusKategori('kat-alkes', '', RINA);
    await dbm.put('products', { id: 'a3', sku: 'A3', nama: 'Perban', tipe: 'obat', golongan: 'Alkes', aktif: true });
    await kat.pindahkanGolonganLama();
    expect(await dbm.db.products.get('a3')).toMatchObject({ golongan: '', kategoriId: '' });
    expect((await dbm.db.categories.get('kat-alkes')).dihapus).toBe(true);
  });
});

describe('kelola kategori', () => {
  it('tambah, nama ganda ditolak, ganti nama, tercatat di log', async () => {
    const susu = await kat.tambahKategori('  Susu   bayi ', RINA);
    expect(susu).toMatchObject({ nama: 'Susu bayi', syncStatus: 'local' });
    await expect(kat.tambahKategori('susu BAYI', RINA)).rejects.toThrow('sudah ada');
    await expect(kat.tambahKategori('   ', RINA)).rejects.toThrow('Isi nama');
    const vit = await kat.tambahKategori('Vitamin', RINA);
    await expect(kat.ubahNamaKategori(vit.id, 'susu bayi', RINA)).rejects.toThrow('sudah ada');
    await kat.ubahNamaKategori(vit.id, 'Vitamin anak', RINA);
    expect((await dbm.db.categories.get(vit.id)).nama).toBe('Vitamin anak');
    expect((await log('Tambah kategori')).map((l: any) => l.detail).sort()).toEqual(['Susu bayi', 'Vitamin']);
    const [ub] = await log('Ubah kategori');
    expect(ub.perubahan).toEqual([expect.objectContaining({ lama: 'Vitamin', baru: 'Vitamin anak' })]);
  });
  it('bukan pemilik ditolak untuk ketiga fungsi', async () => {
    const [c] = (await dbm.db.categories.toArray()).filter((x: any) => !x.dihapus);
    await expect(kat.tambahKategori('Rahasia', SARI)).rejects.toThrow('pemilik');
    await expect(kat.ubahNamaKategori(c.id, 'Lain', SARI)).rejects.toThrow('pemilik');
    await expect(kat.hapusKategori(c.id, '', SARI)).rejects.toThrow('pemilik');
  });
  it('hapus dengan pengganti memindahkan barang; hapus tanpa pengganti jadi Tanpa kategori', async () => {
    const a = await kat.tambahKategori('Alpha', RINA), b = await kat.tambahKategori('Beta', RINA);
    for (const [id, k] of [['x1', a.id], ['x2', a.id], ['x3', a.id], ['y1', b.id]]) await dbm.put('products', { id, sku: id, nama: 'Barang ' + id, tipe: 'obat', golongan: 'Bebas', kategoriId: k, aktif: true });
    await expect(kat.hapusKategori(a.id, a.id, RINA)).rejects.toThrow('pengganti');
    expect(await kat.hapusKategori(a.id, b.id, RINA)).toBe(3);
    for (const id of ['x1', 'x2', 'x3', 'y1']) expect(await dbm.db.products.get(id)).toMatchObject({ kategoriId: b.id, syncStatus: 'local' });
    expect(await dbm.db.categories.get(a.id)).toMatchObject({ nama: 'Alpha', dihapus: true, syncStatus: 'local' });
    await expect(kat.hapusKategori(a.id, '', RINA)).rejects.toThrow('tidak ditemukan');
    await expect(kat.hapusKategori(b.id, a.id, RINA)).rejects.toThrow('pengganti'); // pengganti sudah dihapus
    expect(await kat.hapusKategori(b.id, '', RINA)).toBe(4);
    for (const id of ['x1', 'y1']) expect((await dbm.db.products.get(id)).kategoriId).toBe('');
    const detail = (await log('Hapus kategori')).map((l: any) => l.detail);
    expect(detail).toContain('Alpha · 3 barang pindah ke Beta');
    expect(detail).toContain('Beta · 4 barang pindah ke Tanpa kategori');
    // nama kategori yang sudah dihapus boleh dipakai lagi
    await expect(kat.tambahKategori('alpha', RINA)).resolves.toMatchObject({ nama: 'alpha' });
  });
});

describe('barang dan kelompok', () => {
  it('saveProduct mencatat perubahan kategori dengan nama, bukan id', async () => {
    const c = await kat.tambahKategori('Perawatan', RINA);
    const p = await brg.saveProduct({ nama: 'Sabun uji', golongan: '', kategoriId: '', tipe: 'obat', aktif: true }, satu('su1'), RINA);
    await brg.saveProduct({ ...p, kategoriId: c.id }, satu('su1'), RINA);
    const l = (await log('Ubah produk')).find((x: any) => x.detail === 'Sabun uji');
    expect(l.perubahan).toEqual([expect.objectContaining({ field: 'kategori', lama: 'Tanpa kategori', baru: 'Perawatan' })]);
    await kat.hapusKategori(c.id, '', RINA);
    await brg.saveProduct({ ...(await dbm.db.products.get(p.id)), golongan: 'Bebas' }, satu('su1'), RINA);
    const l2 = (await log('Ubah produk')).find((x: any) => x.detail === 'Sabun uji' && x.perubahan.some((c: any) => c.field === 'golongan'));
    expect(l2.perubahan).toEqual([expect.objectContaining({ field: 'golongan', lama: 'Bukan obat', baru: 'Bebas' })]);
  });
  it('kelompokBarang: golongan, lalu kategori yang belum dihapus, lalu Lainnya', () => {
    const nama = (id: string) => ({ k1: 'Susu' } as Record<string, string>)[id];
    expect(kat.kelompokBarang({ golongan: 'Keras', kategoriId: 'k1' }, nama)).toBe('Keras');
    expect(kat.kelompokBarang({ golongan: 'Racikan' }, nama)).toBe('Racikan');
    expect(kat.kelompokBarang({ golongan: '', kategoriId: 'k1' }, nama)).toBe('Susu');
    expect(kat.kelompokBarang({ golongan: '', kategoriId: 'hilang' }, nama)).toBe('Lainnya');
    expect(kat.kelompokBarang({}, nama)).toBe('Lainnya');
  });
});
