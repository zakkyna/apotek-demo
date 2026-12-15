// Hak atas data barang: kasir tidak bisa membuat, mengubah, atau menautkan barcode; kabar kode baru ke pemilik/apoteker.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';

let dbm: any, brg: any, kat: any, cat: any, seed: any;
const RINA = { id: 'u-owner', nama: 'Rina' }, DIMAS = { id: 'u-dimas', nama: 'Dimas' }, SARI = { id: 'u-sari', nama: 'Sari' };
const PESAN = 'Hanya pemilik atau apoteker';
const satu = (id: string, harga = 1000) => [{ id, nama: 'pcs', isiPcs: 1, hargaJual: harga }];

beforeAll(async () => {
  dbm = await import('../src/db'); await dbm.initDb('apotek-hak-test');
  seed = await import('../src/seed'); brg = await import('../src/lib/barang'); kat = await import('../src/lib/kategori'); cat = await import('../src/lib/catatan');
  await seed.seedIfEmpty();
  await dbm.put('users', { id: 'u-harga', nama: 'Hana', username: 'hana', roles: ['kasir'], extraPerms: ['price.change'], revokedPerms: [], isOwner: false, aktif: true });
  await dbm.put('users', { id: 'u-rac', nama: 'Rani', username: 'rani', roles: ['kasir'], extraPerms: ['recipe.manage'], revokedPerms: [], isOwner: false, aktif: true });
  await dbm.put('users', { id: 'u-off', nama: 'Oki', username: 'oki', roles: ['apoteker'], extraPerms: [], revokedPerms: [], isOwner: false, aktif: false });
});

describe('kasir ditolak menulis data barang', () => {
  it('saveProduct (baru dan ubah), linkBarcode, hapus, pulihkan, kategori, racikan', async () => {
    await expect(brg.saveProduct({ nama: 'Barang kasir', tipe: 'obat', golongan: 'Bebas', aktif: true }, satu('k1'), SARI)).rejects.toThrow(PESAN);
    expect(await dbm.db.products.filter((p: any) => p.nama === 'Barang kasir').count()).toBe(0);
    const p = (await dbm.db.products.toArray())[0];
    const us = await dbm.db.productUnits.where('productId').equals(p.id).toArray();
    await expect(brg.saveProduct({ ...p, nama: 'Diganti kasir' }, us, SARI)).rejects.toThrow(PESAN);
    await expect(brg.linkBarcode(us[0].id, '6999000000011', SARI)).rejects.toThrow(PESAN);
    await expect(brg.hapusBarang(p.id, SARI)).rejects.toThrow('Hanya pemilik');
    await expect(brg.pulihkanBarang(p.id, SARI)).rejects.toThrow('Hanya pemilik');
    await expect(kat.tambahKategori('Susu', SARI)).rejects.toThrow('Hanya pemilik');
    await expect(kat.tambahKategori('Susu', DIMAS)).rejects.toThrow('Hanya pemilik');
    const r = { nama: 'Puyer kasir', satuanHasil: 'bungkus', hasilPerResep: 5, biayaRacik: 0, hargaJual: 2000, komponen: [{ productId: p.id, nama: p.nama, unitNama: 'pcs', qty: 1, qtyPcs: 1 }] };
    await expect(brg.saveRacikan(r, SARI)).rejects.toThrow(PESAN);
    await expect(brg.saveRacikan(r, DIMAS)).resolves.toBeTruthy(); // apoteker punya product.manage
    expect((await dbm.db.products.get(p.id)).nama).toBe(p.nama);
  });
  it('akun nonaktif atau tak dikenal ditolak', async () => {
    await expect(brg.saveProduct({ nama: 'X', tipe: 'obat', aktif: true }, satu('k2'), { id: 'u-off', nama: 'Oki' })).rejects.toThrow(PESAN);
    await expect(brg.saveProduct({ nama: 'X', tipe: 'obat', aktif: true }, satu('k3'), { id: 'hantu', nama: 'Hantu' })).rejects.toThrow(PESAN);
  });
});

