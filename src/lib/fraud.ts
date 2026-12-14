/*
 * Pencegahan kecurangan kasir (tanpa CCTV).
 * Semua ambang diatur pemilik di Pengaturan. Nilai awalnya kosong (belum ditentukan);
 * selama kosong, aturan yang memakainya tidak dijalankan.
 */
import { db, put, now, store, uid } from '../db';
import { ymd, startOfDay } from './fmt';
import { logActivity, type Actor } from './core';

export const DEFAULT_KALIMAT = 'Jika barang atau total yang Anda bayar tidak sesuai struk, Anda berhak mendapat kompensasi. Silakan scan QR';

export type FraudCfg = {
  menitSusulan: number | null;
  voucherNilai: number | null;
  batasKlaimBulan: number | null;
  batasLaporWA: number | null;
  strukPerGulungan: number | null;
  peringatanSisaStruk: number | null;
  linkLapor: string;
  kalimatKompensasi: string;
  bukaLaci: boolean;
};

const n = (v: any) => (v === '' || v === null || v === undefined || isNaN(Number(v)) || Number(v) <= 0 ? null : Number(v));

export function cfg(settings: any): FraudCfg {
  const f = settings?.fraud || {};
  return {
    menitSusulan: n(f.menitSusulan),
    voucherNilai: n(f.voucherNilai),
    batasKlaimBulan: n(f.batasKlaimBulan),
    batasLaporWA: n(f.batasLaporWA),
    strukPerGulungan: n(f.strukPerGulungan),
    peringatanSisaStruk: n(f.peringatanSisaStruk),
    linkLapor: String(f.linkLapor || '').trim(),
    kalimatKompensasi: String(f.kalimatKompensasi ?? DEFAULT_KALIMAT),
    bukaLaci: f.bukaLaci !== false,
  };
}

/** Kode cek pendek di QR, supaya nomor struk tidak bisa ditebak begitu saja. */
export const checkCode = (sale: any) => String(sale.id).replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase();

export function reportUrl(sale: any, settings: any) {
  const c = cfg(settings);
  let base = c.linkLapor;
  if (!base) { try { base = location.href.split('#')[0]; } catch { base = ''; } }
  return `${base}#lapor/${encodeURIComponent(sale.noStruk)}?k=${checkCode(sale)}`;
}

// ---------- Kertas struk (per perangkat, karena printernya per perangkat) ----------
export const paperUsed = () => Number(store.get('strukTerpakai') || 0);
export const addPaper = () => store.set('strukTerpakai', String(paperUsed() + 1));
export const resetPaper = () => store.set('strukTerpakai', '0');
/** Sisa struk di gulungan, atau null bila jumlah struk per gulungan belum diatur. */
export function paperLeft(settings: any) {
  const c = cfg(settings);
  return c.strukPerGulungan ? c.strukPerGulungan - paperUsed() : null;
}
export function paperLow(settings: any) {
  const c = cfg(settings), left = paperLeft(settings);
  return left !== null && c.peringatanSisaStruk !== null && left <= c.peringatanSisaStruk;
}

// ---------- Barang promo ----------
/** Barang promo = baris yang kena promo khusus produk (bukan promo yang berlaku untuk semua barang). */
export function isPromoItem(i: any, promos: any[]) {
  if (!(i.diskonPromo > 0)) return false;
  const cak = i.promoCakupan || promos.find((p) => p.nama === i.promoNama)?.cakupan;
  return cak === 'produk';
}

// ---------- Shift dan tutup kas buta ----------
export async function currentShift(userId: string) {
  return db.shifts.where('kasirId').equals(userId).filter((s) => s.status === 'buka').first();
}
/** modalAwal null = uang awal laci belum diisi. Boleh menyusul selama shift, tapi wajib sebelum tutup shift. */
export async function openShift(actor: Actor, modalAwal: number | null) {
  const s = await put('shifts', { kasirId: actor.id, kasirNama: actor.nama, modalAwal, mulaiAt: now(), status: 'buka' });
  await logActivity(actor, 'Buka shift', modalAwal === null ? 'uang awal laci belum diisi' : `modal awal ${modalAwal}`);
  return s;
}
/** Shift dibuka sendiri saat kasir melayani pembeli pertama. */
export async function ensureShift(actor: Actor) {
  return (await currentShift(actor.id)) || openShift(actor, null);
}
export async function setOpeningCash(actor: Actor, modalAwal: number) {
  const s = await currentShift(actor.id);
  if (!s) return openShift(actor, modalAwal);
  if (s.modalAwal !== null) throw new Error('Uang awal laci sudah diisi.');
  const r = await put('shifts', { ...s, modalAwal, modalAwalAt: now() });
  await logActivity(actor, 'Isi uang awal laci', `modal awal ${modalAwal}`);
  return r;
}
/** Uang tunai yang seharusnya ada di laci untuk shift ini. */
export async function expectedCash(shift: any, until = now()) {
  const sales = await db.sales.where('createdAt').between(shift.mulaiAt, until, true, true).toArray();
  const masuk = sales.filter((s) => s.kasirId === shift.kasirId && s.status === 'selesai' && s.metodeBayar === 'tunai').reduce((a, s) => a + s.total, 0);
  const rets = await db.returns.where('createdAt').between(shift.mulaiAt, until, true, true).toArray();
  const keluar = rets.filter((r) => r.userId === shift.kasirId).reduce((a, r) => a + r.total, 0);
  return (shift.modalAwal ?? 0) + masuk - keluar;
}
export async function closeShift(open: any, hitung: number, actor: Actor) {
  const shift = (await db.shifts.get(open.id)) || open;
  if (shift.modalAwal === null) throw new Error('Isi uang awal laci dulu.');
  const t = now();
  const seharusnya = await expectedCash(shift, t);
  await put('shifts', { ...shift, status: 'tutup', tutupAt: t, hitung, seharusnya, selisih: hitung - seharusnya, ditutupOleh: actor.nama });
  await logActivity(actor, 'Tutup shift', `uang dihitung ${hitung}`);
}

