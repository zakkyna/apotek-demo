// Uang awal laci boleh menyusul, tapi wajib sebelum tutup shift. Pengaturan disimpan per bagian.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';

let dbm: any, core: any, fraud: any;
const kasir = { id: 'u-tes-kasir', nama: 'Kasir Tes' };
const jual = async (shiftId: string) => {
  const u = (await dbm.db.productUnits.toArray()).find((x: any) => x.productId === 'p-para' && x.nama === 'strip');
  return core.createSale({ items: [{ key: u.id, productId: u.productId, nama: 'Paracetamol', unitNama: u.nama, isiPcs: u.isiPcs, qty: 1, hargaSatuan: u.hargaJual, gross: u.hargaJual, diskonPromo: 0, diskonMember: 0, net: u.hargaJual }], diskonManual: 0, metodeBayar: 'tunai', dibayar: u.hargaJual, actor: kasir, shiftId });
};

beforeAll(async () => {
  dbm = await import('../src/db');
  await dbm.initDb('apotek-shift-test');
  const seed = await import('../src/seed');
  core = await import('../src/lib/core');
  fraud = await import('../src/lib/fraud');
  await seed.seedIfEmpty();
});

describe('uang awal laci', () => {
  it('kasir bisa jualan dulu; tutup shift ditolak sampai uang awal diisi', async () => {
    const s = await fraud.ensureShift(kasir);
    expect(s.modalAwal).toBeNull();
    const sale = await jual(s.id);
    expect((await fraud.ensureShift(kasir)).id).toBe(s.id);
    await expect(fraud.closeShift(s, 500000, kasir)).rejects.toThrow('uang awal laci');
    expect((await fraud.currentShift(kasir.id)).status).toBe('buka');

    await fraud.setOpeningCash(kasir, 100000);
    await expect(fraud.setOpeningCash(kasir, 1)).rejects.toThrow('sudah diisi');
    // Objek shift lama (uang awal masih kosong) tetap aman dipakai menutup: data terbaru yang dihitung.
    await fraud.closeShift(s, 100000 + sale.total, kasir);
    const t = await dbm.db.shifts.get(s.id);
    expect([t.status, t.modalAwal, t.seharusnya, t.selisih]).toEqual(['tutup', 100000, 100000 + sale.total, 0]);
  });
  it('laci kosong (0) dihitung sudah diisi', async () => {
    const s = await fraud.setOpeningCash(kasir, 0);
    await fraud.closeShift(s, 0, kasir);
    expect((await dbm.db.shifts.get(s.id)).selisih).toBe(0);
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
