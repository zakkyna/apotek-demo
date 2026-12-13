// Lisensi untuk mode desktop dan mini server.
// Kunci = base64url(JSON isi) + "." + base64url(tanda tangan Ed25519).
// Tanda tangan dibuat penyedia dengan kunci privat (tools/license/issue.mjs) dan diperiksa di sini
// dengan kunci publik yang tertanam, jadi bisa dicek tanpa internet.
import { createHash, createPublicKey, verify } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { hostname, platform } from 'node:os';
import { join } from 'node:path';
import { PUBLIC_KEY_PEM } from './license-key.mjs';

const SALT = 'apotek-pos/v1';
const b64u = (buf) => Buffer.from(buf).toString('base64url');

/** ID mesin mentah dari sistem operasi. Bisa ditimpa lewat APOTEK_MACHINE_ID untuk pengujian. */
export function rawMachineId() {
  if (process.env.APOTEK_MACHINE_ID) return process.env.APOTEK_MACHINE_ID;
  try {
    if (platform() === 'win32') {
      const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8' });
      const m = out.match(/MachineGuid\s+REG_SZ\s+(\S+)/i);
      if (m) return m[1];
    } else if (platform() === 'darwin') {
      const out = execFileSync('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8' });
      const m = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
      if (m) return m[1];
    } else {
      for (const f of ['/etc/machine-id', '/var/lib/dbus/machine-id']) if (existsSync(f)) return readFileSync(f, 'utf8').trim();
    }
  } catch { /* jatuh ke cadangan */ }
  return 'host:' + hostname();
}

/** Kode perangkat yang ditunjukkan ke owner, mis. APT-7K2Q-9MXD-4HVA. */
export function deviceCode(raw = rawMachineId()) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const h = createHash('sha256').update(SALT + ':' + raw).digest();
  let s = '';
  for (let i = 0; i < 12; i++) s += A[h[i] % A.length];
  return `APT-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

export function parseKey(key) {
  const [p, sig] = String(key || '').trim().split('.');
  if (!p || !sig) throw new Error('Format kunci tidak dikenal.');
  return { payloadB64: p, sig: Buffer.from(sig, 'base64url'), payload: JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) };
}

/**
 * Periksa kunci. Hasil: { ok, reason?, license? }.
 * reason: format | signature | device | expired | mode
 */
/** @param {string} key @param {{ device?: string, mode?: string, publicKeyPem?: string, nowMs?: number }} [opts] */
export function checkKey(key, { device = deviceCode(), mode = undefined, publicKeyPem = PUBLIC_KEY_PEM, nowMs = Date.now() } = {}) {
  let parsed;
  try { parsed = parseKey(key); } catch { return { ok: false, reason: 'format' }; }
  const pub = createPublicKey(publicKeyPem);
  const good = verify(null, Buffer.from(parsed.payloadB64), pub, parsed.sig);
  if (!good) return { ok: false, reason: 'signature' };
  const L = parsed.payload;
  if (L.device !== device) return { ok: false, reason: 'device', license: L };
  if (L.expires && nowMs > Date.parse(L.expires + 'T23:59:59+07:00')) return { ok: false, reason: 'expired', license: L };
  if (mode && L.modes && !L.modes.includes(mode)) return { ok: false, reason: 'mode', license: L };
  return { ok: true, license: L };
}

export const REASON_TEXT = {
  none: 'Aplikasi belum diaktifkan di perangkat ini.',
  format: 'Kunci lisensi tidak bisa dibaca. Pastikan disalin utuh.',
  signature: 'Kunci lisensi tidak sah.',
  device: 'Kunci lisensi ini untuk perangkat lain.',
  expired: 'Masa berlaku lisensi sudah habis.',
  mode: 'Kunci lisensi ini tidak untuk mode pemasangan ini.',
};

/** Simpan/muat kunci di folder data. */
export class LicenseManager {
  /** @param {{ dataDir: string, mode: string, onlineCheck?: any, publicKeyPem?: string }} o */
  constructor({ dataDir, mode, onlineCheck = null, publicKeyPem = PUBLIC_KEY_PEM }) {
    this.publicKeyPem = publicKeyPem; // hanya tes yang mengganti ini; aplikasi selalu memakai kunci tertanam
    this.file = join(dataDir, 'license.key');
    this.mode = mode;
    this.device = deviceCode();
    this.onlineCheck = onlineCheck; // { url, everyDays, graceDays } — TBD, mati bila null
    this.state = this.load();
  }
  load() {
    if (!existsSync(this.file)) return { ok: false, reason: 'none' };
    return checkKey(readFileSync(this.file, 'utf8'), { device: this.device, mode: this.mode, publicKeyPem: this.publicKeyPem });
  }
  activate(key) {
    const r = checkKey(key, { device: this.device, mode: this.mode, publicKeyPem: this.publicKeyPem });
    if (r.ok) { writeFileSync(this.file, String(key).trim()); this.state = r; }
    return r;
  }
  /** Dipanggil berkala; ambil ulang dari file supaya masa berlaku ikut diperiksa. */
  refresh() { this.state = this.load(); return this.state; }
  status() {
    const s = this.state;
    return { ok: s.ok, reason: s.reason || null, message: s.ok ? null : REASON_TEXT[s.reason] || 'Lisensi tidak sah.', device: this.device, license: s.ok ? publicView(s.license) : null };
  }
}

function publicView(L) {
  return { id: L.id, customer: L.customer, modes: L.modes, maxDevices: L.maxDevices ?? null, issued: L.issued, expires: L.expires ?? null };
}

export { b64u };
