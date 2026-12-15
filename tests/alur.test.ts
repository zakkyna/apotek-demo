// Alur baru: banyak tanggal kedaluwarsa, data induk tanpa kembar, stock opname per tanggal, minta izin, racikan, dan scan.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import { checkIntegrity } from '../server/integrity.mjs';
import { normCode, sepertiKode, findUnit, findMember, normPhone } from '../src/lib/scan';
import { rentang, dalam } from '../src/lib/rentang';
import { periodFrom } from '../src/lib/report';

let dbm: any, core: any, seed: any, brg: any, opn: any, izin: any;
const RINA = { id: 'u-owner', nama: 'Rina' }, DIMAS = { id: 'u-dimas', nama: 'Dimas' }, SARI = { id: 'u-sari', nama: 'Sari' };
const masalah = async () => { const rows: Record<string, any[]> = {}; for (const t of dbm.TABLE_NAMES) rows[t] = await dbm.db[t].toArray(); return checkIntegrity({ all: (t: string) => rows[t] || [] }).problems; };
const perEd = async (pid: string) => { const o: Record<string, number> = {}; for (const b of await dbm.db.stockBatches.where('productId').equals(pid).toArray()) if (b.qtyPcs) o[b.ed] = (o[b.ed] || 0) + b.qtyPcs; return o; };
const lot = (p: any, ed: string, qtyPcs: number, harga = 3500) => ({ productId: p.id, nama: p.nama, unitNama: 'strip', isiPcs: 10, qty: qtyPcs / 10, qtyPcs, harga, ed });
const baris = (p: any, unitNama: string, isiPcs: number, qty: number, hargaSatuan: number) => ({ productId: p.id, nama: p.nama, unitNama, isiPcs, qty, hargaSatuan, diskonPromo: 0, diskonMember: 0 });

beforeAll(async () => {
  dbm = await import('../src/db'); await dbm.initDb('apotek-alur-test');
  seed = await import('../src/seed'); core = await import('../src/lib/core'); brg = await import('../src/lib/barang'); opn = await import('../src/lib/opname'); izin = await import('../src/lib/izin');
  await seed.seedIfEmpty();
});

