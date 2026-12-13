export const rp = (n: number) => { const r = Math.round(n || 0); return (r < 0 ? '-' : '') + 'Rp' + Math.abs(r).toLocaleString('id-ID'); };
export const num = (n: number) => (n || 0).toLocaleString('id-ID');

export function ymd(t: number | Date) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Parse 'YYYY-MM-DD' sebagai tengah malam waktu lokal (bukan UTC). */
export function parseYmd(s: string) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}
export function tgl(t: number | string) {
  const v = typeof t === 'string' ? parseYmd(t) : t;
  return new Date(v).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}
export function jam(t: number) {
  return new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export const DAY = 86400000;
export function startOfDay(t: number) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
export function daysUntil(dateStr: string, from = Date.now()) {
  return Math.round((parseYmd(dateStr) - startOfDay(from)) / DAY);
}
export function addDays(t: number, n: number) { return ymd(t + n * DAY); }
