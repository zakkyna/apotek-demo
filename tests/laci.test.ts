// Uang laci satu angka, absensi, hapus barang, dan pilihan tanggal kedaluwarsa di kasir. Pengaturan disimpan per bagian.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import { checkIntegrity } from '../server/integrity.mjs';
import { akhirKerja } from '../src/lib/absen';
import { receiptLines } from '../src/lib/printer';
import { plFromBalances } from '../src/lib/report';

let dbm: any, core: any, laci: any, absen: any, brg: any, izin: any;
const kasir = { id: 'u-tes-kasir', nama: 'Kasir Tes' }, RINA = { id: 'u-owner', nama: 'Rina' }, SARI = { id: 'u-sari', nama: 'Sari' }, DIMAS = { id: 'u-dimas', nama: 'Dimas' };
const pl = async () => plFromBalances(await core.balances());
const masalah = async () => { const rows: Record<string, any[]> = {}; for (const t of dbm.TABLE_NAMES) rows[t] = await dbm.db[t].toArray(); return checkIntegrity({ all: (t: string) => rows[t] || [] }).problems; };
const jual = (metodeBayar = 'tunai') => core.createSale({ items: [{ productId: 'p-para', nama: 'Paracetamol', unitNama: 'strip', isiPcs: 10, qty: 1, hargaSatuan: 8000, diskonPromo: 0, diskonMember: 0 }], diskonManual: 0, metodeBayar, dibayar: 8000, actor: SARI });
const jeda = () => new Promise((r) => setTimeout(r, 3));

beforeAll(async () => {
  dbm = await import('../src/db');
  await dbm.initDb('apotek-laci-test');
  const seed = await import('../src/seed');
  core = await import('../src/lib/core'); laci = await import('../src/lib/laci'); absen = await import('../src/lib/absen'); brg = await import('../src/lib/barang'); izin = await import('../src/lib/izin');
  await seed.seedIfEmpty();
});

