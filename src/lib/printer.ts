/*
 * Printer thermal ESC/POS lewat Web Bluetooth atau WebUSB (Chrome/Edge di PC dan Android).
 * Safari iPhone tidak mendukung keduanya; di sana dan di dalam frame yang memblokir,
 * aplikasi memakai dialog print browser atau pratinjau struk di layar.
 */
import { rp, jam, tgl } from './fmt';
import { metodeNama } from './core';
import { cfg, reportUrl, checkCode } from './fraud';

type Conn = { kind: 'bluetooth' | 'usb'; name: string; write: (d: Uint8Array) => Promise<void> };
let conn: Conn | null = null;
const listeners = new Set<() => void>();
export const printerState = () => conn;
export const onPrinter = (f: () => void) => { listeners.add(f); return () => listeners.delete(f); };
const emit = () => listeners.forEach((f) => f());

export const support = {
  bluetooth: typeof navigator !== 'undefined' && 'bluetooth' in navigator,
  usb: typeof navigator !== 'undefined' && 'usb' in navigator,
};

const BT_SERVICES = ['000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '49535343-fe7d-4ae5-8fa9-9fafd205e455', '0000ff00-0000-1000-8000-00805f9b34fb'];

export async function connectBluetooth() {
  const nav: any = navigator;
  if (!nav.bluetooth) throw new Error('Bluetooth tidak bisa dipakai di sini. Buka aplikasi di Chrome.');
  const dev = await nav.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICES });
  const server = await dev.gatt.connect();
  let ch: any = null;
  for (const s of await server.getPrimaryServices()) {
    for (const c of await s.getCharacteristics()) if (c.properties.write || c.properties.writeWithoutResponse) { ch = c; break; }
    if (ch) break;
  }
  if (!ch) throw new Error('Printer ini tidak cocok. Coba printer lain.');
  conn = {
    kind: 'bluetooth', name: dev.name || 'Printer Bluetooth',
    write: async (d) => { for (let i = 0; i < d.length; i += 100) { const part = d.slice(i, i + 100); ch.writeValueWithoutResponse ? await ch.writeValueWithoutResponse(part) : await ch.writeValue(part); } },
  };
  dev.addEventListener('gattserverdisconnected', () => { conn = null; emit(); });
  emit();
  return conn.name;
}

export async function connectUsb() {
  const nav: any = navigator;
  if (!nav.usb) throw new Error('Kabel USB tidak bisa dipakai di sini. Buka aplikasi di Chrome.');
  const dev = await nav.usb.requestDevice({ filters: [] });
  await dev.open();
  if (dev.configuration === null) await dev.selectConfiguration(1);
  let ep: any = null, ifNum = 0;
  for (const itf of dev.configuration.interfaces) for (const alt of itf.alternates) for (const e of alt.endpoints) if (e.direction === 'out' && !ep) { ep = e; ifNum = itf.interfaceNumber; }
  if (!ep) throw new Error('Printer ini tidak cocok. Coba printer lain.');
  await dev.claimInterface(ifNum);
  conn = { kind: 'usb', name: dev.productName || 'Printer USB', write: async (d) => { await dev.transferOut(ep.endpointNumber, d); } };
  emit();
  return conn.name;
}
export function disconnect() { conn = null; emit(); }

// ---------- ESC/POS ----------
const enc = (s: string) => new Uint8Array([...s.normalize('NFD').replace(/[̀-ͯ]/g, '')].map((c) => (c.charCodeAt(0) < 128 ? c.charCodeAt(0) : 63)));
class Esc {
  b: number[] = [];
  raw(...x: number[]) { this.b.push(...x); return this; }
  text(s: string) { this.b.push(...enc(s)); return this; }
  line(s = '') { return this.text(s + '\n'); }
  align(a: 0 | 1 | 2) { return this.raw(0x1b, 0x61, a); }
  bold(on: boolean) { return this.raw(0x1b, 0x45, on ? 1 : 0); }
  big(on: boolean) { return this.raw(0x1d, 0x21, on ? 0x11 : 0); }
  /** QR model 2, ukuran modul m, koreksi galat M. */
  qr(data: string, m = 5) {
    const d = enc(data); const len = d.length + 3;
    return this.raw(0x1d, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0, 0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x43, m, 0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31,
      0x1d, 0x28, 0x6b, len & 0xff, len >> 8, 0x31, 0x50, 0x30, ...d, 0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30);
  }
  /** Buka laci kas lewat printer (pin 2). */
  drawer() { return this.raw(0x1b, 0x70, 0x00, 0x19, 0xfa); }
  ean13(code: string) { return this.raw(0x1d, 0x68, 60, 0x1d, 0x77, 2, 0x1d, 0x48, 2, 0x1d, 0x6b, 2, ...enc(code.slice(0, 12)), 0); }
  bytes() { return new Uint8Array([0x1b, 0x40, ...this.b, 0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00]); }
}

