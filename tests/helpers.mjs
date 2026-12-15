import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPrivateKey, generateKeyPairSync, sign, randomUUID } from 'node:crypto';
import { createLogger } from '../server/log.mjs';

// Kunci uji dibuat baru setiap tes jalan, jadi tidak ada kunci privat yang disimpan di repo.
const pasangan = generateKeyPairSync('ed25519');
export const DEV_PRIVATE = pasangan.privateKey.export({ type: 'pkcs8', format: 'pem' });
export const DEV_PUBLIC = pasangan.publicKey.export({ type: 'spki', format: 'pem' });

export function tempDir() { const d = mkdtempSync(join(tmpdir(), 'apotek-test-')); return { dir: d, cleanup: () => rmSync(d, { recursive: true, force: true }) }; }
export const quietLog = () => createLogger({ console: false, level: 'error' });

/** Terbitkan kunci uji dengan kunci privat uji (sama dengan tools/license/issue.mjs). */
export function issueKey(over = {}, priv = DEV_PRIVATE) {
  const payload = { v: 1, id: 'LIS-' + randomUUID().slice(0, 8), customer: 'Apotek Uji', device: 'APT-AAAA-AAAA-AAAA', modes: ['desktop', 'lan'], maxDevices: null, issued: '2026-12-01', expires: null, ...over };
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${p}.${sign(null, Buffer.from(p), createPrivateKey(priv)).toString('base64url')}`;
}

let n = 0;
export function row(extra = {}) { n++; return { id: extra.id || `r${n}-${randomUUID().slice(0, 6)}`, createdAt: 1, updatedAt: Date.now(), deviceId: 'TST', syncStatus: 'local', ...extra }; }
