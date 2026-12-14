// Persiapan apotek baru oleh superadmin, dari data kosong sampai pemilik membuat PIN dan jualan pertama.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import { checkIntegrity } from '../server/integrity.mjs';
import { effectivePerms } from '../src/lib/perms';
import { kodeTotp } from '../src/lib/totp';

let dbm: any, s: any, core: any, laci: any, brg: any, m: any;
const set = () => dbm.db.settings.get('main');
const masalah = async () => { const rows: Record<string, any[]> = {}; for (const t of dbm.TABLE_NAMES) rows[t] = await dbm.db[t].toArray(); return checkIntegrity({ all: (t: string) => rows[t] || [] }).problems; };
let SA: any;

beforeAll(async () => {
  dbm = await import('../src/db'); await dbm.initDb('apotek-setup-test');
  s = await import('../src/lib/setup'); core = await import('../src/lib/core'); laci = await import('../src/lib/laci'); brg = await import('../src/lib/barang'); m = await import('../src/lib/masuk');
});

describe('persiapan apotek', () => {
  it('nama apotek lebih dulu, beserta data dasar tanpa barang contoh', async () => {
    await expect(s.simpanApotek({ namaApotek: ' ', alamat: '', telepon: '' })).rejects.toThrow('nama apotek');
    expect(await set()).toBeUndefined();
    await s.simpanApotek({ namaApotek: 'Apotek', alamat: '', telepon: '' });
    await s.simpanApotek({ namaApotek: ' Apotek Wati ', alamat: 'Jl. Melati 3', telepon: '' });
    expect([(await set()).namaApotek, (await set()).setup.langkah, await dbm.db.roles.count() > 0]).toEqual(['Apotek Wati', 2, true]);
    for (const t of ['products', 'suppliers', 'members', 'sales', 'cashMoves']) expect(await dbm.db[t].count()).toBe(0);
  });
  it('superadmin: username dan PIN 6 angka yang tidak mudah ditebak', async () => {
    await expect(s.simpanSuper({ username: 'a b', pin: '482913', ulang: '482913' })).rejects.toThrow('Username');
    await expect(s.simpanSuper({ username: 'superadmin', pin: '4829', ulang: '4829' })).rejects.toThrow('6 angka');
    for (const p of ['111111', '123456', '654321']) await expect(s.simpanSuper({ username: 'superadmin', pin: p, ulang: p })).rejects.toThrow('mudah ditebak');
    await expect(s.simpanSuper({ username: 'superadmin', pin: '482913', ulang: '482914' })).rejects.toThrow('tidak sama');
    expect(await dbm.db.users.count()).toBe(0);
    SA = await s.simpanSuper({ username: 'superadmin', pin: '482913', ulang: '482913' });
    const lagi = await s.simpanSuper({ username: 'teknisi', pin: '739104', ulang: '739104' });
    expect([lagi.id, lagi.totp]).toEqual([SA.id, SA.totp]);
    expect(await dbm.db.users.count()).toBe(1);
  });
  it('authenticator baru aktif setelah satu kode cocok', async () => {
    await expect(s.pasangAuthenticator('000000')).rejects.toThrow('Kode salah');
    expect((await dbm.db.users.get(SA.id)).totpAktif).toBe(false);
    await s.pasangAuthenticator(await kodeTotp(SA.totp));
    expect((await set()).setup.langkah).toBe(4);
  });
  it('pemilik dan karyawan hanya dibuatkan username, tanpa PIN, dengan izin sesuai tugasnya', async () => {
    await expect(s.simpanPemilik('teknisi', SA)).rejects.toThrow('sudah dipakai');
    await s.simpanPemilik('wati', SA);
    const w = await s.simpanPemilik('bu.wati', SA);
    expect([w.nama, w.pin, w.isOwner]).toEqual(['Bu Wati', null, true]);
    const t = await s.simpanKaryawan({ username: 'Tono', peran: 'kasir' }, SA);
    await expect(s.simpanKaryawan({ username: 'tono', peran: 'kasir' }, SA)).rejects.toThrow('sudah dipakai');
    expect([...effectivePerms(t, await dbm.db.roles.toArray())]).toEqual(['sale.create']);
    const x = await s.simpanKaryawan({ username: 'salah', peran: 'kasir' }, SA);
    await s.hapusKaryawan(x.id, SA); await s.hapusKaryawan(w.id, SA);
    expect((await dbm.db.users.toArray()).map((u: any) => u.username).sort()).toEqual(['bu.wati', 'teknisi', 'tono']);
    await s.simpanStruk({ lebarKertas: 80, footerStruk: 'Semoga sehat' }); await s.selesaiSetup(SA);
    const k = await set();
    expect([k.setup, k.namaApotek, k.lebarKertas]).toEqual([undefined, 'Apotek Wati', 80]);
  });
  it('pemilik membuat PIN, mengisi laci, barang pertama, jualan pertama; pembukuannya cocok', async () => {
    const w = await m.cariAkun('BU.WATI'); await m.buatPin(w.id, '604218');
    await expect(m.buatPin(w.id, '999111')).rejects.toThrow('sudah dibuat');
    const BU = { id: w.id, nama: w.nama };
    await laci.isiLaci(500000, BU);
    const p = await brg.saveProduct({ nama: 'Paracetamol', golongan: 'Bebas', tipe: 'obat', aktif: true }, [{ id: 'a', nama: 'pcs', isiPcs: 1, hargaJual: 1000 }], BU);
    await core.addStock([{ productId: p.id, nama: p.nama, unitNama: 'pcs', isiPcs: 1, qty: 20, harga: 500, ed: '2030-01-01' }], BU);
    await core.createSale({ items: [{ productId: p.id, nama: p.nama, unitNama: 'pcs', isiPcs: 1, qty: 2, hargaSatuan: 1000, diskonPromo: 0, diskonMember: 0 }], diskonManual: 0, metodeBayar: 'tunai', dibayar: 2000, actor: BU });
    expect(await laci.saldoLaci()).toBe(502000);
    expect(await masalah()).toEqual([]);
  });
  it('data buatan sendiri dari versi sebelumnya tetap utuh; hanya akun dan persiapannya diulang', async () => {
    await s.sesuaikanDemoLama(); expect((await set()).setup).toBeUndefined();
    const { versi, ...lama } = await set();
    await dbm.db.settings.put(lama); await dbm.db.users.delete(SA.id);
    const w = await m.cariAkun('bu.wati'); await dbm.db.users.put({ ...w, pin: '4321' });
    await s.sesuaikanDemoLama();
    expect((await set()).setup).toEqual({ langkah: 1 });
    expect((await dbm.db.users.get(w.id)).pin).toBe(null);
    expect([await dbm.db.sales.count(), await dbm.db.products.count()]).toEqual([1, 1]);
    const baru = await s.simpanSuper({ username: 'superadmin', pin: '482913', ulang: '482913' });
    expect([baru.isSuper, (await set()).namaApotek]).toEqual([true, 'Apotek Wati']);
  });
  it('persiapan urutan lama yang belum punya nama apotek kembali ke langkah pertama; yang sudah punya dilanjutkan', async () => {
    const k = await set();
    await dbm.db.settings.put({ ...k, setup: { langkah: 4 } }); await s.sesuaikanDemoLama(); expect((await set()).setup.langkah).toBe(4);
    await dbm.db.settings.put({ ...k, namaApotek: '', setup: { langkah: 2 } }); await s.sesuaikanDemoLama(); expect((await set()).setup.langkah).toBe(1);
    await dbm.db.settings.put(k);
  });
  it('data contoh versi lama dibuang', async () => {
    const { versi, mulaiAt, ...lama } = await set(); await dbm.db.settings.put({ ...lama, seedVersion: 7 });
    await s.sesuaikanDemoLama();
    for (const t of dbm.TABLE_NAMES) expect(await dbm.db[t].count()).toBe(0);
  });
});
