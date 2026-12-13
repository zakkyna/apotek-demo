import { describe, it, expect } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkKey, deviceCode, LicenseManager } from '../server/license.mjs';
import { issueKey, tempDir, DEV_PUBLIC } from './helpers.mjs';

const dev = deviceCode();

describe('lisensi', () => {
  it('kode perangkat stabil dan berformat APT-XXXX-XXXX-XXXX', () => {
    expect(dev).toMatch(/^APT-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(deviceCode()).toBe(dev);
    expect(deviceCode('mesin-lain')).not.toBe(dev);
  });
  it('menerima kunci sah untuk perangkat ini', () => {
    const r = checkKey(issueKey({ device: dev }), { device: dev, mode: 'desktop', publicKeyPem: DEV_PUBLIC });
    expect(r.ok).toBe(true);
    expect(r.license.customer).toBe('Apotek Uji');
  });
  it('menolak kunci perangkat lain', () => {
    expect(checkKey(issueKey({ device: 'APT-ZZZZ-ZZZZ-ZZZZ' }), { device: dev, publicKeyPem: DEV_PUBLIC }).reason).toBe('device');
  });
  it('menolak kunci yang diubah (isi diganti, tanda tangan lama)', () => {
    const k = issueKey({ device: dev, maxDevices: 2 });
    const [p, s] = k.split('.');
    const body = JSON.parse(Buffer.from(p, 'base64url'));
    body.maxDevices = 99;
    const forged = Buffer.from(JSON.stringify(body)).toString('base64url') + '.' + s;
    expect(checkKey(forged, { device: dev, publicKeyPem: DEV_PUBLIC }).reason).toBe('signature');
  });
  it('menolak kunci yang ditandatangani kunci privat lain', () => {
    const { privateKey } = generateKeyPairSync('ed25519');
    const k = issueKey({ device: dev, publicKeyPem: DEV_PUBLIC }, privateKey.export({ type: 'pkcs8', format: 'pem' }));
    expect(checkKey(k, { device: dev, publicKeyPem: DEV_PUBLIC }).reason).toBe('signature');
  });
  it('menolak kunci kedaluwarsa, berlaku sampai akhir hari WIB', () => {
    const k = issueKey({ device: dev, expires: '2026-12-31' });
    expect(checkKey(k, { device: dev, nowMs: Date.parse('2026-12-31T23:00:00+07:00'), publicKeyPem: DEV_PUBLIC }).ok).toBe(true);
    expect(checkKey(k, { device: dev, nowMs: Date.parse('2027-01-01T00:00:01+07:00'), publicKeyPem: DEV_PUBLIC }).reason).toBe('expired');
  });
  it('menolak mode yang tidak tercantum dan format rusak', () => {
    expect(checkKey(issueKey({ device: dev, modes: ['desktop'] }), { device: dev, mode: 'lan', publicKeyPem: DEV_PUBLIC }).reason).toBe('mode');
    expect(checkKey('bukan-kunci', { device: dev, publicKeyPem: DEV_PUBLIC }).reason).toBe('format');
    expect(checkKey('', { device: dev, publicKeyPem: DEV_PUBLIC }).reason).toBe('format');
  });
  it('LicenseManager menyimpan kunci dan membacanya lagi', () => {
    const t = tempDir();
    try {
      const m = new LicenseManager({ dataDir: t.dir, mode: 'desktop', publicKeyPem: DEV_PUBLIC });
      expect(m.status().ok).toBe(false);
      expect(m.activate(issueKey({ device: 'APT-ZZZZ-ZZZZ-ZZZZ' })).ok).toBe(false);
      expect(m.activate(issueKey({ device: dev, publicKeyPem: DEV_PUBLIC })).ok).toBe(true);
      expect(new LicenseManager({ dataDir: t.dir, mode: 'desktop', publicKeyPem: DEV_PUBLIC }).status().ok).toBe(true);
      writeFileSync(join(t.dir, 'license.key'), 'rusak');
      expect(new LicenseManager({ dataDir: t.dir, mode: 'desktop', publicKeyPem: DEV_PUBLIC }).status().reason).toBe('format');
    } finally { t.cleanup(); }
  });
});