describe('satu barang, banyak tanggal kedaluwarsa', () => {
  let p: any;
  it('terima 30 pcs dan 10 strip 2 pcs dalam satu faktur', async () => {
    p = await brg.saveProduct({ nama: 'Antasida Uji tablet', golongan: 'Bebas', tipe: 'obat', aktif: true }, [{ id: 'u1', nama: 'pcs', isiPcs: 1, hargaJual: 600 }, { id: 'u2', nama: 'strip', isiPcs: 10, hargaJual: 5000 }], RINA);
    const f = await core.createPurchase({ supplierId: 's-mitra', noFaktur: 'UJI-1', tglFaktur: core.todayYmd(), metode: 'tunai', items: [lot(p, '2028-12-20', 30), lot(p, '2027-11-12', 102)], actor: RINA });
    expect(f.total).toBe(3 * 3500 + 35700);
    expect(await perEd(p.id)).toEqual({ '2027-11-12': 102, '2028-12-20': 30 });
    expect(await masalah()).toEqual([]);
  });
  it('kasir mengambil yang lebih dulu kedaluwarsa, lalu pecahan berlanjut ke tanggal berikutnya', async () => {
    const s = await core.createSale({ items: [baris(p, 'strip', 10, 10, 5000), baris(p, 'pcs', 1, 5, 600)], diskonManual: 0, metodeBayar: 'tunai', dibayar: 100000, actor: SARI });
    expect(s.items[0].batchAlloc.map((a: any) => [a.ed, a.pcs])).toEqual([['2027-11-12', 100]]);
    expect(s.items[1].batchAlloc.map((a: any) => [a.ed, a.pcs])).toEqual([['2027-11-12', 2], ['2028-12-20', 3]]);
    await core.voidSale(s.id, 'uji', RINA);
    expect(await perEd(p.id)).toEqual({ '2027-11-12': 102, '2028-12-20': 30 });
  });
  it('tanggal kedaluwarsa wajib dan jumlah harus bulat', async () => {
    await expect(core.addStock([lot(p, '', 10)], RINA)).rejects.toThrow('kedaluwarsa');
    await expect(core.addStock([{ ...lot(p, '2028-01-01', 10), qtyPcs: 1.5 }], RINA)).rejects.toThrow('jumlah');
  });
  it('stok tanpa faktur masuk dengan jurnal seimbang', async () => {
    await core.addStock([lot(p, '2029-01-01', 7)], RINA);
    expect((await perEd(p.id))['2029-01-01']).toBe(7);
    expect(await masalah()).toEqual([]);
  });

  it('stock opname per tanggal: jualan di tengah hitungan bukan selisih, stok berubah hanya setelah disetujui', async () => {
    const o = await opn.startOpname([p.id, 'p-ctm'], 'Uji', SARI);
    await expect(opn.startOpname([p.id], 'Lagi', SARI)).rejects.toThrow('belum selesai');
    await opn.countOpname(o.id, p.id, '2027-11-12', 100, SARI);
    await expect(opn.submitOpname(o.id, SARI)).rejects.toThrow('semua tanggal');
    await opn.countOpname(o.id, p.id, '2028-12-20', 30, SARI);
    await opn.countOpname(o.id, p.id, '2029-01-01', 8, SARI);
    await core.createSale({ items: [baris(p, 'pcs', 1, 5, 600)], diskonManual: 0, metodeBayar: 'tunai', dibayar: 3000, actor: SARI });
    await expect(opn.submitOpname(o.id, SARI)).rejects.toThrow('penyebab');
    await opn.setAlasan(o.id, p.id, 'Hilang');
    await opn.submitOpname(o.id, SARI);
    expect((await perEd(p.id))['2027-11-12']).toBe(97);
    // Barang dengan tanggal baru yang datang sebelum disetujui tidak membuat hitungannya hilang.
    await core.addStock([lot(p, '2029-06-01', 4)], RINA);
    await expect(opn.approveOpname(o.id, SARI)).rejects.toThrow('wewenang');
    const items = await opn.approveOpname(o.id, DIMAS);
    expect(items).toHaveLength(1);
    expect(items[0].eds.map((e: any) => e.selisih)).toEqual([-2, 0, 1]);
    expect(await perEd(p.id)).toEqual({ '2027-11-12': 95, '2028-12-20': 30, '2029-01-01': 8, '2029-06-01': 4 });
    expect(await masalah()).toEqual([]);
  });
  it('penghitung yang juga berwenang tidak bisa menyetujui hitungannya sendiri, dan bisa diminta hitung ulang', async () => {
    const o = await opn.startOpname([p.id], 'Uji 2', DIMAS);
    for (const [ed, n] of Object.entries(await perEd(p.id))) await opn.countOpname(o.id, p.id, ed, n, DIMAS);
    await opn.submitOpname(o.id, DIMAS);
    await expect(opn.approveOpname(o.id, DIMAS)).rejects.toThrow('orang lain');
    await opn.recountOpname(o.id, [p.id], RINA);
    expect((await dbm.db.stockOpnames.get(o.id)).hitungan).toEqual({});
    await opn.cancelOpname(o.id, RINA);
    expect(await opn.opnameAktif()).toBeNull();
  });
});

describe('data induk', () => {
  it('barang yang sama ditolak walau penulisannya beda, termasuk barcode yang sudah dipakai', async () => {
    const u = [{ id: 'x1', nama: 'pcs', isiPcs: 1, hargaJual: 100 }];
    await expect(brg.saveProduct({ nama: 'PARACETAMOL  500mg Tablet', aktif: true }, u, RINA)).rejects.toThrow('sudah ada');
    const bc = (await dbm.db.productUnits.get('p-para-pcs')).barcode;
    await expect(brg.saveProduct({ nama: 'Barang lain', aktif: true }, [{ ...u[0], barcode: bc }], RINA)).rejects.toThrow('sudah dipakai');
  });
  it('dosis berbeda bukan barang yang sama', () => { expect(brg.normNama('Dexamethasone 0,5 mg')).not.toBe(brg.normNama('Dexamethasone 5 mg')); });
});