// ---------- Laporan pelanggan ----------
export const KATEGORI: Record<string, string> = { lebih: 'Barang lebih dari struk', bayar_lebih: 'Bayar lebih dari struk' };

const monthKey = (t: number) => ymd(t).slice(0, 7);
export async function claimsThisMonth(wa: string) {
  const all = await db.reports.where('wa').equals(wa).toArray();
  return all.filter((r) => monthKey(r.createdAt) === monthKey(now())).length;
}

export async function submitReport(r: Record<string, any>, settings: any) {
  const c = cfg(settings);
  if (c.batasKlaimBulan !== null && (await claimsThisMonth(r.wa)) >= c.batasKlaimBulan) {
    throw new Error('Nomor WhatsApp ini sudah mencapai batas laporan bulan ini.');
  }
  const rec = await put('reports', { ...r, status: 'baru' });
  await logActivity(null, 'Laporan pelanggan masuk', `${r.noStruk} · ${KATEGORI[r.kategori] || r.kategori}`);
  return rec;
}

export async function decideReport(report: any, aksi: 'voucher' | 'kembali' | 'tolak', actor: Actor, extra: { nilai?: number; catatan?: string } = {}) {
  if (aksi === 'voucher') {
    const kode = 'V' + uid().replace(/[^a-z0-9]/gi, '').slice(0, 7).toUpperCase();
    await put('vouchers', { reportId: report.id, wa: report.wa, kode, nilai: extra.nilai, dipakai: false });
    await put('reports', { ...report, status: 'voucher', voucherKode: kode, voucherNilai: extra.nilai, diputuskanOleh: actor.nama, diputuskanAt: now(), catatan: extra.catatan || '' });
    await logActivity(actor, 'Beri voucher laporan pelanggan', `${report.noStruk} · ${kode} · ${extra.nilai}`);
  } else if (aksi === 'kembali') {
    await put('reports', { ...report, status: 'dikembalikan', jumlahKembali: extra.nilai, diputuskanOleh: actor.nama, diputuskanAt: now(), catatan: extra.catatan || '' });
    await logActivity(actor, 'Kembalikan selisih ke pelanggan', `${report.noStruk} · ${extra.nilai}`);
  } else {
    await put('reports', { ...report, status: 'ditolak', diputuskanOleh: actor.nama, diputuskanAt: now(), catatan: extra.catatan || '' });
    await logActivity(actor, 'Tolak laporan pelanggan', `${report.noStruk} · ${extra.catatan || ''}`);
  }
}

/** Cari transaksi susulan: produk sama, kasir sama, setelah jam struk, di hari yang sama. */
export function findFollowUp(report: any, orig: any, sales: any[]) {
  if (!orig) return null;
  const end = startOfDay(orig.createdAt) + 86400000;
  return sales
    .filter((s) => s.id !== orig.id && s.kasirId === orig.kasirId && s.status === 'selesai' && s.createdAt > orig.createdAt && s.createdAt < end && s.items.some((i: any) => i.productId === report.productId))
    .sort((a, b) => a.createdAt - b.createdAt)[0] || null;
}

