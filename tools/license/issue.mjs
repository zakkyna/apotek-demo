#!/usr/bin/env node
// Menerbitkan kunci lisensi untuk satu perangkat.
//   node tools/license/issue.mjs --key ~/rahasia/apotek-license/private.pem \
//     --device APT-7K2Q-9MXD-4HVA --customer "Apotek Sehat" --modes desktop,lan \
//     --devices 5 --expires 2027-12-31
import { createPrivateKey, sign, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const get = (k) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : undefined; };
const keyFile = get('key'), device = get('device'), customer = get('customer');
if (!keyFile || !device || !customer) {
  console.error('Wajib: --key <private.pem> --device <kode perangkat> --customer <nama apotek>\nOpsional: --modes desktop,lan --devices <batas perangkat> --expires YYYY-MM-DD');
  process.exit(1);
}
if (!/^APT-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(device)) { console.error('Kode perangkat tidak sesuai format APT-XXXX-XXXX-XXXX.'); process.exit(1); }
const payload = {
  v: 1,
  id: get('id') || 'LIS-' + randomUUID().slice(0, 8).toUpperCase(),
  customer,
  device,
  modes: (get('modes') || 'desktop,lan').split(',').map((s) => s.trim()),
  maxDevices: get('devices') ? Number(get('devices')) : null,
  issued: new Date().toISOString().slice(0, 10),
  expires: get('expires') || null,
};
const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
const sig = sign(null, Buffer.from(p), createPrivateKey(readFileSync(keyFile))).toString('base64url');
console.error('Lisensi', payload.id, 'untuk', customer, '·', device);
console.log(`${p}.${sig}`);
