/* Kode authenticator (TOTP, RFC 6238): 6 angka, ganti tiap 30 detik. Cocok dengan Google Authenticator, Authy, dan sejenisnya. */
const ABJAD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function rahasiaBaru() { return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => ABJAD[b & 31]).join(''); }

function dariBase32(s: string) {
  const out: number[] = []; let n = 0, bit = 0;
  for (const c of s.toUpperCase().replace(/[^A-Z2-7]/g, '')) { n = (n << 5) | ABJAD.indexOf(c); bit += 5; if (bit >= 8) { bit -= 8; out.push((n >> bit) & 255); n &= (1 << bit) - 1; } }
  return new Uint8Array(out);
}

export async function kodeTotp(rahasia: string, saat = Date.now()) {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('Buka lewat alamat https untuk memakai authenticator.');
  const isi = new DataView(new ArrayBuffer(8)); isi.setUint32(4, Math.floor(saat / 30000));
  const kunci = await s.importKey('raw', dariBase32(rahasia), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const h = new Uint8Array(await s.sign('HMAC', kunci, isi.buffer));
  const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}

/** Jam HP dan perangkat boleh selisih satu langkah (30 detik). */
export async function cocokTotp(rahasia: string, kode: string, saat = Date.now()) {
  for (const d of [0, -1, 1]) if ((await kodeTotp(rahasia, saat + d * 30000)) === kode) return true;
  return false;
}

/** `apotek` menjadi judulnya di aplikasi authenticator. Titik dua dipakai sebagai pemisah, jadi tidak boleh ada di dalamnya. */
export function alamatTotp(rahasia: string, akun: string, apotek: string) {
  const judul = encodeURIComponent(apotek.replace(/:/g, ' '));
  return `otpauth://totp/${judul}:${encodeURIComponent(akun)}?secret=${rahasia}&issuer=${judul}`;
}