describe('uang laci', () => {
  it('data contoh: isi awal sekali, catatan jurnal tetap cocok', async () => {
    expect(await laci.laciSiap()).toBe(true);
    await expect(laci.isiLaci(1000, RINA)).rejects.toThrow('sudah pernah');
    expect(await laci.saldoLaci()).toBeGreaterThanOrEqual(300000);
    expect(await masalah()).toEqual([]);
  });
  it('naik hanya dari jualan tunai; batal dan barang kembali menurunkannya lagi; belanja tunai tidak menyentuh laci', async () => {
    const a = await laci.saldoLaci();
    const s = await jual(); expect(await laci.saldoLaci()).toBe(a + 8000);
    await jual('qris_mandiri'); expect(await laci.saldoLaci()).toBe(a + 8000);
    await core.voidSale(s.id, 'uji', RINA); expect(await laci.saldoLaci()).toBe(a);
    const s2 = await jual(); await core.returnSale(s2.id, [{ idx: 0, qty: 1 }], 'uji', RINA); expect(await laci.saldoLaci()).toBe(a);
    await core.addExpense({ jenis: 'beban', kategori: 'Air', jumlah: 5000, keterangan: '' }, RINA); expect(await laci.saldoLaci()).toBe(a);
  });
  it('kasir tidak bisa tambah atau ambil tanpa penyetuju yang berwenang', async () => {
    await expect(laci.gerakLaci({ jenis: 'ambil', jumlah: 1000 }, SARI)).rejects.toThrow('disetujui');
    await expect(laci.gerakLaci({ jenis: 'ambil', jumlah: 1000 }, SARI, SARI)).rejects.toThrow('disetujui');
    await expect(laci.gerakLaci({ jenis: 'ambil', jumlah: 1000 }, SARI, DIMAS)).rejects.toThrow('disetujui');
    await expect(laci.gerakLaci({ jenis: 'ambil', jumlah: 999999999 }, RINA)).rejects.toThrow('tidak sebanyak');
    await expect(laci.gerakLaci({ jenis: 'tambah', jumlah: 0 }, RINA)).rejects.toThrow('jumlah');
  });
  it('permintaan kasir langsung tercatat sekali saat disetujui, lengkap dengan penyetujunya', async () => {
    const a = await laci.saldoLaci();
    const r = await izin.askApproval('cash.move', 'Ambil uang Rp20.000', 'laci|ambil|20000|galon', SARI, { laci: { jenis: 'ambil', jumlah: 20000, catatan: 'galon' } });
    await expect(izin.decideRequest(r.id, true, DIMAS)).rejects.toThrow('wewenang');
    await izin.decideRequest(r.id, true, RINA);
    await expect(izin.decideRequest(r.id, true, RINA)).rejects.toThrow('tidak berlaku');
    expect(await izin.ambilPersetujuan('cash.move', 'laci|ambil|20000|galon', 'u-sari')).toBeNull();
    expect(await laci.saldoLaci()).toBe(a - 20000);
    const m = (await dbm.db.cashMoves.toArray()).filter((x: any) => x.catatan === 'galon');
    expect(m).toHaveLength(1); expect(m[0]).toMatchObject({ userNama: 'Sari', disetujuiNama: 'Rina', jumlah: 20000, biaya: false });
  });
  it('permintaan yang gagal dicatat tetap menunggu, tidak jadi disetujui', async () => {
    const r = await izin.askApproval('cash.move', 'x', 'laci|besar', SARI, { laci: { jenis: 'ambil', jumlah: 999999999 } });
    await expect(izin.decideRequest(r.id, true, RINA)).rejects.toThrow('tidak sebanyak');
    expect((await dbm.db.requests.get(r.id)).status).toBe('menunggu');
    await izin.decideRequest(r.id, false, RINA);
  });
  it('tanda biaya toko mengurangi untung saja, omzet dan isi laci tetap; hanya pemilik', async () => {
    const m = (await dbm.db.cashMoves.toArray()).find((x: any) => x.catatan === 'galon');
    const a = await pl(), s = await laci.saldoLaci();
    await expect(laci.tandaiBiaya(m.id, true, SARI)).rejects.toThrow('pemilik');
    await laci.tandaiBiaya(m.id, true, RINA); await laci.tandaiBiaya(m.id, true, RINA);
    const b = await pl();
    expect([b.laba, b.bersih, await laci.saldoLaci()]).toEqual([a.laba - 20000, a.bersih, s]);
    await laci.tandaiBiaya(m.id, false, RINA);
    expect((await pl()).laba).toBe(a.laba);
    await laci.gerakLaci({ jenis: 'tambah', jumlah: 7000 }, RINA);
    expect(await pl()).toEqual(a);
    expect(await masalah()).toEqual([]);
  });
  it('hitung: pas, kurang, lebih; angka berikutnya berlanjut dari uang yang dihitung', async () => {
    const a = await laci.saldoLaci(); await jeda();
    expect((await laci.hitungLaci(a, 'tutup', SARI)).selisih).toBe(0); await jeda();
    const k = await laci.hitungLaci(a - 5000, 'tutup', SARI);
    expect([k.selisih, laci.hasilHitung(k.selisih), await laci.saldoLaci()]).toEqual([-5000, 'Kurang Rp5.000', a - 5000]); await jeda();
    const l = await laci.hitungLaci(a, 'mendadak', SARI);
    expect([laci.hasilHitung(l.selisih), laci.hasilHitung(0)]).toEqual(['Lebih Rp5.000', 'Pas']);
    await jual(); expect(await laci.saldoLaci()).toBe(a + 8000);
  });
  it('salah ketik: hitung ulang dibandingkan dengan angka yang seharusnya, bukan dengan salah ketiknya', async () => {
    const a = await laci.saldoLaci(); await jeda();
    const x = await laci.hitungLaci(50, 'tutup', SARI); await jeda();
    await expect(laci.hitungLaci(a, 'tutup', DIMAS, x.id)).rejects.toThrow('diulang');
    const y = await laci.hitungLaci(a, 'tutup', SARI, x.id);
    expect([y.seharusnya, y.selisih, await laci.saldoLaci()]).toEqual([a, 0, a]);
    expect((await dbm.db.cashMoves.get(x.id)).diulang).toBe(true);
    expect(await masalah()).toEqual([]);
  });
  it('laci bersama: yang pulang duluan tidak menghitung; selisih atas nama semua pemegang sejak hitungan terakhir', async () => {
    for (const s of await dbm.db.shifts.where('status').equals('buka').toArray()) await absen.selesaiKerja(s.kasirId);
    const ANDI = { id: 'u-andi', nama: 'Andi' }; await jeda();
    await laci.hitungLaci(await laci.saldoLaci(), 'mendadak', SARI); await jeda();
    await absen.mulaiKerja(SARI); await absen.mulaiKerja(ANDI); await jeda();
    expect([await laci.rekanDiLaci('u-sari'), await laci.rekanDiLaci('u-andi')]).toEqual([['Andi'], ['Sari']]);
    await absen.selesaiKerja('u-sari'); await jeda();
    expect(await laci.rekanDiLaci('u-andi')).toEqual([]);
    const a = await laci.saldoLaci(), m = await laci.hitungLaci(a - 2000, 'tutup', ANDI);
    expect([[...m.kasir].sort(), m.selisih, await laci.saldoLaci()]).toEqual([['Andi', 'Sari'], -2000, a - 2000]); await jeda();
    await absen.selesaiKerja('u-andi'); await jeda(); await laci.hitungLaci(a, 'mendadak', RINA); await jeda();
    expect((await laci.hitungLaci(a, 'mendadak', RINA)).kasir).toEqual([]);
  });
  it('hitung mendadak muncul sampai ada yang menghitung', async () => {
    await expect(laci.mintaHitung(SARI)).rejects.toThrow('pemilik');
    await laci.mintaHitung(RINA); await laci.mintaHitung(RINA);
    expect((await laci.statusLaci()).ingat).toBe('minta'); await jeda();
    await laci.hitungLaci(await laci.saldoLaci(), 'mendadak', SARI);
    expect((await laci.statusLaci()).minta).toBeNull();
  });
  it('pengingat muncul bila jualan tunai kemarin belum dihitung, tidak di hari yang sama', async () => {
    const t = Date.now(); await jeda();
    expect((await laci.statusLaci()).ingat).toBeNull();
    await jual(); expect((await laci.statusLaci()).ingat).toBeNull();
    dbm.setClock(t + 86400000); expect((await laci.statusLaci()).ingat).toBe('kemarin'); dbm.setClock(null);
  });
});

