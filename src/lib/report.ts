/**
 * Hitungan untuk dasbor pemilik dan laporan laba rugi.
 * Semua fungsi di sini murni (tanpa database) supaya mudah dites.
 */
import { ymd, addDays, DAY, parseYmd, startOfDay } from './fmt';
import { findUnit } from './scan';
import type { Rentang } from './rentang';
import { ACC, METODE, metodeNama } from './core';

export type PL = { pendapatan: number; retur: number; diskon: number; bersih: number; hpp: number; kotor: number; selisih: number; selisihKas: number; beban: number; laba: number };

/** Laba rugi dari saldo jurnal (positif = saldo debit). */
export function plFromBalances(b: Record<string, number>): PL {
  const cr = (k: string) => -(b[k] || 0), dr = (k: string) => b[k] || 0;
  const pendapatan = cr(ACC.PENJUALAN), retur = dr(ACC.RETUR), diskon = dr(ACC.DISKON);
  const bersih = pendapatan - retur - diskon;
  const hpp = dr(ACC.HPP), selisih = dr(ACC.SELISIH), beban = dr(ACC.BEBAN), selisihKas = dr(ACC.SELISIH_KAS);
  const kotor = bersih - hpp;
  return { pendapatan, retur, diskon, bersih, hpp, kotor, selisih, selisihKas, beban, laba: kotor - selisih - selisihKas - beban };
}

/** Laba satu transaksi: harga jual bersih dikurangi modal barang. Barang yang diretur ikut dikurangi sebanding. */
export function saleProfit(s: any): number {
  if (!s || s.status === 'void') return 0;
  let l = 0;
  for (const i of s.items || []) {
    const keep = i.qty ? (i.qty - (i.returnedQty || 0)) / i.qty : 1;
    l += ((i.netTotal ?? 0) - (i.modal ?? 0)) * keep;
  }
  return Math.round(l);
}

/** Total diskon satu transaksi (promo + member + potongan kasir). */
export const saleDiscount = (s: any) => (s.diskonPromo || 0) + (s.diskonMember || 0) + (s.diskonManual || 0);

export const inRange = (t: number, from: string, to: string) => { const d = ymd(t); return d >= from && d <= to; };
export const okSales = (sales: any[], from: string, to: string) => sales.filter((s) => s.status !== 'void' && inRange(s.createdAt, from, to));

export type Period = { key: string; label: string; from: string; to: string; prevFrom: string; prevTo: string; days: number };
export const PERIODS: [string, string][] = [['7', '7 hari'], ['30', '30 hari'], ['bulan', 'Bulan ini']];

export function periodOf(key: string, nowT = Date.now()): Period {
  const to = ymd(nowT);
  if (key === 'bulan') {
    const from = to.slice(0, 8) + '01';
    const days = Math.round((parseYmd(to) - parseYmd(from)) / DAY) + 1;
    const pTo = addDays(parseYmd(from), -1);
    const pFrom = pTo.slice(0, 8) + '01';
    // Bulan lalu dibandingkan pada jumlah hari yang sama (1 s.d. tanggal yang sama).
    const pEnd = addDays(parseYmd(pFrom), Math.min(days, Math.round((parseYmd(pTo) - parseYmd(pFrom)) / DAY) + 1) - 1);
    return { key, label: 'Bulan ini', from, to, prevFrom: pFrom, prevTo: pEnd, days };
  }
  const days = key === '30' ? 30 : 7;
  return { key, label: `${days} hari terakhir`, from: addDays(nowT, -(days - 1)), to, prevFrom: addDays(nowT, -(2 * days - 1)), prevTo: addDays(nowT, -days), days };
}

