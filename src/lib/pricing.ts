import { ymd } from './fmt';

export type CartLine = { key: string; productId: string; nama: string; unitNama: string; isiPcs: number; qty: number; hargaSatuan: number; ed?: string };

export function promoActive(p: any, t = Date.now()) {
  const d = ymd(t);
  return p.aktif && (!p.mulai || p.mulai <= d) && (!p.selesai || p.selesai >= d);
}
function promoAmount(p: any, line: CartLine) {
  const gross = line.qty * line.hargaSatuan;
  if (p.tipe === 'persen') return Math.round((gross * p.nilai) / 100);
  return Math.min(gross, p.nilai * line.qty);
}
const covers = (p: any, productId: string) => p.cakupan === 'semua' || (p.produkIds || []).includes(productId);

/**
 * Hitung diskon per baris.
 * - Promo otomatis berlaku sendiri; promo khusus (butuh izin) hanya bila dipilih.
 * - Per baris dipakai satu promo, yang potongannya terbesar.
 * - Promo "boleh digabung": bertingkat (promo dulu, lalu diskon member dari sisa).
 * - Promo "tidak boleh digabung": dipakai yang lebih besar antara promo dan diskon member.
 */
export function priceCart(lines: CartLine[], memberPct: number, promos: any[], manualPromoId: string | null, t = Date.now()) {
  const usable = promos.filter((p) => promoActive(p, t) && (!p.butuhIzin || p.id === manualPromoId));
  const out = lines.map((l) => {
    const gross = l.qty * l.hargaSatuan;
    let best: any = null, bestAmt = 0;
    for (const p of usable) if (covers(p, l.productId)) { const a = promoAmount(p, l); if (a > bestAmt) { best = p; bestAmt = a; } }
    let diskonPromo = 0, diskonMember = 0, promoNama = '', promoId = '', promoCakupan = '';
    const memberOnGross = Math.round((gross * memberPct) / 100);
    if (best && best.bolehGabungMember) {
      diskonPromo = bestAmt; promoNama = best.nama; promoId = best.id; promoCakupan = best.cakupan;
      diskonMember = Math.round(((gross - bestAmt) * memberPct) / 100);
    } else if (best) {
      if (bestAmt >= memberOnGross) { diskonPromo = bestAmt; promoNama = best.nama; promoId = best.id; promoCakupan = best.cakupan; } else diskonMember = memberOnGross;
    } else diskonMember = memberOnGross;
    return { ...l, gross, diskonPromo, diskonMember, promoNama, promoId, promoCakupan, net: gross - diskonPromo - diskonMember };
  });
  return {
    lines: out,
    subtotal: out.reduce((s, l) => s + l.gross, 0),
    diskonPromo: out.reduce((s, l) => s + l.diskonPromo, 0),
    diskonMember: out.reduce((s, l) => s + l.diskonMember, 0),
    net: out.reduce((s, l) => s + l.net, 0),
  };
}