describe('absensi', () => {
  const jk = { jamKerja: [{ mulai: '07:00', selesai: '14:00' }, { mulai: '14:00', selesai: '21:00' }] };
  const j = (h: number, m = 0) => new Date(2026, 11, 10, h, m).getTime();
  it('jam selesai mengikuti jadwal yang paling dekat dengan jam mulai', () => {
    expect(akhirKerja(j(6, 50), jk)).toBe(j(14)); expect(akhirKerja(j(13, 50), jk)).toBe(j(21)); expect(akhirKerja(j(14, 5), jk)).toBe(j(21));
    expect(akhirKerja(j(22), jk)).toBe(j(23, 59)); expect(akhirKerja(j(8), {})).toBe(j(23, 59));
  });
  it('satu orang satu catatan berjalan; mengakhiri kerja tidak mengubah uang laci', async () => {
    const a = await laci.saldoLaci();
    const s = await absen.mulaiKerja(kasir); expect((await absen.mulaiKerja(kasir)).id).toBe(s.id);
    const r = await absen.selesaiKerja(kasir.id);
    expect([r.status, r.otomatis, await absen.selesaiKerja(kasir.id), await laci.saldoLaci()]).toEqual(['tutup', null, null, a]);
  });
  it('yang lembur tidak diputus; yang lupa ditutup besoknya dengan jam selesai di jadwal, bukan jam aplikasi dibuka', async () => {
    dbm.setClock(j(7, 5)); const s = await absen.mulaiKerja(kasir);
    dbm.setClock(j(19)); await absen.tutupLewatJam(jk); expect((await dbm.db.shifts.get(s.id)).status).toBe('buka');
    dbm.setClock(j(13) + 86400000); await absen.tutupLewatJam(jk); dbm.setClock(null);
    expect(await dbm.db.shifts.get(s.id)).toMatchObject({ status: 'tutup', tutupAt: j(14), otomatis: 'jam' });
  });
});

