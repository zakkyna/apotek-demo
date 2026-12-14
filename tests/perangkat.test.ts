// Perangkat: nama otomatis dari browser dan sistemnya, kode yang tetap, dan akun yang masuk di sana.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import { jenisPerangkat } from '../src/lib/perangkat';

const CHROME = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0';
const UA = {
  chromeMac: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${CHROME} Safari/537.36`,
  chromeWin: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME} Safari/537.36`,
  edgeWin: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME} Safari/537.36 Edg/143.0.0.0`,
  firefoxWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0',
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  android: `Mozilla/5.0 (Linux; Android 10; K) ${CHROME} Mobile Safari/537.36`,
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
};
let dbm: any, p: any, core: any;
const A = { id: 'a', nama: 'Bu Wati' }, B = { id: 'b', nama: 'Tono' };
beforeAll(async () => { dbm = await import('../src/db'); await dbm.initDb('apotek-perangkat-test'); p = await import('../src/lib/perangkat'); core = await import('../src/lib/core'); });

describe('perangkat', () => {
  it('jenis dikenali dari browser, sistem, dan cara membukanya', () => {
    expect(Object.values(UA).map((u) => jenisPerangkat(u))).toEqual(['chrome-macos', 'chrome-windows', 'edge-windows', 'mozilla-windows', 'safari-macos', 'browser-android', 'browser-ios']);
    expect(jenisPerangkat(UA.android, { terpasang: true })).toBe('webapp-android');
    expect(jenisPerangkat(UA.safariMac, { layarSentuh: true })).toBe('browser-ios');
    expect(jenisPerangkat(UA.chromeWin, { aplikasi: true })).toBe('aplikasi-windows');
  });
  it('nomor mengikuti jenis yang sama, walau yang lama sudah diganti namanya; dibuka lagi tidak mendaftar ulang', async () => {
    const baris = (id: string, jenis: string, urut: number, nama: string) => dbm.put('devices', { id, jenis, urut, nama });
    await baris('AAA', 'chrome-windows', 1, 'Kasir depan'); await baris('BBB', 'mozilla-windows', 1, 'mozilla1-windows');
    const d = await p.daftarPerangkat('chrome-windows');
    expect([d.id, d.nama]).toEqual([dbm.deviceCode(), 'chrome2-windows']);
    await p.daftarPerangkat('chrome-windows'); await p.daftarPerangkat('browser-windows');
    expect((await dbm.db.devices.toArray()).map((x: any) => x.nama).sort()).toEqual(['Kasir depan', 'chrome2-windows', 'mozilla1-windows']);
  });
  it('dipasang di layar utama menjadi webapp, kecuali namanya sudah diganti orang', async () => {
    expect((await p.daftarPerangkat('webapp-android')).nama).toBe('webapp1-android');
    await p.gantiNamaPerangkat(dbm.deviceCode(), ' HP Tono ', A);
    expect((await p.daftarPerangkat('webapp-ios')).nama).toBe('HP Tono');
  });
  it('nama bisa diganti, tidak boleh kosong atau kembar, dan kode di struk tetap', async () => {
    const kode = dbm.deviceCode();
    await expect(p.gantiNamaPerangkat(kode, '  ', A)).rejects.toThrow('Isi nama');
    await expect(p.gantiNamaPerangkat(kode, 'kasir DEPAN', A)).rejects.toThrow('sudah dipakai');
    await p.gantiNamaPerangkat(kode, 'Kasir belakang', A);
    expect([dbm.deviceCode(), (await core.nextStrukNo()).split('-')[0]]).toEqual([kode, kode]);
    expect((await dbm.db.activityLogs.where('aksi').equals('Ganti nama perangkat').toArray()).map((x: any) => x.perubahan[0])).toContainEqual({ label: 'Nama', lama: 'HP Tono', baru: 'Kasir belakang' });
  });
  it('menampilkan akun yang sedang dan pernah masuk di tiap perangkat', async () => {
    const log = (deviceId: string, o: any, aksi: string, createdAt: number) => dbm.db.activityLogs.put({ id: `${deviceId}${aksi}${createdAt}`, deviceId, userId: o.id, userNama: o.nama, aksi, createdAt, updatedAt: createdAt, syncStatus: 'local' });
    await log('AAA', A, 'Masuk', 1000); await log('AAA', A, 'Keluar', 2000); await log('AAA', B, 'Masuk', 3000); await log('AAA', B, 'Penjualan', 4000);
    await log('BBB', B, 'Masuk', 1500); await log('BBB', B, 'Keluar', 1600);
    const d = Object.fromEntries((await p.daftarPerangkatAkun(A)).map((x: any) => [x.id, x]));
    expect(d.AAA.akun.map((x: any) => [x.nama, x.sedangMasuk])).toEqual([['Tono', true], ['Bu Wati', false]]);
    expect(d.AAA.terakhirAt).toBe(4000);
    expect(d.BBB.akun.map((x: any) => [x.nama, x.sedangMasuk])).toEqual([['Tono', false]]);
    expect(d[dbm.deviceCode()].akun.map((x: any) => [x.nama, x.sedangMasuk])).toEqual([['Bu Wati', true]]);
  });
});
