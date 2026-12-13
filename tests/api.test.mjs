import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp } from '../server/app.mjs';
import { deviceCode } from '../server/license.mjs';
import { issueKey, tempDir, quietLog, row, DEV_PUBLIC } from './helpers.mjs';

async function start(opts) {
  const t = tempDir();
  const a = createApp({ dataDir: t.dir, log: quietLog(), daily: false, licensePublicKey: DEV_PUBLIC, ...opts });
  const port = await a.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  const call = async (path, { body, token, method } = {}) => {
    const res = await fetch(base + path, { method: method || (body ? 'POST' : 'GET'), headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  return { a, base, call, stop: async () => { await a.close(); t.cleanup(); } };
}

describe('server mini (lan) dengan lisensi', () => {
  let S;
  beforeAll(async () => { S = await start({ mode: 'lan', pairKey: 'ABCD2345' }); });
  afterAll(() => S.stop());

  it('health terbuka, data lain terkunci sebelum aktivasi', async () => {
    const h = await S.call('/api/health');
    expect(h.data).toMatchObject({ ok: true, mode: 'lan', licensed: false, empty: true });
    expect((await S.call('/api/pair', { body: { key: 'ABCD-2345' } })).data.code).toBe('license');
    expect((await S.call('/api/license')).data.device).toBe(deviceCode());
  });
  it('kunci perangkat lain ditolak, kunci yang benar diterima', async () => {
    const no = await S.call('/api/license/activate', { body: { key: issueKey({ device: 'APT-ZZZZ-ZZZZ-ZZZZ' }) } });
    expect(no.status).toBe(400);
    expect(no.data.reason).toBe('device');
    const ok = await S.call('/api/license/activate', { body: { key: issueKey({ device: deviceCode(), maxDevices: 2 }) } });
    expect(ok.status).toBe(200);
    expect(ok.data.license.maxDevices).toBe(2);
  });
  it('kode sambung salah ditolak; benar memberi token dan kode perangkat unik', async () => {
    expect((await S.call('/api/pair', { body: { key: 'SALAH000' } })).status).toBe(401);
    const a = await S.call('/api/pair', { body: { key: 'abcd-2345', name: 'Kasir 1' } });
    const b = await S.call('/api/pair', { body: { key: 'ABCD2345', name: 'Kasir 2' } });
    expect(a.status).toBe(200);
    expect(a.data.deviceCode).not.toBe(b.data.deviceCode);
    S.tokA = a.data.token; S.codeB = b.data.deviceCode; S.tokB = b.data.token; S.codeA = a.data.deviceCode;
    const c = await S.call('/api/pair', { body: { key: 'ABCD2345', name: 'Kasir 3' } });
    expect(c.status).toBe(403);
    expect(c.data.code).toBe('device-limit');
  });
  it('sinkron butuh token; data tidak sah ditolak dengan rincian', async () => {
    expect((await S.call('/api/sync/pull')).data.code).toBe('pair');
    const bad = await S.call('/api/sync/push', { token: S.tokA, body: { changes: [{ t: 'products', r: { id: 'x' } }] } });
    expect(bad.status).toBe(400);
    expect(bad.data.detail[0]).toMatch(/updatedAt/);
  });
  it('push lalu pull mengembalikan baris, log perangkat tercatat', async () => {
    const p = await S.call('/api/sync/push', { token: S.tokA, body: { changes: [{ t: 'products', r: row({ id: 'p1', nama: 'Paracetamol' }) }] } });
    expect(p.data.accepted).toBe(1);
    const q = await S.call('/api/sync/pull?since=0', { token: S.tokA });
    expect(q.data.rows[0].r.nama).toBe('Paracetamol');
    await S.call('/api/log', { token: S.tokA, body: { entries: [{ level: 'error', msg: 'uji error' }] } });
    expect((await S.call('/api/admin/logs', { token: S.tokA })).data.rows[0].msg).toBe('uji error');
  });
  it('info admin, pemeriksaan data, backup, cabut perangkat', async () => {
    const info = await S.call('/api/admin/info', { token: S.tokA });
    expect(info.data.pairKey).toBe('ABCD-2345');
    expect(info.data.devices).toHaveLength(2);
    expect((await S.call('/api/admin/integrity', { token: S.tokA })).data.ok).toBe(true);
    expect((await S.call('/api/admin/backup', { token: S.tokA, body: {} })).data.backups).toHaveLength(1);
    const dl = await fetch(S.base + '/api/admin/backup/download', { headers: { authorization: 'Bearer ' + S.tokA } });
    expect(dl.status).toBe(200);
    expect((await dl.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    expect((await S.call('/api/admin/devices/revoke', { token: S.tokA, body: { code: S.codeA } })).status).toBe(400);
    expect((await S.call('/api/sync/pull', { token: S.tokB })).status).toBe(200);
    expect((await S.call('/api/admin/devices/revoke', { token: S.tokA, body: { code: S.codeB } })).data.ok).toBe(true);
    expect((await S.call('/api/sync/pull', { token: S.tokB })).status).toBe(401);
  });
  it('JSON rusak dijawab 400, bukan membuat server jatuh', async () => {
    const r = await fetch(S.base + '/api/pair', { method: 'POST', body: '{rusak' });
    expect(r.status).toBe(400);
    expect((await S.call('/api/health')).status).toBe(200);
  });
});

describe('server cloud', () => {
  let S;
  beforeAll(async () => { S = await start({ mode: 'cloud', pairKey: 'CLOUD234', corsOrigins: ['https://app.contoh.id'] }); });
  afterAll(() => S.stop());
  it('tidak memakai lisensi dan tetap butuh kode sambung', async () => {
    expect((await S.call('/api/health')).data.licensed).toBe(true);
    expect((await S.call('/api/license/activate', { body: { key: 'x' } })).status).toBe(400);
    expect((await S.call('/api/pair', { body: { key: '' } })).status).toBe(401);
  });
  it('CORS hanya untuk asal yang diizinkan', async () => {
    const ok = await fetch(S.base + '/api/health', { headers: { origin: 'https://app.contoh.id' } });
    expect(ok.headers.get('access-control-allow-origin')).toBe('https://app.contoh.id');
    const no = await fetch(S.base + '/api/health', { headers: { origin: 'https://jahat.id' } });
    expect(no.headers.get('access-control-allow-origin')).toBeNull();
  });
  it('percobaan kode sambung dibatasi', async () => {
    let last;
    for (let i = 0; i < 11; i++) last = await S.call('/api/pair', { body: { key: 'SALAH' } });
    expect(last.status).toBe(429);
  });
});

describe('server desktop', () => {
  let S;
  beforeAll(async () => { S = await start({ mode: 'desktop' }); await S.call('/api/license/activate', { body: { key: issueKey({ device: deviceCode() }) } }); });
  afterAll(() => S.stop());
  it('PC desktop sendiri tersambung tanpa kode', async () => {
    const r = await S.call('/api/pair', { body: { name: 'PC' } });
    expect(r.status).toBe(200);
    expect(r.data.token).toBeTruthy();
  });
  it('kunci khusus mode lan tidak bisa dipakai di desktop', async () => {
    const r = await S.call('/api/license/activate', { body: { key: issueKey({ device: deviceCode(), modes: ['lan'] }) } });
    expect(r.data.reason).toBe('mode');
  });
});