/** Periode dari filter waktu, dengan pembanding sepanjang jumlah hari yang sama tepat sebelumnya. */
export function periodFrom(r: Rentang, nowT = Date.now()): Period {
  if (r.k === 'bulan' || r.k === '7' || r.k === '30') return periodOf(r.k, nowT);
  const a = parseYmd(r.from), days = Math.round((parseYmd(r.to) - a) / DAY) + 1;
  return { key: r.k, label: r.k === 'hari' ? 'Hari ini' : 'Tanggal pilihan', from: r.from, to: r.to, prevFrom: addDays(a, -days), prevTo: addDays(a, -1), days };
}

export type Day = { d: string; omzet: number; laba: number; n: number };
/** Penjualan dan laba per hari, termasuk hari tanpa jualan (nilainya 0). */
export function dailySeries(sales: any[], from: string, to: string): Day[] {
  const m: Record<string, Day> = {};
  for (let t = parseYmd(from); ymd(t) <= to; t += DAY) { const d = ymd(t); m[d] = { d, omzet: 0, laba: 0, n: 0 }; if (Object.keys(m).length > 400) break; }
  for (const s of okSales(sales, from, to)) { const x = m[ymd(s.createdAt)]; if (!x) continue; x.omzet += s.total; x.laba += saleProfit(s); x.n++; }
  return Object.values(m);
}

/** Jumlah transaksi per jam (0–23). */
export function hourly(sales: any[], from: string, to: string): number[] {
  const h = Array(24).fill(0);
  for (const s of okSales(sales, from, to)) h[new Date(s.createdAt).getHours()]++;
  return h;
}

export function payMix(sales: any[], from: string, to: string) {
  const ok = okSales(sales, from, to);
  return METODE.map((m) => { const xs = ok.filter((s) => s.metodeBayar === m.kode); return { kode: m.kode, nama: m.nama, n: xs.length, t: xs.reduce((a, s) => a + s.total, 0) }; });
}

export function topProducts(sales: any[], from: string, to: string, by: 'omzet' | 'laba', n = 5) {
  const m: Record<string, { nama: string; omzet: number; laba: number }> = {};
  for (const s of okSales(sales, from, to)) for (const i of s.items || []) {
    const keep = i.qty ? (i.qty - (i.returnedQty || 0)) / i.qty : 1;
    const x = (m[i.productId] ||= { nama: i.nama, omzet: 0, laba: 0 });
    x.omzet += (i.netTotal || 0) * keep; x.laba += ((i.netTotal || 0) - (i.modal || 0)) * keep;
  }
  return Object.values(m).sort((a, b) => b[by] - a[by]).slice(0, n);
}

export type Kpi = { omzet: number; laba: number; n: number; rata: number; margin: number };
export function kpi(sales: any[], from: string, to: string): Kpi {
  const ok = okSales(sales, from, to);
  const omzet = ok.reduce((a, s) => a + s.total, 0), laba = ok.reduce((a, s) => a + saleProfit(s), 0);
  return { omzet, laba, n: ok.length, rata: ok.length ? omzet / ok.length : 0, margin: omzet ? laba / omzet : 0 };
}

/** Hari ini sampai sekarang, dan kemarin sampai jam yang sama supaya pagi hari tidak selalu terlihat turun. */
export function hariBerjalan(sales: any[], nowT = Date.now()) {
  const t0 = startOfDay(nowT);
  const antara = (a: number, b: number) => sales.filter((s) => s.status !== 'void' && s.createdAt >= a && s.createdAt <= b);
  const ok = antara(t0, nowT), sum = (xs: any[]) => xs.reduce((a, s) => a + s.total, 0);
  const omzet = sum(ok), tunai = sum(ok.filter((s) => s.metodeBayar === 'tunai'));
  return { n: ok.length, omzet, tunai, nontunai: omzet - tunai, laba: ok.reduce((a, s) => a + saleProfit(s), 0), kemarin: sum(antara(t0 - DAY, nowT - DAY)) };
}

