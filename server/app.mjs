// Server induk apotek. Satu program untuk tiga mode:
//   desktop — dijalankan di dalam aplikasi desktop (Electron), dengar di 127.0.0.1 (atau LAN bila diizinkan)
//   lan     — mini server di jaringan apotek
//   cloud   — VPS di internet, di belakang reverse proxy HTTPS (Caddy)
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, statSync, readdirSync } from 'node:fs';
import { join, extname, normalize, resolve } from 'node:path';
import { networkInterfaces } from 'node:os';
import { SqliteStore } from './store-sqlite.mjs';
import { LicenseManager, REASON_TEXT } from './license.mjs';
import { checkIntegrity } from './integrity.mjs';
import { validatePush, validateLog, BadRequest, LIMITS } from './validate.mjs';
import { createLogger } from './log.mjs';

export const VERSION = '0.2.0';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.woff': 'font/woff' };

/**
 * @param {object} o
 * @param {'desktop'|'lan'|'cloud'} o.mode
 * @param {string} o.dataDir   folder data: apotek.db, license.key, logs/, backup/
 * @param {string} [o.staticDir] folder hasil `npm run build:app`
 * @param {string[]} [o.corsOrigins] asal yang diizinkan (cloud dengan domain aplikasi terpisah)
 * @param {boolean} [o.licenseRequired] default: true untuk desktop & lan, false untuk cloud
 * @param {string} [o.pairKey] kode sambung awal (cloud: dari env PAIR_KEY)
 * @param {any} [o.log] logger dari createLogger
 * @param {any} [o.store] penyimpanan induk (default SqliteStore)
 * @param {number} [o.port]
 * @param {string} [o.host]
 * @param {number} [o.keepBackups] jumlah backup harian yang disimpan (default 14)
 * @param {boolean} [o.daily] jalankan tugas harian (default true)
 * @param {string} [o.licensePublicKey] khusus tes; default kunci publik tertanam
 */
