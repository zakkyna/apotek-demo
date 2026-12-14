// Hitungan dasbor pemilik dan laporan: fungsi murni, tanpa database.
import { describe, it, expect } from 'vitest';
import { plFromBalances, saleProfit, dailySeries, periodOf, matchScan, toCSV, kpi, change, byGroup, monthly, hariBerjalan } from '../src/lib/report';
import { ACC } from '../src/lib/core';

const T = (d: string, h = 10) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`).getTime();
const sale = (d: string, total: number, modal: number, extra: any = {}) => ({ status: 'selesai', createdAt: T(d), total, items: [{ productId: 'a', nama: 'A', qty: 2, netTotal: total, modal, returnedQty: 0 }], ...extra });

describe('laporan', () => {
  it('laba rugi dari saldo jurnal', () => {
    const pl = plFromBalances({ [ACC.PENJUALAN]: -100000, [ACC.RETUR]: 5000, [ACC.DISKON]: 3000, [ACC.HPP]: 60000, [ACC.SELISIH]: 2000, [ACC.BEBAN]: 10000 });
    expect(pl.bersih).toBe(92000);
    expect(pl.kotor).toBe(32000);
    expect(pl.laba).toBe(20000);
  });
  it('laba transaksi ikut berkurang saat sebagian barang diretur, dan nol kalau dibatalkan', () => {
    const s = sale('2026-12-01', 10000, 6000);
    expect(saleProfit(s)).toBe(4000);
    expect(saleProfit({ ...s, items: [{ ...s.items[0], returnedQty: 1 }] })).toBe(2000);
    expect(saleProfit({ ...s, status: 'void' })).toBe(0);
  });
  it('grafik harian mengisi hari tanpa penjualan dengan nol', () => {
    const d = dailySeries([sale('2026-12-01', 10000, 6000), sale('2026-12-03', 5000, 3000)], '2026-12-01', '2026-12-04');
    expect(d.map((x) => x.omzet)).toEqual([10000, 0, 5000, 0]);
    expect(d[0].laba).toBe(4000);
  });
  it('periode bulan ini dibanding bulan lalu dengan jumlah hari yang sama', () => {
    const p = periodOf('bulan', T('2026-12-13'));
    expect([p.from, p.to, p.prevFrom, p.prevTo]).toEqual(['2026-12-01', '2026-12-13', '2026-11-01', '2026-11-13']);
    const w = periodOf('7', T('2026-12-13'));
    expect([w.from, w.prevTo]).toEqual(['2026-12-07', '2026-12-06']);
  });
  it('ringkasan angka dan perubahan persen', () => {
    const k = kpi([sale('2026-12-01', 10000, 6000), sale('2026-12-01', 30000, 20000), sale('2026-12-01', 99999, 0, { status: 'void' })], '2026-12-01', '2026-12-01');
    expect(k).toMatchObject({ omzet: 40000, laba: 14000, n: 2, rata: 20000 });
    expect(change(150, 100)).toBe(50);
    expect(change(5, 0)).toBeNull();
  });
  it('penjualan per golongan dan per bulan', () => {
    const ss = [sale('2026-12-02', 10000, 6000), sale('2026-11-20', 4000, 1000), { ...sale('2026-12-03', 6000, 1000), items: [{ productId: 'b', nama: 'B', qty: 1, netTotal: 6000, modal: 1000 }] }];
    expect(byGroup(ss, '2026-12-01', '2026-12-31', (id) => (id === 'a' ? 'Bebas' : 'Keras'))).toEqual([{ label: 'Bebas', value: 10000 }, { label: 'Keras', value: 6000 }]);
    const m = monthly(ss, 2, T('2026-12-10'));
    expect(m[0]).toMatchObject({ ym: '2026-12', omzet: 16000, n: 2, hari: 10 });
    expect(m[1]).toMatchObject({ ym: '2026-11', omzet: 4000, hari: 30 });
  });
  it('hari ini dibanding kemarin sampai jam yang sama, bukan sehari penuh', () => {
    const di = (d: string, j: string, total: number, modal: number, x: any = {}) => ({ ...sale(d, total, modal), metodeBayar: 'tunai', createdAt: new Date(`${d}T${j}:00`).getTime(), ...x });
    const h = hariBerjalan([
      di('2026-12-10', '09:00', 10000, 6000), di('2026-12-10', '09:30', 5000, 2000, { metodeBayar: 'qris_mandiri' }), di('2026-12-10', '09:40', 70000, 0, { status: 'void' }),
      di('2026-12-09', '08:00', 8000, 0), di('2026-12-09', '20:00', 90000, 0), di('2026-12-08', '09:00', 1000, 0),
    ], new Date('2026-12-10T10:00:00').getTime());
    expect(h).toEqual({ n: 2, omzet: 15000, tunai: 10000, nontunai: 5000, laba: 7000, kemarin: 8000 });
  });
  it('scan barcode satuan menambah isi satuan itu', () => {
    const products = [{ id: 'a', sku: 'OBT-1', nama: 'Paracetamol' }];
    const units = [{ productId: 'a', nama: 'strip', isiPcs: 10, barcode: '899001' }];
    expect(matchScan('899001', products, units)).toEqual({ productId: 'a', pcs: 10, unitNama: 'strip' });
    expect(matchScan('obt-1', products, units)?.pcs).toBe(1);
    expect(matchScan('tidak ada', products, units)).toBeNull();
  });
  it('CSV memakai titik koma dan mengamankan tanda kutip', () => {
    const c = toCSV([['Nama', 'Total'], ['Obat "A"; isi 10', 5000]]);
    expect(c.startsWith('﻿')).toBe(true);
    expect(c).toContain('"Obat ""A""; isi 10";5000');
  });
});