export type RLine = { t: string; b?: boolean; c?: boolean; big?: boolean; qr?: string };

/** Pecah tulisan panjang jadi beberapa baris selebar W. Kata yang lebih panjang dari W ikut dipotong. */
function wrap(text: string, W: number) {
  const out: string[] = []; let cur = '';
  for (const w of text.split(/\s+/).flatMap((x) => x.match(new RegExp(`.{1,${W}}`, 'g')) || [])) {
    if (!cur) cur = w; else if ((cur + ' ' + w).length <= W) cur += ' ' + w; else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  return out;
}

/** Baris-baris struk sebagai teks lebar tetap, dipakai untuk ESC/POS dan pratinjau. */
export function receiptLines(sale: any, settings: any, reprint = false) {
  const W = settings?.lebarKertas === 80 ? 48 : 32;
  const lr = (l: string, r: string) => { const sp = W - l.length - r.length; return sp >= 1 ? l + ' '.repeat(sp) + r : l.slice(0, W - r.length - 1) + ' ' + r; };
  const center = (s: string, w = W) => ' '.repeat(Math.max(0, Math.floor((w - s.length) / 2))) + s;
  const dash = '-'.repeat(W);
  const c = cfg(settings);
  const L: RLine[] = [];
  const nama = settings?.namaApotek || 'Apotek';
  // Huruf besar (lebar ganda) hanya muat W/2 karakter.
  L.push({ t: nama, b: true, c: true, big: nama.length <= W / 2 });
  if (settings?.alamat) L.push({ t: settings.alamat, c: true });
  if (settings?.telepon) L.push({ t: 'Telp ' + settings.telepon, c: true });
  if (reprint) L.push({ t: '*** CETAK ULANG ***', c: true, b: true });
  if (sale.status === 'void') L.push({ t: '*** VOID ***', c: true, b: true });
  L.push({ t: dash });
  L.push({ t: lr('No', sale.noStruk) }, { t: lr('Waktu', jam(sale.createdAt)) }, { t: lr('Kasir', String(sale.kasirNama).slice(0, W - 7)), b: true });
  if (sale.memberNama) L.push({ t: lr('Member', `${sale.memberNama}`.slice(0, W - 8)) });
  L.push({ t: dash });
  for (const i of sale.items) {
    L.push({ t: i.nama.slice(0, W) });
    L.push({ t: lr(`  ${i.qty} ${i.unitNama} x ${rp(i.hargaSatuan)}`, rp(i.gross)) });
    for (const ed of [...new Set((i.batchAlloc || []).map((a: any) => a.ed))].sort() as string[]) L.push({ t: `  Kedaluwarsa ${tgl(ed)}` });
    if (i.diskonPromo) {
      L.push({ t: `  ${i.promoNama || 'Promo'}`.slice(0, W) });
      L.push({ t: `  Harga normal ${rp(i.gross)}`.slice(0, W) });
      L.push({ t: lr('  Hemat', '-' + rp(i.diskonPromo)) });
    }
    if (i.diskonMember) L.push({ t: lr(`  Diskon member`, '-' + rp(i.diskonMember)) });
  }
  L.push({ t: dash });
  L.push({ t: lr('Subtotal', rp(sale.subtotal)) });
  const disc = sale.diskonPromo + sale.diskonMember;
  if (disc) L.push({ t: lr('Diskon promo/member', '-' + rp(disc)) });
  if (sale.diskonManual) L.push({ t: lr('Diskon tambahan', '-' + rp(sale.diskonManual)) });
  L.push({ t: 'TOTAL BAYAR', b: true, c: true });
  L.push({ t: rp(sale.total), b: true, c: true, big: rp(sale.total).length <= W / 2 });
  L.push({ t: lr(metodeNama(sale.metodeBayar), rp(sale.dibayar)) });
  if (sale.metodeBayar === 'tunai') L.push({ t: lr('Kembali', rp(sale.kembali)), b: true });
  if (sale.refBayar) L.push({ t: lr('Ref', String(sale.refBayar).slice(0, W - 5)) });
  if (disc + (sale.diskonManual || 0) > 0) L.push({ t: lr('Anda hemat', rp(disc + (sale.diskonManual || 0))) });
  L.push({ t: dash });
  if (sale.status !== 'void' && c.kalimatKompensasi.trim()) {
    L.push({ t: c.kalimatKompensasi, c: true });
    L.push({ t: '', qr: reportUrl(sale, settings) });
    L.push({ t: 'Kode cek ' + checkCode(sale), c: true });
    L.push({ t: dash });
  }
  for (const f of String(settings?.footerStruk || 'Terima kasih').split('\n')) L.push({ t: f, c: true });
  // Semua tulisan di tengah (nama, alamat, tulisan bawah) dilipat supaya tidak melebihi kertas.
  const lipat = (l: RLine) => { const w = l.big ? W / 2 : W; return l.t.length > w ? wrap(l.t, w).map((t) => ({ ...l, t: center(t, w) })) : [{ ...l, t: center(l.t, w) }]; };
  return { W, lines: L.flatMap((l) => (l.c ? lipat(l) : [l])) };
}

/** Cetak struk. Laci kas ikut dibuka hanya untuk transaksi tunai yang baru selesai. */
export async function printReceipt(sale: any, settings: any, reprint = false) {
  if (!conn) throw new Error('Printer belum terhubung.');
  const { lines } = receiptLines(sale, settings, reprint);
  const e = new Esc();
  if (!reprint && sale.metodeBayar === 'tunai' && sale.status === 'selesai' && cfg(settings).bukaLaci) e.drawer();
  for (const l of lines) {
    if (l.qr) { e.bold(false).big(false).align(1).qr(l.qr).line('').align(0); continue; }
    e.bold(!!l.b).big(!!l.big).align(0).line(l.t);
  }
  e.bold(false).big(false);
  await conn.write(e.bytes());
}

export async function printLabel(p: { nama: string; unitNama: string; harga: number; barcode: string }, copies = 1) {
  if (!conn) throw new Error('Printer belum terhubung.');
  const e = new Esc();
  for (let i = 0; i < copies; i++) e.align(1).bold(true).line(p.nama.slice(0, 32)).bold(false).line(`${p.unitNama} ${rp(p.harga)}`).ean13(p.barcode).line('');
  await conn.write(e.bytes());
}

export async function testPrint(settings: any) {
  if (!conn) throw new Error('Printer belum terhubung.');
  const e = new Esc();
  e.align(1).bold(true).line(settings?.namaApotek || 'Apotek').bold(false).line('Tes printer berhasil').line(new Date().toLocaleString('id-ID'));
  await conn.write(e.bytes());
}

/** Cetak lewat dialog print browser (fallback). Mengembalikan false bila diblokir. */
export function browserPrint(html: string) {
  // Aplikasi desktop: cetak langsung ke printer ber-driver yang dipilih di Pengaturan, tanpa dialog.
  const dk = (globalThis as any).apotekDesktop;
  const dn = dk && globalThis.localStorage?.getItem('apotek.desktopPrinter');
  if (dk && dn) {
    dk.printHtml(`<!DOCTYPE html><html><head><style>@page{margin:0}body{margin:0;padding:2mm;font:12px/1.35 monospace;white-space:pre}</style></head><body>${html}</body></html>`, { deviceName: dn })
      .then((r: any) => { if (!r?.ok) console.error('cetak desktop gagal', r?.error); });
    return true;
  }
  try {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    const d = f.contentDocument!;
    d.open();
    d.write(`<!DOCTYPE html><html><head><style>@page{margin:0}body{margin:0;padding:4mm;font:12px/1.35 monospace;white-space:pre}</style></head><body>${html}</body></html>`);
    d.close();
    f.contentWindow!.focus();
    f.contentWindow!.print();
    setTimeout(() => f.remove(), 2000);
    return true;
  } catch { return false; }
}