export function createApp(o) {
  const mode = o.mode;
  const log = o.log || createLogger({ dir: join(o.dataDir, 'logs') });
  const store = o.store || new SqliteStore(join(o.dataDir, 'apotek.db'), { log });
  const licenseRequired = o.licenseRequired ?? mode !== 'cloud';
  const license = licenseRequired ? new LicenseManager({ dataDir: o.dataDir, mode, publicKeyPem: o.licensePublicKey }) : null;
  const backupDir = join(o.dataDir, 'backup');
  if (o.pairKey) store.meta('pairKey', o.pairKey);
  if (!store.meta('pairKey')) store.meta('pairKey', newPairKey());
  if (!store.meta('storeId')) store.meta('storeId', randomBytes(8).toString('hex'));
  const pairTries = new Map();

  const licensed = () => !license || license.state.ok;
  const licenseStatus = () => (license ? license.status() : { ok: true, reason: null, message: null, device: null, license: null, notRequired: true });

  async function handle(req, res) {
    const t0 = Date.now();
    const url = new URL(req.url, 'http://x');
    const ip = req.socket.remoteAddress || '';
    const loopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
    let status = 200, deviceCode = null;
    const send = (code, body, headers = {}) => {
      status = code;
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors(req), ...headers });
      res.end(JSON.stringify(body));
    };
    try {
      if (req.method === 'OPTIONS') { status = 204; res.writeHead(204, { ...cors(req), 'access-control-allow-methods': 'GET,POST', 'access-control-allow-headers': 'content-type,authorization', 'access-control-max-age': '600' }); return res.end(); }
      const p = url.pathname;
      if (!p.startsWith('/api/')) return serveStatic(req, res, p, (c) => (status = c));

      // ---- tanpa token ----
      if (p === '/api/health') return send(200, { ok: true, mode, version: VERSION, schema: store.schemaVersion, licensed: licensed(), empty: store.isEmpty(), seq: store.headSeq(), storeId: store.meta('storeId') });
      if (p === '/api/license' && req.method === 'GET') return send(200, licenseStatus());
      if (p === '/api/license/activate' && req.method === 'POST') {
        if (!license) return send(400, { error: 'Mode ini tidak memakai lisensi.' });
        const { key } = await body(req);
        const r = license.activate(key);
        log[r.ok ? 'info' : 'warn']('aktivasi lisensi', { ok: r.ok, reason: r.reason || null, ip });
        return send(r.ok ? 200 : 400, r.ok ? licenseStatus() : { error: REASON_TEXT[r.reason] || 'Lisensi tidak sah.', reason: r.reason });
      }
      if (!licensed()) return send(403, { error: 'Aplikasi belum diaktifkan.', code: 'license' });
      if (p === '/api/pair' && req.method === 'POST') {
        const b = await body(req);
        const n = (pairTries.get(ip) || []).filter((t) => t > Date.now() - 60_000);
        if (n.length >= 10) return send(429, { error: 'Terlalu banyak percobaan. Tunggu satu menit.' });
        pairTries.set(ip, [...n, Date.now()]);
        const autoOk = mode === 'desktop' && loopback; // PC desktop itu sendiri
        if (!autoOk && !safeEq(String(b.key || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), store.meta('pairKey'))) {
          log.warn('kode sambung salah', { ip });
          return send(401, { error: 'Kode sambung salah.' });
        }
        const max = license?.state.license?.maxDevices;
        if (max && store.deviceCount() >= max) return send(403, { error: `Batas ${max} perangkat untuk lisensi ini sudah tercapai.`, code: 'device-limit' });
        const token = randomBytes(24).toString('base64url');
        const code = uniqueDeviceCode(store);
        store.addDevice(token, String(b.name || 'Perangkat').slice(0, 60), code);
        log.info('perangkat tersambung', { code, name: b.name, ip });
        return send(200, { token, deviceCode: code, storeId: store.meta('storeId') });
      }

      // ---- butuh token perangkat ----
      const auth = String(req.headers.authorization || '');
      const dev = auth.startsWith('Bearer ') ? store.device(auth.slice(7)) : null;
      if (!dev) return send(401, { error: 'Perangkat belum tersambung.', code: 'pair' });
      deviceCode = dev.code;

      if (p === '/api/sync/push' && req.method === 'POST') {
        const changes = validatePush(await body(req));
        const r = store.push(changes, dev.code);
        if (r.kept) log.info('push: sebagian baris lebih lama dari induk', { device: dev.code, kept: r.kept });
        return send(200, r);
      }
      if (p === '/api/sync/pull' && req.method === 'GET') {
        const limit = Math.min(5000, Math.max(1, Number(url.searchParams.get('limit')) || 1000));
        return send(200, store.pull(Number(url.searchParams.get('since')) || 0, limit));
      }
      if (p === '/api/log' && req.method === 'POST') {
        for (const e of validateLog(await body(req))) {
          store.clientLog(dev.code, e.level, e.msg, e.detail);
          log[e.level === 'error' ? 'error' : e.level === 'warn' ? 'warn' : 'info']('perangkat: ' + e.msg, { device: dev.code, detail: e.detail, src: 'client' });
        }
        return send(200, { ok: true });
      }
      if (p === '/api/admin/info' && req.method === 'GET') {
        return send(200, { mode, version: VERSION, pairKey: formatPairKey(store.meta('pairKey')), lanUrls: lanUrls(o.port), devices: store.devices(), flags: store.flags(), backups: listBackups(backupDir), dataDir: loopback ? o.dataDir : undefined, license: licenseStatus() });
      }
      if (p === '/api/admin/integrity' && req.method === 'GET') return send(200, checkIntegrity(store));
      if (p === '/api/admin/logs' && req.method === 'GET') return send(200, { rows: store.clientLogs(Math.min(1000, Number(url.searchParams.get('n')) || 200)) });
      if (p === '/api/admin/backup' && req.method === 'POST') { const f = store.dailyBackup(backupDir, o.keepBackups ?? 14); log.info('backup dibuat', { file: f, by: dev.code }); return send(200, { file: f.split(/[\\/]/).pop(), backups: listBackups(backupDir) }); }
      if (p === '/api/admin/backup/download' && req.method === 'GET') {
        const f = store.backupTo(join(backupDir, 'unduh-terakhir.db'));
        status = 200;
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="apotek-backup-${new Date().toISOString().slice(0, 10)}.db"`, ...cors(req) });
        return createReadStream(f).pipe(res);
      }
      if (p === '/api/admin/devices/revoke' && req.method === 'POST') { const { code } = await body(req); if (String(code) === dev.code) return send(400, { error: 'Tidak bisa mencabut perangkat yang sedang dipakai.' }); const ok = store.revokeDevice(String(code)); log.info('perangkat dicabut', { code, by: dev.code }); return send(ok ? 200 : 404, { ok }); }
      return send(404, { error: 'Tidak ditemukan' });
    } catch (e) {
      if (e instanceof BadRequest) { log.warn('permintaan ditolak', { path: url.pathname, device: deviceCode, error: e.message, detail: e.detail }); return send(400, { error: e.message, detail: e.detail }); }
      log.error('kesalahan server', { path: url.pathname, device: deviceCode, error: e });
      if (!res.headersSent) send(500, { error: 'Kesalahan di server. Sudah dicatat di log.' });
    } finally {
      res.on('finish', () => { if (url.pathname.startsWith('/api/') && url.pathname !== '/api/health') log.debug('http', { m: req.method, p: url.pathname, s: status, ms: Date.now() - t0, device: deviceCode, ip }); });
    }
  }

  function cors(req) {
    const origin = req.headers.origin;
    if (origin && o.corsOrigins?.includes(origin)) return { 'access-control-allow-origin': origin, vary: 'origin' };
    return {};
  }

  function serveStatic(req, res, p, setStatus) {
    if (!o.staticDir) { setStatus(404); res.writeHead(404); return res.end('Tidak ada tampilan. Jalankan npm run build:app.'); }
    const root = resolve(o.staticDir);
    let file = normalize(join(root, decodeURIComponent(p)));
    if (!file.startsWith(root)) { setStatus(403); res.writeHead(403); return res.end(); }
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html'); // aplikasi satu halaman
    const ext = extname(file);
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': ext === '.html' || file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=3600', 'x-content-type-options': 'nosniff' });
    createReadStream(file).pipe(res);
  }

  const server = createServer((req, res) => { handle(req, res); });
  let timer = null;

  function daily() {
    try {
      license?.refresh();
      const r = checkIntegrity(store);
      if (!r.ok) log.warn('pemeriksaan data menemukan masalah', { count: r.count, contoh: r.problems.slice(0, 5) });
      else log.info('pemeriksaan data: semua cocok');
      if (!store.isEmpty()) log.info('backup harian', { file: store.dailyBackup(backupDir, o.keepBackups ?? 14) });
    } catch (e) { log.error('tugas harian gagal', { error: e }); }
  }

  return {
    server, store, log, license, mode,
    listen(port = o.port ?? 5180, host = o.host ?? '127.0.0.1') {
      o.port = port;
      return new Promise((ok, fail) => {
        server.once('error', fail);
        server.listen(port, host, () => {
          const a = /** @type {import('node:net').AddressInfo} */ (server.address());
          o.port = a.port;
          log.info('server mulai', { mode, version: VERSION, schema: store.schemaVersion, host, port: a.port, dataDir: o.dataDir, licensed: licensed() });
          if (o.daily !== false) { daily(); timer = setInterval(daily, 24 * 3600_000); timer.unref?.(); }
          ok(a.port);
        });
      });
    },
    close() { clearInterval(timer); return new Promise((ok) => server.close(() => { store.close(); ok(); })); },
  };
}

function body(req) {
  return new Promise((ok, fail) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > LIMITS.bodyBytes) { fail(new BadRequest('kiriman terlalu besar')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { ok(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { fail(new BadRequest('JSON tidak sah')); } });
    req.on('error', fail);
  });
}
function safeEq(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); }
function newPairKey() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from(randomBytes(8), (b) => A[b % A.length]).join(''); }
function formatPairKey(k) { return k ? `${k.slice(0, 4)}-${k.slice(4)}` : null; }
function uniqueDeviceCode(store) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const used = new Set(store.devices().map((d) => d.code));
  for (;;) { const c = Array.from(randomBytes(3), (b) => A[b % A.length]).join(''); if (!used.has(c)) return c; }
}
function lanUrls(port) {
  const out = [];
  for (const list of Object.values(networkInterfaces())) for (const n of list || []) if (n.family === 'IPv4' && !n.internal) out.push(`http://${n.address}:${port}`);
  return out;
}
function listBackups(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^apotek-\d{8}\.db$/.test(f)).sort().reverse().map((f) => ({ file: f, bytes: statSync(join(dir, f)).size }));
}