/** Penjualan per golongan obat (bebas, keras, racikan, ...), dari golongan barang saat ini. */
export function byGroup(sales: any[], from: string, to: string, groupOf: (productId: string) => string) {
  const m: Record<string, number> = {};
  for (const s of okSales(sales, from, to)) for (const i of s.items || []) {
    const keep = i.qty ? (i.qty - (i.returnedQty || 0)) / i.qty : 1;
    const g = groupOf(i.productId) || 'Lainnya';
    m[g] = (m[g] || 0) + (i.netTotal || 0) * keep;
  }
  return Object.entries(m).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

export type Month = { ym: string; label: string; omzet: number; laba: number; n: number; rata: number; hari: number; perHari: number };
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
/** Ringkasan n bulan terakhir (terbaru dulu). Bulan berjalan dihitung sampai hari ini, rata-rata per hari ikut jumlah hari yang sudah lewat. */
export function monthly(sales: any[], n = 6, nowT = Date.now()): Month[] {
  const out: Month[] = [];
  const d0 = new Date(nowT);
  for (let k = 0; k < n; k++) {
    const d = new Date(d0.getFullYear(), d0.getMonth() - k, 1);
    const from = ymd(d), last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    const to = k === 0 ? ymd(nowT) : ymd(last);
    const hari = k === 0 ? d0.getDate() : last.getDate();
    const x = kpi(sales, from, to);
    out.push({ ym: from.slice(0, 7), label: `${BULAN[d.getMonth()]} ${d.getFullYear()}`, omzet: x.omzet, laba: x.laba, n: x.n, rata: x.rata, hari, perHari: x.omzet / hari });
  }
  return out;
}

/** Perubahan dibanding periode sebelumnya, dalam persen. null kalau periode sebelumnya kosong. */
export const change = (now: number, prev: number) => (prev ? ((now - prev) / Math.abs(prev)) * 100 : null);

// ---------- Ekspor ----------
const cell = (v: unknown) => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** CSV dengan pemisah titik koma (bawaan Excel berbahasa Indonesia) dan BOM supaya huruf terbaca benar. */
export function toCSV(rows: unknown[][]): string { return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n'); }
export function download(name: string, text: string, mime = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
}

export function salesCSV(sales: any[]) {
  const rows: unknown[][] = [['No struk', 'Tanggal', 'Jam', 'Pelanggan', 'Cara bayar', 'Kasir', 'Jumlah barang', 'Diskon', 'Total', 'Modal', 'Laba', 'Status']];
  for (const s of sales) {
    const d = new Date(s.createdAt);
    rows.push([s.noStruk, ymd(s.createdAt), `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, s.memberNama || 'Umum', metodeNama(s.metodeBayar), s.kasirNama,
      (s.items || []).reduce((a: number, i: any) => a + i.qty, 0), saleDiscount(s), s.status === 'void' ? 0 : s.total, s.status === 'void' ? 0 : s.modal, saleProfit(s), s.status === 'void' ? 'Dibatalkan' : (s.items || []).some((i: any) => i.returnedQty) ? 'Ada retur' : 'Selesai']);
  }
  return toCSV(rows);
}

// ---------- Hitung stok ----------
/**
 * Cari barang dari kode yang di-scan atau diketik: barcode satuan, kode barang (SKU), atau nama persis.
 * Hasilnya berapa pcs yang ditambahkan ke hitungan fisik: scan barcode strip = 1 strip (mis. 10 pcs).
 */
export function matchScan(code: string, products: any[], units: any[]): { productId: string; pcs: number; unitNama: string } | null {
  const c = code.trim(); if (!c) return null;
  const u = findUnit(c, units);
  if (u && products.some((p) => p.id === u.productId)) return { productId: u.productId, pcs: u.isiPcs, unitNama: u.nama };
  const low = c.toLowerCase();
  const p = products.find((x) => (x.sku || '').toLowerCase() === low) || products.find((x) => x.nama.toLowerCase() === low);
  if (p) return { productId: p.id, pcs: 1, unitNama: 'pcs' };
  return null;
}
