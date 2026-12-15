// API demo bersama di Cloudflare Pages: kontrak sama dengan server/app.mjs (health, pair, sync push/pull, log, admin),
// datanya di D1 (binding DB). Bedanya dengan server Node: tanpa lisensi, perangkat tersambung tanpa kode sambung,
// tanpa backup file, dan ada reset data bersama yang hanya boleh dilakukan pemilik atau superadmin.
import { D1Store } from '../../server/store-d1.mjs';
import { validatePush, validateLog, BadRequest, LIMITS } from '../../server/validate.mjs';
import { checkIntegrity } from '../../server/integrity.mjs';

const VERSION = '0.2.0'; // sama dengan server/app.mjs
let opening = null;
const resetTries = new Map();

function openStore(env) {
  if (!env.DB) throw new Error('Binding D1 "DB" belum dipasang di project Pages.');
  if (!opening) opening = D1Store.open(env.DB).then(async (s) => { if (!(await s.meta('storeId'))) await s.meta('storeId', hex(8)); return s; }).catch((e) => { opening = null; throw e; });
  return opening;
}

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const p = url.pathname, m = request.method;
  const ip = request.headers.get('cf-connecting-ip') || '';
  const send = (code, b) => new Response(JSON.stringify(b), { status: code, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  try {
    const store = await openStore(env);
    const storeId = await store.meta('storeId');

    // ---- tanpa token ----
    if (p === '/api/health') return send(200, { ok: true, mode: 'demo', version: VERSION, schema: store.schemaVersion, licensed: true, empty: await store.isEmpty(), seq: await store.headSeq(), storeId });
    if (p === '/api/license' && m === 'GET') return send(200, { ok: true, reason: null, message: null, device: null, license: null, notRequired: true });
    if (p === '/api/pair' && m === 'POST') {
      const b = await body(request);
      const token = b64url(24), code = await uniqueDeviceCode(store);
      await store.addDevice(token, String(b.name || 'Perangkat').slice(0, 60), code);
      return send(200, { token, deviceCode: code, storeId });
    }

    // ---- butuh token perangkat ----
    const auth = request.headers.get('authorization') || '';
    const dev = auth.startsWith('Bearer ') ? await store.device(auth.slice(7)) : null;
    if (!dev) return send(401, { error: 'Perangkat belum tersambung.', code: 'pair' });
    // Data demo sudah direset orang lain: perangkat ini harus membuang datanya, bukan mengirimnya lagi.
    const want = url.searchParams.get('store');
    if (want && want !== storeId) return send(409, { error: 'Data demo sudah dikosongkan. Perangkat ini memuat ulang.', code: 'store', storeId });

    if (p === '/api/sync/push' && m === 'POST') return send(200, await store.push(validatePush(await body(request)), dev.code));
    if (p === '/api/sync/pull' && m === 'GET') {
      const limit = Math.min(5000, Math.max(1, Number(url.searchParams.get('limit')) || 1000));
      return send(200, await store.pull(Number(url.searchParams.get('since')) || 0, limit));
    }
    if (p === '/api/log' && m === 'POST') { await store.clientLogMany(dev.code, validateLog(await body(request))); return send(200, { ok: true }); }
    if (p === '/api/admin/info' && m === 'GET') return send(200, { mode: 'demo', version: VERSION, pairKey: null, lanUrls: [], devices: await store.devices(), flags: await store.flags(), backups: [], license: { ok: true, notRequired: true } });
    if (p === '/api/admin/integrity' && m === 'GET') {
      const c = {};
      for (const t of ['journalEntries', 'stockMoves', 'stockBatches', 'sales']) c[t] = await store.all(t);
      return send(200, checkIntegrity({ all: (t) => c[t] || [] }));
    }
    if (p === '/api/admin/logs' && m === 'GET') return send(200, { rows: await store.clientLogs(Math.min(1000, Number(url.searchParams.get('n')) || 200)) });
    if (p === '/api/admin/reset' && m === 'POST') {
      const n = (resetTries.get(ip) || []).filter((t) => t > Date.now() - 60_000);
      if (n.length >= 5) return send(429, { error: 'Terlalu banyak percobaan. Tunggu satu menit.' });
      resetTries.set(ip, [...n, Date.now()]);
      const b = await body(request);
      const boss = (await store.all('users')).filter((u) => (u.isOwner || u.isSuper) && u.pin && u.aktif !== false);
      const u = boss.find((x) => x.id === b.userId);
      // Sebelum ada akun pemilik atau superadmin ber-PIN (persiapan baru mulai) belum ada yang perlu dilindungi.
      if (boss.length && !(u && String(b.pin || '') === String(u.pin))) return send(403, { error: 'Hanya pemilik atau superadmin dengan PIN yang benar yang bisa mengosongkan data.' });
      const next = hex(8);
      await store.reset(next);
      return send(200, { ok: true, storeId: next });
    }
    if (p.startsWith('/api/admin/')) return send(400, { error: 'Tidak tersedia di demo.' });
    return send(404, { error: 'Tidak ditemukan' });
  } catch (e) {
    if (e instanceof BadRequest) return send(400, { error: e.message, detail: e.detail });
    console.error('kesalahan server', p, e?.stack || e);
    return send(500, { error: 'Kesalahan di server.' });
  }
}

async function body(request) {
  const text = await request.text();
  if (text.length > LIMITS.bodyBytes) throw new BadRequest('kiriman terlalu besar');
  try { return text ? JSON.parse(text) : {}; } catch { throw new BadRequest('JSON tidak sah'); }
}
function bytes(n) { return crypto.getRandomValues(new Uint8Array(n)); }
function hex(n) { return Array.from(bytes(n), (b) => b.toString(16).padStart(2, '0')).join(''); }
function b64url(n) { return btoa(String.fromCharCode(...bytes(n))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
async function uniqueDeviceCode(store) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const used = new Set((await store.devices()).map((d) => d.code));
  for (;;) { const c = Array.from(bytes(3), (b) => A[b % A.length]).join(''); if (!used.has(c)) return c; }
}
