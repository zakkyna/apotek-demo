#!/usr/bin/env node
// Menjalankan server tanpa aplikasi desktop: mini server di apotek atau cloud di VPS.
//   node server/cli.mjs --mode lan   --port 5180 --data ./data
//   node server/cli.mjs --mode cloud --port 8080 --data /data --host 0.0.0.0
// Variabel lingkungan juga bisa dipakai: APOTEK_MODE, PORT, DATA_DIR, HOST, PAIR_KEY, CORS_ORIGINS, LOG_LEVEL, STATIC_DIR
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const here = dirname(fileURLToPath(import.meta.url));
const mode = arg('mode', process.env.APOTEK_MODE || 'lan');
if (!['lan', 'cloud', 'desktop'].includes(mode)) { console.error('mode harus lan, cloud atau desktop'); process.exit(1); }
const app = createApp({
  mode,
  dataDir: resolve(arg('data', process.env.DATA_DIR || './data')),
  staticDir: resolve(arg('static', process.env.STATIC_DIR || join(here, '..', 'dist-app'))),
  pairKey: process.env.PAIR_KEY ? process.env.PAIR_KEY.toUpperCase().replace(/[^A-Z0-9]/g, '') : undefined,
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
});
await app.listen(Number(arg('port', process.env.PORT || 5180)), arg('host', process.env.HOST || (mode === 'desktop' ? '127.0.0.1' : '0.0.0.0')));
const info = app.store.meta('pairKey');
app.log.info('kode sambung untuk perangkat baru', { pairKey: `${info.slice(0, 4)}-${info.slice(4)}` });
if (app.license && !app.license.state.ok) app.log.warn('belum diaktifkan', { kodePerangkat: app.license.device, buka: 'halaman aplikasi untuk aktivasi' });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { app.log.info('server berhenti', { sig }); await app.close(); process.exit(0); });
process.on('uncaughtException', (e) => app.log.error('uncaughtException', { error: e }));
process.on('unhandledRejection', (e) => app.log.error('unhandledRejection', { error: e }));
