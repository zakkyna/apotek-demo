// Buat atau ganti kunci superadmin:
//   node tools/superadmin.mjs                  kunci acak baru
//   node tools/superadmin.mjs "kunci sendiri"  pakai kunci pilihan (minimal 16 huruf/angka)
// Kunci aslinya hanya ditulis ke data/kunci-superadmin.txt (tidak ikut git). Yang ikut ke aplikasi hanya hash-nya,
// karena kode aplikasi bisa dibaca siapa pun. Setelah mengganti kunci: build dan deploy ulang.
import { randomInt, randomBytes, pbkdf2Sync } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const HURUF = 'abcdefghjkmnpqrstuvwxyz23456789', PUTARAN = 210000;
const kunci = process.argv[2] || Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => HURUF[randomInt(HURUF.length)]).join('')).join('-');
const rapi = kunci.toLowerCase().replace(/[^a-z0-9]/g, '');
if (rapi.length < 16) { console.error('Kunci minimal 16 huruf/angka.'); process.exit(1); }
const garam = randomBytes(16);
const hash = pbkdf2Sync(rapi, garam, PUTARAN, 32, 'sha256');
writeFileSync(new URL('src/lib/superadmin-key.ts', root), `// Dibuat oleh tools/superadmin.mjs. Hanya hash, bukan kuncinya.\nexport const KUNCI = { garam: '${garam.toString('hex')}', putaran: ${PUTARAN}, hash: '${hash.toString('hex')}' };\n`);
mkdirSync(new URL('data/', root), { recursive: true });
writeFileSync(new URL('data/kunci-superadmin.txt', root), kunci + '\n', { mode: 0o600 });
console.log('Kunci disimpan di data/kunci-superadmin.txt');
