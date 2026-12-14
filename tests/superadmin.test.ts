// Masuk (PIN, authenticator, batas salah) serta perawatan oleh superadmin.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { PERMS, effectivePerms } from '../src/lib/perms';
import { cocokTotp, kodeTotp, alamatTotp } from '../src/lib/totp';

let dbm: any, sa: any, s: any, m: any, izin: any, brg: any, A: any, W: any;
beforeAll(async () => {
  dbm = await import('../src/db'); await dbm.initDb('apotek-super-test');
  sa = await import('../src/lib/superadmin'); s = await import('../src/lib/setup'); m = await import('../src/lib/masuk'); izin = await import('../src/lib/izin'); brg = await import('../src/lib/barang');
  await s.simpanApotek({ namaApotek: 'Apotek Wati', alamat: '', telepon: '' });
  A = await s.simpanSuper({ username: 'superadmin', pin: '482913', ulang: '482913' });
  await s.pasangAuthenticator(await kodeTotp(A.totp));
  W = await s.simpanPemilik('wati', A);
});
afterEach(() => vi.useRealTimers());

describe('authenticator', () => {
  it('cocok dengan contoh resmi RFC 6238', async () => {
    const R = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890"
    expect(await kodeTotp(R, 59000)).toBe('287082');
    expect(await kodeTotp(R, 1111111109000)).toBe('081804');
    expect(await kodeTotp(R, 2000000000000)).toBe('279037');
    expect(await cocokTotp(R, '287082', 59000 + 30000)).toBe(true);
    expect(await cocokTotp(R, '287082', 59000 + 90000)).toBe(false);
    expect(alamatTotp(R, 'a', 'Apotek X')).toBe(`otpauth://totp/Apotek%20X:a?secret=${R}&issuer=Apotek%20X`);
    expect(alamatTotp(R, 'a', 'Apotek: X & Y')).toBe(`otpauth://totp/Apotek%20%20X%20%26%20Y:a?secret=${R}&issuer=Apotek%20%20X%20%26%20Y`);
  });
});

describe('masuk', () => {
  it('username yang tidak ada dan akun tanpa PIN dijawab sama dengan PIN salah', async () => {
    await expect(m.cobaPin('siapa', '604218')).rejects.toThrow('Username atau PIN salah');
    await expect(m.cobaPin('wati', '604218')).rejects.toThrow('Username atau PIN salah');
  });
  it('PIN benar masuk; lima kali salah dikunci semenit walau PIN berikutnya benar', async () => {
    await m.buatPin(W.id, '604218');
    expect((await m.cobaPin(' WATI ', '604218')).id).toBe(W.id);
    for (let i = 0; i < 5; i++) await expect(m.cobaPin('wati', '000001')).rejects.toThrow('salah');
    await expect(m.cobaPin('wati', '604218')).rejects.toThrow('Terlalu banyak');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 61000 });
    expect((await m.cobaPin('wati', '604218')).id).toBe(W.id);
  });
  it('superadmin butuh kode; mengulang PIN benar tidak menghapus hitungan kode salah', async () => {
    const u = await m.cobaPin('superadmin', '482913');
    expect([u.totpAktif, effectivePerms(u, []).size]).toEqual([true, PERMS.length]);
    for (let i = 0; i < 4; i++) { await expect(m.cobaKode('superadmin', 'xxxxxx')).rejects.toThrow('Kode salah'); await m.cobaPin('superadmin', '482913'); }
    await expect(m.cobaKode('superadmin', 'xxxxxx')).rejects.toThrow('Kode salah');
    await expect(m.cobaPin('superadmin', '482913')).rejects.toThrow('Terlalu banyak');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 61000 });
    expect((await m.cobaKode('superadmin', await kodeTotp(A.totp))).id).toBe(A.id);
  });
});

describe('perawatan', () => {
  it('superadmin tidak muncul sebagai pemberi izin karyawan', async () => {
    expect((await izin.approversOf('stock.adjust')).map((x: any) => x.username)).toEqual(['wati']);
  });
  it('cadangan tidak memuat PIN dan rahasia; pemulihan menjaga superadmin dan PIN perangkat ini', async () => {
    await brg.saveProduct({ nama: 'Paracetamol', golongan: 'Bebas', tipe: 'obat', aktif: true }, [{ id: 'a', nama: 'pcs', isiPcs: 1, hargaJual: 1000 }], A);
    const teks = await sa.buatCadangan(A);
    for (const x of ['604218', '482913', A.totp]) expect(teks).not.toContain(x);
    for (const x of ['bukan json', '{}', '{"app":"apotek","tabel":{"users":[],"settings":[],"asing":[]}}', '{"app":"apotek","tabel":{"users":[{}],"settings":[]}}']) expect(() => sa.bacaCadangan(x)).toThrow();
    await dbm.db.products.clear();
    await sa.pulihkanCadangan(sa.bacaCadangan(teks), A);
    expect((await dbm.db.products.toArray()).map((p: any) => p.nama)).toEqual(['Paracetamol']);
    expect((await dbm.db.users.toArray()).map((u: any) => [u.username, u.pin, !!u.totp]).sort()).toEqual([['superadmin', '482913', true], ['wati', '604218', false]]);
  });
  it('pemeriksaan data menemukan stok yang tidak cocok', async () => {
    expect((await sa.periksaData()).count).toBe(0);
    await dbm.db.stockBatches.put({ id: 'x', productId: 'p', qtyPcs: 5, ed: '2030-01-01', updatedAt: 1 });
    expect((await sa.periksaData()).problems[0].kind).toBe('stok-tidak-cocok');
  });
});
