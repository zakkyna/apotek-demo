import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FakeD1 } from './d1-shim.mjs';
import { row } from './helpers.mjs';

let d1, onRequest;
beforeEach(async () => {
  vi.resetModules(); // penyimpanan dibuka sekali per isolate: tiap tes isolate baru
  ({ onRequest } = await import('../functions/api/[[path]].js'));
  d1 = new FakeD1();
});
afterEach(() => d1.close());

async function call(path, { method, body, token, ip = '1.1.1.1' } = {}) {
  const headers = { 'cf-connecting-ip': ip };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = 'Bearer ' + token;
  const res = await onRequest({ request: new Request('https://demo.test' + path, { method: method || (body !== undefined ? 'POST' : 'GET'), headers, body: body !== undefined ? JSON.stringify(body) : undefined }), env: { DB: d1 } });
  return { status: res.status, data: await res.json() };
}
const pair = async () => (await call('/api/pair', { body: { name: 'Browser demo' } })).data;

describe('API demo bersama (Pages Functions + D1)', () => {
  it('dua browser tersambung tanpa kode sambung dan melihat data yang sama', async () => {
    const h = (await call('/api/health')).data;
    expect(h).toMatchObject({ ok: true, mode: 'demo', licensed: true, empty: true });
    const a = await pair(), b = await pair();
    expect(a.deviceCode).not.toBe(b.deviceCode);
    expect(a.storeId).toBe(h.storeId);
    const push = await call(`/api/sync/push?store=${a.storeId}`, { token: a.token, body: { changes: [{ t: 'products', r: row({ id: 'p1', nama: 'Paracetamol' }) }] } });
    expect(push.data.accepted).toBe(1);
    const pull = await call(`/api/sync/pull?since=0&limit=1000&store=${b.storeId}`, { token: b.token });
    expect(pull.data.rows.map((x) => x.r.nama)).toEqual(['Paracetamol']);
    expect((await call('/api/health')).data.empty).toBe(false);
  });
  it('tanpa token ditolak; kiriman tidak sah ditolak dengan pesan', async () => {
    expect((await call('/api/sync/pull?since=0')).status).toBe(401);
    const a = await pair();
    const bad = await call('/api/sync/push', { token: a.token, body: { changes: [{ t: 'tidakAda', r: row() }] } });
    expect(bad.status).toBe(400);
    expect(bad.data.detail[0]).toMatch(/tabel tidak dikenal/);
  });
  it('reset hanya untuk superadmin dengan PIN benar; pemilik ditolak; perangkat lain lalu ditolak dengan kode store', async () => {
    const a = await pair(), b = await pair();
    // Sebelum ada superadmin pun tidak ada yang bisa mereset.
    expect((await call('/api/admin/reset', { token: b.token, body: {}, ip: '3.3.3.3' })).status).toBe(403);
    const users = [
      row({ id: 'sa', username: 'superadmin', isOwner: true, isSuper: true, pin: '975310', aktif: true }),
      row({ id: 'own', username: 'pemilik', isOwner: true, pin: '135790', aktif: true }),
      row({ id: 'ksr', username: 'kasir', isOwner: false, pin: '246801', aktif: true }),
    ];
    await call(`/api/sync/push?store=${a.storeId}`, { token: a.token, body: { changes: users.map((r) => ({ t: 'users', r })) } });
    expect((await call('/api/admin/reset', { token: b.token, body: { userId: 'own', pin: '135790' } })).status).toBe(403);
    expect((await call('/api/admin/reset', { token: b.token, body: { userId: 'ksr', pin: '246801' } })).status).toBe(403);
    expect((await call('/api/admin/reset', { token: b.token, body: { userId: 'sa', pin: '000000' } })).status).toBe(403);
    expect((await call('/api/health')).data.empty).toBe(false);
    const ok = await call('/api/admin/reset', { token: b.token, body: { userId: 'sa', pin: '975310' }, ip: '2.2.2.2' });
    expect(ok.status).toBe(200);
    expect(ok.data.storeId).not.toBe(a.storeId);
    expect((await call('/api/health')).data).toMatchObject({ empty: true, storeId: ok.data.storeId });
    // Browser A masih memegang storeId lama: kirimannya ditolak supaya data lama tidak kembali.
    const late = await call(`/api/sync/push?store=${a.storeId}`, { token: a.token, body: { changes: [{ t: 'products', r: row({ id: 'lama' }) }] } });
    expect(late).toMatchObject({ status: 409, data: { code: 'store', storeId: ok.data.storeId } });
    expect((await call('/api/health')).data.empty).toBe(true);
  });
  it('percobaan PIN reset dibatasi', async () => {
    const a = await pair();
    await call(`/api/sync/push`, { token: a.token, body: { changes: [{ t: 'users', r: row({ id: 'own', isOwner: true, isSuper: true, pin: '135790', aktif: true }) }] } });
    for (let i = 0; i < 5; i++) expect((await call('/api/admin/reset', { token: a.token, body: { userId: 'own', pin: String(i).repeat(6) }, ip: '9.9.9.9' })).status).toBe(403);
    expect((await call('/api/admin/reset', { token: a.token, body: { userId: 'own', pin: '135790' }, ip: '9.9.9.9' })).status).toBe(429);
  });
  it('fitur khusus server terpasang (backup file) menjawab tidak tersedia', async () => {
    const a = await pair();
    expect((await call('/api/admin/backup', { token: a.token, body: {} })).status).toBe(400);
    expect((await call('/api/admin/info', { token: a.token })).data.mode).toBe('demo');
  });
});
