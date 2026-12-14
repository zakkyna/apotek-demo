/*
 * Barcode dan QR. Kode yang sama bisa terbaca berbeda tergantung alat scan-nya,
 * jadi semua kode dirapikan dulu sebelum dibandingkan dengan daftar barang.
 */

/** Samakan bentuk kode: spasi dan tanda kontrol dibuang, UPC 12 angka jadi EAN 13, QR BPOM diambil nomor izin edarnya. */
export function normCode(raw: unknown): string {
  // eslint-disable-next-line no-control-regex
  const s = String(raw ?? '').trim().replace(/^\](?:C1|d2|Q3|e0)/, '');
  const nie = s.match(/\(90\)\s*([A-Za-z]{2,4}\d{6,}[A-Za-z0-9]*)/) || s.match(/^90([A-Za-z]{2,4}\d{6,}[A-Za-z0-9]*?)(?=\u001d|91\d{6}|$)/);
  if (nie) return nie[1].toUpperCase();
  const gtin = s.match(/\(01\)\s*(\d{14})/) || s.match(/^01(\d{14})(?=\u001d|1[0157]|21|$)/);
  const c = (gtin ? gtin[1] : s).replace(/[\u0000-\u001f]/g, '').trim();
  const d = c.replace(/[\s-]/g, '');
  if (/^\d+$/.test(d)) {
    if (d.length === 12) return '0' + d;
    if (d.length === 14 && d[0] === '0') return d.slice(1);
    return d;
  }
  return c;
}

/** Semua kode milik satu satuan: barcode utama dan kode tambahan (mis. QR di kemasan yang sama). */
export const codesOf = (u: any): string[] => [u?.barcode, ...(u?.barcodeLain || [])].filter(Boolean);

export function findUnit(code: unknown, units: any[]): any | null {
  const n = normCode(code);
  return n ? units.find((u) => codesOf(u).some((x) => normCode(x) === n)) || null : null;
}

/** Nomor HP disamakan: 0812-1111-0003, +62 812 1111 0003, dan 81211110003 dianggap sama. */
export function normPhone(v: unknown): string {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.startsWith('62')) d = d.slice(2);
  return d.replace(/^0+/, '');
}
/** Member hanya ketemu lewat kode kartunya atau nomor HP yang lengkap, tidak bisa ditebak sebagian. */
export function findMember(code: unknown, members: any[]): any | null {
  const k = String(code ?? '').trim().toUpperCase();
  if (!k) return null;
  const byCard = members.find((m) => m.kode && String(m.kode).toUpperCase() === k);
  if (byCard) return byCard;
  const p = normPhone(k);
  return /^[\d\s+\-().]+$/.test(k) && p.length >= 8 ? members.find((m) => normPhone(m.telepon) === p) || null : null;
}

/** Isi kotak cari ini kode (barcode, atau nomor izin edar dari QR BPOM), bukan nama barang. */
export const sepertiKode = (s: string) => /^[\d\s-]{6,}$/.test(s.trim()) || (/^\S{8,}$/.test(s.trim()) && s.replace(/\D/g, '').length >= 5);
