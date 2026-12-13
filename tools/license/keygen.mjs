#!/usr/bin/env node
// Membuat pasangan kunci penyedia. Jalankan SEKALI, simpan private.pem di tempat aman
// (bukan di repo, bukan di PC klien). Kunci publik otomatis ditulis ke server/license-key.mjs.
//   node tools/license/keygen.mjs --out ~/rahasia/apotek-license
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const flag = (k) => argv.includes('--' + k);
const get = (k) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : undefined; };
const args = { out: get('out'), force: flag('force'), 'no-embed': flag('no-embed') };
const out = resolve(args.out || 'license-keys');
if (existsSync(join(out, 'private.pem')) && !args.force) { console.error(`Sudah ada ${join(out, 'private.pem')}. Pakai --force untuk menimpa (lisensi lama jadi tidak sah).`); process.exit(1); }
mkdirSync(out, { recursive: true });
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const pub = publicKey.export({ type: 'spki', format: 'pem' });
writeFileSync(join(out, 'private.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
writeFileSync(join(out, 'public.pem'), pub);
if (!args['no-embed']) {
  const here = dirname(fileURLToPath(import.meta.url));
  const target = join(here, '..', '..', 'server', 'license-key.mjs');
  writeFileSync(target, `// Kunci publik penyedia untuk memeriksa lisensi. Dibuat oleh tools/license/keygen.mjs.\nexport const PUBLIC_KEY_PEM = ${JSON.stringify(pub)};\n`);
  console.log('Kunci publik ditulis ke', target);
}
console.log('Kunci privat:', join(out, 'private.pem'), '(jangan dibagikan)');