describe('scan', () => {
  it('barcode data contoh punya angka pemeriksa yang benar, jadi terbaca kamera', async () => {
    for (const u of await dbm.db.productUnits.toArray()) if (u.barcode) expect(core.ean13(u.barcode.slice(0, 12))).toBe(u.barcode);
  });
  it('bentuk kode yang berbeda disamakan', () => {
    expect(normCode('(90)DBL1234567890A1(91)281220(21)ABC123')).toBe('DBL1234567890A1');
    expect(normCode('036000291452')).toBe('0036000291452');
    expect(normCode('(01)08998667100428(17)281220')).toBe('8998667100428');
    expect(normCode(' 8998667 100428 ')).toBe('8998667100428');
    for (const x of ['8998667100428', 'DBL1234567890A1']) expect(sepertiKode(x)).toBe(true);
    for (const x of ['Vitamin D3 1000', 'Paracetamol500', 'amox']) expect(sepertiKode(x)).toBe(false);
  });
  it('barcode kemasan didaftarkan sekali, lalu langsung dikenali; barcode utama tidak tertimpa', async () => {
    const lama = (await dbm.db.productUnits.get('p-para-pcs')).barcode;
    expect(findUnit('8998667100428', await dbm.db.productUnits.toArray())).toBeNull();
    await brg.linkBarcode('p-para-strip', '8998667100428', RINA);
    const us = await dbm.db.productUnits.toArray();
    // Barcode per barang: dipasang di satuan terkecil walau yang dipilih strip.
    expect(findUnit('8998667100428', us).id).toBe('p-para-pcs'); expect(findUnit(lama, us).id).toBe('p-para-pcs');
    await expect(brg.linkBarcode('p-amox-strip', '8998667100428', RINA)).rejects.toThrow('sudah dipakai');
  });
  it('barcode lama per satuan dipindah ke satuan terkecil; scan memasukkan satuan terkecil', async () => {
    await dbm.put('productUnits', { ...(await dbm.db.productUnits.get('p-ctm-pcs')), barcode: null });
    await dbm.put('productUnits', { ...(await dbm.db.productUnits.get('p-ctm-strip')), barcode: '8990000000424' });
    await dbm.put('productUnits', { ...(await dbm.db.productUnits.get('p-ctm-box')), barcode: '8990000000431' });
    expect(await brg.satukanBarcodeLama()).toBeGreaterThan(0);
    const us = await dbm.db.productUnits.where('productId').equals('p-ctm').toArray();
    expect(us.find((u: any) => u.nama === 'pcs').barcode).toBe('8990000000424');
    expect(us.filter((u: any) => u.nama !== 'pcs').every((u: any) => !u.barcode)).toBe(true);
    expect(findUnit('8990000000424', await dbm.db.productUnits.toArray()).id).toBe('p-ctm-pcs');
    expect(findUnit('8990000000431', await dbm.db.productUnits.toArray())).toBeNull();
    expect(await brg.satukanBarcodeLama()).toBe(0);
  });
  it('simpan barang: barcode yang terisi di strip tetap jadi barcode barang di satuan terkecil', async () => {
    const saved = await brg.saveProduct({ nama: 'Uji Barcode Barang', golongan: 'Bebas', aktif: true }, [{ id: 'ub-pcs', nama: 'pcs', isiPcs: 1, hargaJual: 100 }, { id: 'ub-strip', nama: 'strip', isiPcs: 10, hargaJual: 900, barcode: '8990000000998' }], RINA);
    const us = await dbm.db.productUnits.where('productId').equals(saved.id).toArray();
    expect(us.find((u: any) => u.id === 'ub-pcs').barcode).toBe('8990000000998'); expect(us.find((u: any) => u.id === 'ub-strip').barcode).toBeNull();
  });
  it('member hanya ketemu lewat kartu atau nomor lengkap', async () => {
    const ms = await dbm.db.members.toArray();
    expect(findMember('+62 812 1111 0003', ms).nama).toBe('Budi Santoso'); expect(findMember('mbr-bds3r6', ms).nama).toBe('Budi Santoso');
    for (const x of ['Budi', '0812', '1111-0003', '']) expect(findMember(x, ms)).toBeNull();
    expect(normPhone('0812-1111-0003')).toBe(normPhone('628121111 0003'));
  });
});