export type Sign = { ok: boolean | null; t: string };
/** Tanda-tanda yang cocok untuk laporan "barang lebih". Pemilik yang memutuskan. */
export function scoreReport(report: any, orig: any, sales: any[], c: FraudCfg) {
  const follow = findFollowUp(report, orig, sales);
  const signs: Sign[] = [];
  signs.push({ ok: !!follow, t: follow ? `Ada transaksi susulan ${follow.noStruk} berisi barang ini oleh kasir yang sama` : 'Tidak ada transaksi susulan berisi barang ini oleh kasir yang sama' });
  if (follow) {
    const menit = Math.round((follow.createdAt - orig.createdAt) / 60000);
    if (c.menitSusulan !== null) signs.push({ ok: menit <= c.menitSusulan, t: `Jaraknya ${menit} menit dari struk (batas ${c.menitSusulan} menit)` });
    else signs.push({ ok: null, t: `Jaraknya ${menit} menit dari struk.` });
    const it = follow.items.find((i: any) => i.productId === report.productId);
    signs.push({ ok: it.qtyPcs === report.qtyPcs, t: `Jumlah di transaksi susulan ${it.qty} ${it.unitNama}, dilaporkan ${report.qty} ${report.unitNama}` });
    const prods = new Set(follow.items.map((i: any) => i.productId));
    signs.push({ ok: prods.size === 1, t: prods.size === 1 ? 'Transaksi susulan hanya berisi barang ini' : `Transaksi susulan berisi ${prods.size} macam barang` });
    signs.push({ ok: follow.metodeBayar === 'tunai', t: follow.metodeBayar === 'tunai' ? 'Dibayar tunai' : 'Tidak dibayar tunai' });
    signs.push({ ok: !follow.memberId, t: follow.memberId ? 'Memakai member' : 'Tanpa member' });
    if (report.ed) {
      const eds: string[] = (it.batchAlloc || []).map((a: any) => a.ed);
      signs.push({ ok: eds.includes(report.ed), t: eds.includes(report.ed) ? 'Tanggal kedaluwarsa sama dengan yang terjual' : 'Tanggal kedaluwarsa berbeda dengan yang terjual' });
    }
  }
  const counted = signs.filter((s) => s.ok !== null);
  return { follow, signs, cocok: counted.filter((s) => s.ok).length, dari: counted.length };
}

// ---------- Perlu dicek ----------
export function watchRows(from: number, to: number, d: { sales: any[]; logs: any[]; shifts: any[]; reports: any[]; promos: any[]; users: any[] }, c: FraudCfg) {
  const inR = (t: number) => t >= from && t < to;
  const sales = d.sales.filter((s) => inR(s.createdAt));
  const ids = Array.from(new Set(sales.map((s) => s.kasirId)));
  const rows = ids.map((kid) => {
    const mine = sales.filter((s) => s.kasirId === kid).sort((a, b) => a.createdAt - b.createdAt);
    const ok = mine.filter((s) => s.status === 'selesai');
    const promoTx = ok.filter((s) => s.items.some((i: any) => isPromoItem(i, d.promos))).length;
    const allPromo = ok.filter((s) => s.items.length > 0 && s.items.every((i: any) => isPromoItem(i, d.promos))).length;
    let susulan: number | null = null;
    if (c.menitSusulan !== null) {
      susulan = ok.filter((s, idx) => {
        const one = new Set(s.items.map((i: any) => i.productId)).size === 1;
        if (!one || s.metodeBayar !== 'tunai' || s.memberId) return false;
        return ok.slice(0, idx).some((p) => s.createdAt - p.createdAt <= c.menitSusulan! * 60000);
      }).length;
    }
    const sh = d.shifts.filter((x) => x.kasirId === kid && x.status === 'tutup' && inR(x.tutupAt));
    const rep = d.reports.filter((r) => r.kasirId === kid && inR(r.createdAt));
    return {
      kasirId: kid,
      nama: mine[0]?.kasirNama || d.users.find((u) => u.id === kid)?.nama || kid,
      transaksi: ok.length,
      porsiPromo: ok.length ? promoTx / ok.length : 0,
      susulan,
      allPromo,
      hapus: d.logs.filter((l) => l.userId === kid && l.aksi === 'Hapus barang di belanjaan' && inR(l.createdAt)).length,
      void: mine.filter((s) => s.status === 'void').length,
      tanpaStruk: mine.filter((s) => s.tanpaStruk).length,
      selisihKas: sh.reduce((a, x) => a + x.selisih, 0),
      shiftSelisih: sh.filter((x) => x.selisih !== 0).length,
      shiftTutup: sh.length,
      laporan: rep.length,
      waBeda: new Set(rep.map((r) => r.wa)).size,
    };
  });
  return rows.map((r) => {
    const others = rows.filter((x) => x.kasirId !== r.kasirId && x.transaksi > 0);
    const avg = others.length ? others.reduce((a, x) => a + x.porsiPromo, 0) / others.length : null;
    return { ...r, porsiLain: avg };
  });
}

/** Pemakaian diskon per kasir: berapa kali, nilainya, yang tanpa struk, dan member yang sama dipakai berulang di hari yang sama. */
export function diskonKasir(sales: any[], kasirId: string) {
  const xs = sales.filter((s) => s.kasirId === kasirId && s.status !== 'void');
  const pot = (s: any) => (s.diskonPromo || 0) + (s.diskonMember || 0) + (s.diskonManual || 0);
  const ada = xs.filter((s) => pot(s) > 0);
  const hari: Record<string, { nama: string; n: number }> = {};
  for (const s of xs) if (s.memberId) { const k = `${ymd(s.createdAt)}|${s.memberId}`; (hari[k] ||= { nama: s.memberNama, n: 0 }).n++; }
  const ulang = Object.values(hari).filter((x) => x.n >= 3).sort((a, b) => b.n - a.n)[0] || null;
  return { n: ada.length, nilai: ada.reduce((a, s) => a + pot(s), 0), manual: xs.filter((s) => s.diskonManual > 0).length, tanpaStruk: ada.filter((s) => s.tanpaStruk).length, ulang };
}