describe('hapus barang', () => {
  const baru = (nama: string) => brg.saveProduct({ nama, golongan: 'Bebas', tipe: 'obat', aktif: true }, [{ id: 'sat-' + nama, nama: 'pcs', isiPcs: 1, hargaJual: 500, barcode: '' }], RINA);
  it('tanpa riwayat hilang permanen dan namanya bisa dipakai lagi; hanya pemilik; tercatat', async () => {
    const p = await baru('Barang Salah Ketik');
    await expect(brg.hapusBarang(p.id, SARI)).rejects.toThrow('pemilik');
    expect(await brg.hapusBarang(p.id, RINA)).toBe('dihapus');
    expect([await dbm.db.products.get(p.id), await dbm.db.productUnits.where('productId').equals(p.id).count()]).toEqual([undefined, 0]);
    expect((await dbm.db.activityLogs.toArray()).some((l: any) => l.aksi === 'Hapus barang permanen' && l.detail === 'Barang Salah Ketik' && l.userId === 'u-owner')).toBe(true);
    await baru('Barang Salah Ketik');
  });
  it('punya riwayat diarsipkan: jualan dan stok lama tetap, lalu bisa dipulihkan', async () => {
    const jualan = async () => JSON.stringify((await dbm.db.sales.toArray()).map((s: any) => [s.id, s.total]));
    const [sebelum, stok, saldo] = [await jualan(), await core.stockOf('p-anta', true), JSON.stringify(await core.balances())];
    expect(stok).toBeGreaterThan(0);
    expect(await brg.hapusBarang('p-anta', RINA)).toBe('diarsipkan');
    expect((await dbm.db.products.get('p-anta')).aktif).toBe(false);
    expect([await jualan(), await core.stockOf('p-anta', true), JSON.stringify(await core.balances())]).toEqual([sebelum, stok, saldo]);
    await expect(baru('Antasida DOEN tablet')).rejects.toThrow('diarsipkan');
    await expect(brg.pulihkanBarang('p-anta', SARI)).rejects.toThrow('pemilik');
    await brg.pulihkanBarang('p-anta', RINA);
    expect((await dbm.db.products.get('p-anta')).aktif).toBe(true);
  });
});

describe('tanggal kedaluwarsa dipilih kasir', () => {
  const baris = (ed: string, qty: number) => ({ productId: 'p-anta', nama: 'Antasida', unitNama: 'strip', isiPcs: 10, qty, hargaSatuan: 5000, diskonPromo: 0, diskonMember: 0, ed });
  it('stok diambil dari tanggal yang dipilih walau ada yang lebih dekat, dan tercetak di struk', async () => {
    const s = await core.createSale({ items: [baris('2028-12-20', 2)], diskonManual: 0, metodeBayar: 'tunai', dibayar: 10000, actor: SARI });
    expect(s.items[0].batchAlloc.map((a: any) => [a.ed, a.pcs])).toEqual([['2028-12-20', 20]]);
    expect(receiptLines(s, {}).lines.some((l) => l.t.includes('Kedaluwarsa 20 Des 2028'))).toBe(true);
  });
  it('tidak diam-diam mengambil dari tanggal lain bila yang dipilih kurang', async () => {
    await expect(core.createSale({ items: [baris('2028-12-20', 2)], diskonManual: 0, metodeBayar: 'tunai', dibayar: 10000, actor: SARI })).rejects.toThrow('kurang 10');
  });
});

describe('simpan pengaturan', () => {
  it('hanya mengubah bagian yang disimpan dan tidak membuat catatan baru', async () => {
    const before = await dbm.db.settings.get('main');
    await core.saveSettings({ alamat: 'Jl. Baru 1' }, kasir, 'data apotek', { alamat: 'Alamat' });
    await core.saveSettings({ fraud: { voucherNilai: '5000' } }, kasir, 'aturan kasir', { voucherNilai: 'Nilai voucher' });
    const all = await dbm.db.settings.toArray();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id: 'main', namaApotek: before.namaApotek, belanja: before.belanja, alamat: 'Jl. Baru 1', fraud: { voucherNilai: '5000' } });
    const log = (await dbm.db.activityLogs.toArray()).filter((l: any) => l.aksi === 'Ubah pengaturan' && l.userId === kasir.id);
    expect(log.map((l: any) => l.perubahan.length)).toEqual([1, 1]);
  });
});