describe('diskon dan izin', () => {
  const jual = async (extra: any) => { const p = await dbm.db.products.get('p-ibu'); return core.createSale({ items: [baris(p, 'strip', 10, 1, 7000)], diskonManual: 0, metodeBayar: 'tunai', dibayar: 7000, actor: SARI, ...extra }); };
  it('diskon tanpa penyetuju yang berwenang ditolak; yang berdiskon wajib struk', async () => {
    await expect(jual({ diskonManual: 500 })).rejects.toThrow('izin');
    await expect(jual({ diskonManual: 500, approvedBy: { id: 'u-andi', nama: 'Andi' } })).rejects.toThrow('izin');
    await expect(jual({ diskonManual: 500, approvedBy: SARI })).rejects.toThrow('izin');
    expect(await jual({ diskonManual: 500, approvedBy: DIMAS, alasanDiskon: 'Beli banyak' })).toMatchObject({ alasanDiskon: 'Beli banyak', strukWajib: true, approvedBy: 'Dimas' });
    expect((await jual({})).strukWajib).toBe(false);
  });
  it('permintaan disetujui, sekali pakai, dan hanya untuk tindakan yang sama', async () => {
    const r = await izin.askApproval('sale.discount', 'Potongan Rp500', 'K1', SARI);
    expect((await izin.askApproval('sale.discount', 'Potongan Rp500', 'K1', SARI)).id).toBe(r.id);
    await expect(izin.decideRequest(r.id, true, SARI)).rejects.toThrow('sendiri');
    await izin.decideRequest(r.id, true, DIMAS);
    expect(await izin.ambilPersetujuan('sale.discount', 'K2', SARI.id)).toBeNull();
    expect((await izin.ambilPersetujuan('sale.discount', 'K1', SARI.id)).id).toBe('u-dimas');
    expect(await izin.ambilPersetujuan('sale.discount', 'K1', SARI.id)).toBeNull();
  });
  it('wewenang yang lewat tanggalnya tidak berlaku', async () => {
    const d = await dbm.db.users.get('u-dimas');
    await dbm.put('users', { ...d, approveUntil: '2020-01-01' });
    await expect(jual({ diskonManual: 500, approvedBy: DIMAS })).rejects.toThrow('izin');
    expect((await izin.approversOf('sale.discount')).some((u: any) => u.id === 'u-dimas')).toBe(false);
    await dbm.put('users', { ...d, approveUntil: null });
  });
});

describe('racikan', () => {
  it('tambah racikan tidak mengubah stok; menyiapkan memakai bahan; lalu dijual seperti barang biasa', async () => {
    const moves = await dbm.db.stockMoves.count();
    const k = [{ productId: 'p-ibu', nama: 'Ibuprofen', unitNama: 'strip', qty: 1, qtyPcs: 10 }];
    const r = await brg.saveRacikan({ nama: 'Puyer Uji', satuanHasil: 'bungkus', hasilPerResep: 5, biayaRacik: 1000, komponen: k, hargaJual: 2500 }, DIMAS);
    expect(await dbm.db.stockMoves.count()).toBe(moves);
    expect(await core.stockOf(r.productId)).toBe(0);
    const a = await core.stockOf('p-ibu');
    await core.produceRecipe(r.id, 2, DIMAS);
    expect(await core.stockOf('p-ibu')).toBe(a - 20); expect(await core.stockOf(r.productId)).toBe(10);
    const p = await dbm.db.products.get(r.productId);
    const s = await core.createSale({ items: [baris(p, 'bungkus', 1, 3, 2500)], diskonManual: 0, metodeBayar: 'tunai', dibayar: 7500, actor: SARI });
    expect(s.total).toBe(7500); expect(await core.stockOf(r.productId)).toBe(7);
    await expect(brg.saveRacikan({ nama: 'puyer uji', satuanHasil: 'bungkus', hasilPerResep: 1, biayaRacik: 0, komponen: k, hargaJual: 1 }, DIMAS)).rejects.toThrow('sudah ada');
    expect(await masalah()).toEqual([]);
  });
});

describe('rentang tanggal', () => {
  it('pilih tanggal, termasuk yang terbalik, dan pembandingnya sama panjang', () => {
    const r = rentang('atur', Date.now(), '2026-12-10', '2026-12-01');
    expect([r.from, r.to]).toEqual(['2026-12-01', '2026-12-10']);
    expect(dalam('2026-12-10', r)).toBe(true); expect(dalam('2026-12-11', r)).toBe(false);
    expect(periodFrom(r)).toMatchObject({ days: 10, prevFrom: '2026-11-21', prevTo: '2026-11-30' });
  });
});
