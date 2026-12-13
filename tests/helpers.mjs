import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPrivateKey, sign, randomUUID } from 'node:crypto';
import { createLogger } from '../server/log.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const DEV_PRIVATE = readFileSync(join(here, '..', 'tools', 'license', 'dev-keys', 'private.pem'));
export const DEV_PUBLIC = readFileSync(join(here, '..', 'tools', 'license', 'dev-keys', 'public.pem'), 'utf8');

export function tempDir() { const d = mkdtempSync(join(tmpdir(), 'apotek-test-')); return { dir: d, cleanup: () => rmSync(d, { recursive: true, force: true }) }; }
export const quietLog = () => createLogger({ console: false, level: 'error' });

/** Terbitkan kunci uji dengan kunci privat pengembangan (sama dengan tools/license/issue.mjs). */
export function issueKey(over = {}, priv = DEV_PRIVATE) {
  const payload = { v: 1, id: 'LIS-' + randomUUID().slice(0, 8), customer: 'Apotek Uji', device: 'APT-AAAA-AAAA-AAAA', modes: ['desktop', 'lan'], maxDevices: null, issued: '2026-12-01', expires: null, ...over };
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${p}.${sign(null, Buffer.from(p), createPrivateKey(priv)).toString('base64url')}`;
}

let n = 0;
export function row(extra = {}) { n++; return { id: extra.id || `r${n}-${randomUUID().slice(0, 6)}`, createdAt: 1, updatedAt: Date.now(), deviceId: 'TST', syncStatus: 'local', ...extra }; }