describe('apoteker dan pemilik boleh', () => {
  it('barang baru oleh apoteker dan pemilik, olehId dari akun yang sedang masuk', async () => {
    dbm.store.set('sessionUser', DIMAS.id);
    const a = await brg.saveProduct({ nama: 'Barang apoteker', tipe: 'obat', golongan: 'Bebas', aktif: true }, satu('a1'), DIMAS);
    expect((await dbm.db.products.get(a.id)).olehId).toBe(DIMAS.id);
    expect((await dbm.db.productUnits.get('a1')).olehId).toBe(DIMAS.id);
    dbm.store.set('sessionUser', RINA.id);
    const b = await brg.saveProduct({ nama: 'Barang pemilik', tipe: 'obat', golongan: 'Bebas', aktif: true }, satu('a2'), RINA);
    expect((await dbm.db.products.get(b.id)).olehId).toBe(RINA.id);
    dbm.store.del('sessionUser');
  });
  it('tanpa akun masuk, olehId yang ada dipertahankan (data contoh milik pemilik)', async () => {
    const p = await dbm.db.products.get('p-anta') || (await dbm.db.products.toArray())[0];
    expect(p.olehId).toBe(RINA.id);
    await dbm.put('products', { ...p, minStok: 77 });
    expect((await dbm.db.products.get(p.id)).olehId).toBe(RINA.id);
  });
  it('barcode dipasang di satuan terkecil walau yang dipilih satuan besar, tanpa pilihan satuan', async () => {
    const b = await brg.saveProduct({ nama: 'Barang dua satuan', tipe: 'obat', golongan: 'Bebas', aktif: true }, [{ id: 's1', nama: 'pcs', isiPcs: 1, hargaJual: 600 }, { id: 's2', nama: 'strip', isiPcs: 10, hargaJual: 5000 }], DIMAS);
    const r = await brg.linkBarcode('s2', '6999000000028', DIMAS);
    expect(r.id).toBe('s1');
    expect((await dbm.db.productUnits.get('s1')).barcode).toBe('6999000000028');
    expect((await dbm.db.productUnits.get('s2')).barcode ?? null).toBeNull();
    expect(b.id).toBeTruthy();
  });
  it('pemilik boleh kategori; apoteker tidak', async () => {
    expect((await kat.tambahKategori('Susu bayi', RINA)).nama).toBe('Susu bayi');
  });
  it('racikan oleh yang punya recipe.manage', async () => {
    const p = (await dbm.db.products.filter((x: any) => x.tipe === 'obat').toArray())[0];
    const r = await brg.saveRacikan({ nama: 'Puyer Rani', satuanHasil: 'bungkus', hasilPerResep: 5, biayaRacik: 0, hargaJual: 2500, komponen: [{ productId: p.id, nama: p.nama, unitNama: 'pcs', qty: 1, qtyPcs: 1 }] }, { id: 'u-rac', nama: 'Rani' });
    expect(r.productId).toBeTruthy();
  });
});

describe('hanya harga jual (price.change tanpa product.manage)', () => {
  it('boleh ubah harga, tidak boleh ubah nama atau satuan', async () => {
    const HANA = { id: 'u-harga', nama: 'Hana' };
    const p = await dbm.db.products.filter((x: any) => x.nama === 'Barang dua satuan').first();
    const us = await dbm.db.productUnits.where('productId').equals(p.id).toArray();
    await expect(brg.saveProduct({ ...p, nama: 'Ganti nama' }, us.map((u: any) => ({ ...u, hargaJual: u.hargaJual + 100 })), HANA)).resolves.toBeTruthy(); // nama diabaikan
    expect((await dbm.db.products.get(p.id)).nama).toBe('Barang dua satuan');
    expect((await dbm.db.productUnits.get('s1')).hargaJual).toBe(700);
    await expect(brg.saveProduct(p, [...us, { id: 'baru', nama: 'box', isiPcs: 100, hargaJual: 1 }], HANA)).rejects.toThrow('harga jual');
    await expect(brg.saveProduct({ nama: 'Baru', tipe: 'obat' }, satu('k9'), HANA)).rejects.toThrow(PESAN);
  });
});

describe('catatan kode belum terdaftar', () => {
  it('kasir mengabari; kode sama yang masih menunggu tidak dobel', async () => {
    const a = await cat.kirimCatatanKode(' 6999000000103 ', SARI);
    const b = await cat.kirimCatatanKode('6999000000103', { id: 'u-andi', nama: 'Andi' });
    expect(b.id).toBe(a.id);
    expect(a).toMatchObject({ jenis: 'kode-baru', kode: '6999000000103', dariId: 'u-sari', dariNama: 'Sari', status: 'baru' });
    expect((await cat.kodeBelumSelesai()).length).toBe(1);
    expect((await dbm.db.activityLogs.toArray()).some((l: any) => l.aksi === 'Kabari kode belum terdaftar')).toBe(true);
  });
  it('kasir tidak bisa menandai selesai; yang berizin bisa', async () => {
    const [n] = await cat.kodeBelumSelesai();
    await expect(cat.selesaikanCatatan(n.id, SARI)).rejects.toThrow(PESAN);
    await cat.selesaikanCatatan(n.id, DIMAS);
    expect((await dbm.db.notes.get(n.id))).toMatchObject({ status: 'selesai', selesaiOlehId: 'u-dimas' });
    // setelah selesai, kode yang sama boleh dikabarkan lagi
    expect((await cat.kirimCatatanKode('6999000000103', SARI)).id).not.toBe(n.id);
  });
  it('selesai otomatis saat barcode didaftarkan lewat linkBarcode', async () => {
    await cat.kirimCatatanKode('6999000000110', SARI);
    await brg.linkBarcode('s1', '6999000000110', DIMAS);
    expect((await cat.kodeBelumSelesai()).some((n: any) => n.kode === '6999000000110')).toBe(false);
  });
  it('selesai otomatis saat barang baru disimpan dengan barcode itu', async () => {
    await cat.kirimCatatanKode('6999000000127', SARI);
    await brg.saveProduct({ nama: 'Barang berkode', tipe: 'obat', golongan: 'Bebas', aktif: true }, [{ id: 'bk', nama: 'pcs', isiPcs: 1, hargaJual: 900, barcode: '6999000000127' }], RINA);
    expect((await cat.kodeBelumSelesai()).some((n: any) => n.kode === '6999000000127')).toBe(false);
    const n = await dbm.db.notes.filter((x: any) => x.kode === '6999000000127').first();
    expect(n).toMatchObject({ status: 'selesai', selesaiOlehId: 'u-owner' });
  });
});
