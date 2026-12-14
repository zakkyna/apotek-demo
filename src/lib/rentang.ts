import { ymd, addDays, parseYmd, tgl } from './fmt';

/** Rentang waktu yang dipakai semua filter: pilihan cepat, atau dari tanggal sampai tanggal. */
export type Rentang = { k: string; from: string; to: string };
export const PILIHAN: [string, string][] = [['hari', 'Hari ini'], ['7', '7 hari'], ['30', '30 hari'], ['bulan', 'Bulan ini'], ['semua', 'Semua'], ['atur', 'Pilih tanggal']];

export function rentang(k: string, nowT = Date.now(), dari?: string, sampai?: string): Rentang {
  const to = ymd(nowT);
  if (k === 'hari') return { k, from: to, to };
  if (k === 'bulan') return { k, from: to.slice(0, 8) + '01', to };
  if (k === 'semua') return { k, from: '0000-01-01', to: '9999-12-31' };
  if (k === 'atur') { const a = dari || addDays(nowT, -6), b = sampai || to; return a <= b ? { k, from: a, to: b } : { k, from: b, to: a }; }
  return { k, from: addDays(nowT, -(Number(k) - 1)), to };
}
export const dalam = (t: number | string, r: { from: string; to: string }) => { const d = typeof t === 'string' ? t : ymd(t); return d >= r.from && d <= r.to; };
/** Batas waktu dalam milidetik [mulai, akhir), aman untuk pergantian hari. */
export function batas(r: Rentang): [number, number] {
  if (r.k === 'semua') return [0, 8.64e15];
  const d = new Date(parseYmd(r.to)); d.setDate(d.getDate() + 1);
  return [parseYmd(r.from), d.getTime()];
}
export const teksRentang = (r: Rentang) => (r.k === 'semua' ? 'Sejak awal' : r.from === r.to ? tgl(r.from) : `${tgl(r.from).replace(/ \d{4}$/, (y) => (r.from.slice(0, 4) === r.to.slice(0, 4) ? '' : y))} sampai ${tgl(r.to)}`);
