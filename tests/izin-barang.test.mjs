// Server menolak baris data barang dari akun yang tak berizin, di dua penyimpanan: SQLite dan D1.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { join } from 'node:path';
import { D1Store } from '../server/store-d1.mjs';
import { SqliteStore } from '../server/store-sqlite.mjs';
import { FakeD1 } from './d1-shim.mjs';
import { tempDir, row, quietLog } from './helpers.mjs';

const ROLES = [
  { t: 'roles', r: row({ id: 'role-apoteker', kode: 'apoteker', perms: ['sale.create', 'product.manage', 'recipe.manage'] }) },
  { t: 'roles', r: row({ id: 'role-kasir', kode: 'kasir', perms: ['sale.create'] }) },
];
const akun = (id, extra) => ({ t: 'users', r: row({ id, nama: id, roles: [], extraPerms: [], revokedPerms: [], isOwner: false, aktif: true, ...extra }) });
const AKUN = [akun('owner', { isOwner: true }), akun('apo', { roles: ['apoteker'] }), akun('kasir', { roles: ['kasir'] }),
  akun('harga', { roles: ['kasir'], extraPerms: ['price.change'] }), akun('rac', { roles: ['kasir'], extraPerms: ['recipe.manage'] }),
  akun('cabut', { roles: ['apoteker'], revokedPerms: ['product.manage', 'recipe.manage'] }), akun('mati', { roles: ['apoteker'], aktif: false })];
const barang = (id, oleh, t = 'products') => ({ t, r: row({ id, nama: id, ...(oleh === undefined ? {} : { olehId: oleh }) }) });
const jual = (id) => ({ t: 'sales', r: row({ id, total: 1000 }) });

const stores = {
  SQLite: async () => { const t = tempDir(); const s = new SqliteStore(join(t.dir, 'a.db'), { log: quietLog() }); return { s, p: async (c, d = 'AAA') => s.push(c, d), all: async (x) => s.all(x), close: () => { s.close(); t.cleanup(); } }; },
  D1: async () => { const d1 = new FakeD1(); const s = await D1Store.open(d1); return { s, p: (c, d = 'AAA') => s.push(c, d), all: (x) => s.all(x), close: () => d1.close() }; },
};

for (const [nama, buka] of Object.entries(stores)) describe(`izin data barang di ${nama}`, () => {
  let h;
  beforeEach(async () => { h = await buka(); await h.p([...ROLES, ...AKUN]); });
  afterEach(() => h.close());
  const ada = async (t) => (await h.all(t)).map((x) => x.id).sort();

  it('menolak olehId kasir, tanpa olehId, dan akun tak dikenal, nonaktif, atau izin dicabut', async () => {
    const r = await h.p([barang('p-kasir', 'kasir'), barang('p-tanpa'), barang('p-hantu', 'hantu'), barang('p-mati', 'mati'), barang('p-cabut', 'cabut'), barang('u-kasir', 'kasir', 'productUnits'), barang('c-apo', 'apo', 'categories')]);
    expect(r.accepted).toBe(0);
    expect(r.rejected.map((x) => x.id).sort()).toEqual(['c-apo', 'p-cabut', 'p-hantu', 'p-kasir', 'p-mati', 'p-tanpa', 'u-kasir']);
    expect(await ada('products')).toEqual([]);
    expect(await ada('categories')).toEqual([]);
  });
  it('menerima dari pemilik dan apoteker; kategori hanya pemilik', async () => {
    const r = await h.p([barang('p1', 'owner'), barang('p2', 'apo'), barang('u1', 'apo', 'productUnits'), barang('c1', 'owner', 'categories'), barang('c2', 'apo', 'categories')]);
    expect(r.rejected.map((x) => x.id)).toEqual(['c2']);
    expect(await ada('products')).toEqual(['p1', 'p2']);
    expect(await ada('productUnits')).toEqual(['u1']);
    expect(await ada('categories')).toEqual(['c1']);
  });
  it('price.change hanya untuk satuan; recipe.manage untuk barang dan satuan', async () => {
    const r = await h.p([barang('u-h', 'harga', 'productUnits'), barang('p-h', 'harga'), barang('p-r', 'rac'), barang('u-r', 'rac', 'productUnits'), barang('c-r', 'rac', 'categories')]);
    expect(r.rejected.map((x) => x.id).sort()).toEqual(['c-r', 'p-h']);
  });
  it('kiriman campuran: penjualan tetap masuk, yang ditolak berisi versi induk (atau null)', async () => {
    await h.p([barang('p-ada', 'owner')]);
    const lama = (await h.all('products'))[0];
    const r = await h.p([jual('s1'), barang('p-ada', 'kasir'), barang('p-baru', 'kasir')].map((c) => (c.r.id === 'p-ada' ? { ...c, r: { ...c.r, nama: 'Diubah kasir', updatedAt: Date.now() + 5000 } } : c)));
    expect(r.accepted).toBe(1);
    expect(await ada('sales')).toEqual(['s1']);
    const byId = Object.fromEntries(r.rejected.map((x) => [x.id, x]));
    expect(byId['p-baru']).toMatchObject({ t: 'products', r: null });
    expect(byId['p-ada'].r).toMatchObject({ id: 'p-ada', nama: lama.nama, olehId: 'owner' });
    expect((await h.all('products')).map((x) => x.nama)).toEqual(['p-ada']);
  });
  it('akun dan peran di kiriman yang sama dihitung', async () => {
    const r = await h.p([akun('baru-apo', { roles: ['apoteker'] }), barang('p-b', 'baru-apo')]);
    expect(r.rejected).toEqual([]);
    expect(await ada('products')).toEqual(['p-b']);
  });
  it('bootstrap: belum ada pemilik di mana pun, kiriman diterima', async () => {
    const baru = await buka();
    const r = await baru.p([barang('p-awal', undefined), barang('c-awal', undefined, 'categories')]);
    expect(r.rejected).toEqual([]);
    expect(r.accepted).toBe(2);
    baru.close();
  });
  it('tabel lain tidak diperiksa', async () => {
    const r = await h.p([{ t: 'suppliers', r: row({ id: 'sp1', nama: 'PBF' }) }]);
    expect(r).toMatchObject({ accepted: 1, rejected: [] });
  });
});
