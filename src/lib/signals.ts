/*
 * Tanda di stok dan pembelian. Setiap tanda menyebut alasannya dalam kalimat biasa,
 * tanpa skor tersembunyi. Tanda bukan tuduhan; pemilik yang memutuskan perlu dicek atau tidak.
 */
import { startOfDay, DAY, num, rp, tgl } from './fmt';

export type Signal = { jenis: 'opname' | 'harga' | 'ganda'; judul: string; alasan: string; tone: 'red' | 'amber' | 'blue'; kunci: string };

const normFaktur = (s: string) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function stockSignals(d: { opnames: any[]; purchases: any[]; batchesCost?: Record<string, number> }, nowT: number, hariOpname = 90): Signal[] {
  const out: Signal[] = [];
  // 1. Kurang saat hitung stok, berulang pada barang yang sama.
  const from = startOfDay(nowT) - hariOpname * DAY;
  const minus: Record<string, { nama: string; rows: { tanggal: string; sel: number; oleh: string }[] }> = {};
  for (const o of d.opnames) {
    if (o.status && o.status !== 'selesai') continue;
    if ((o.createdAt || 0) < from) continue;
    for (const i of o.items || []) if (i.selisih < 0) (minus[i.productId] ||= { nama: i.nama, rows: [] }).rows.push({ tanggal: o.tanggal, sel: i.selisih, oleh: o.userNama });
  }
  for (const [pid, m] of Object.entries(minus)) {
    const total = m.rows.reduce((s, r) => s + r.sel, 0);
    const nilai = d.batchesCost?.[pid] ? Math.abs(total) * d.batchesCost[pid] : 0;
    const berulang = m.rows.length >= 2;
    out.push({
      jenis: 'opname', kunci: `opname:${pid}`, tone: berulang ? 'red' : 'amber',
      judul: berulang ? `${m.nama}: kurang ${m.rows.length} kali saat hitung stok` : `${m.nama}: kurang saat hitung stok`,
      alasan: `Dalam ${hariOpname} hari terakhir: ${m.rows.map((r) => `${num(r.sel)} pcs (${tgl(r.tanggal)}, dihitung ${r.oleh})`).join('; ')}. Total ${num(total)} pcs${nilai ? `, nilai modal sekitar ${rp(nilai)}` : ''}.${berulang ? ' Kurang yang berulang pada barang yang sama lebih patut dicek daripada sekali.' : ''}`,
    });
  }
  // 2. Harga beli naik dari distributor yang sama.
  const sorted = [...d.purchases].sort((a, b) => (a.tglFaktur === b.tglFaktur ? a.createdAt - b.createdAt : a.tglFaktur < b.tglFaktur ? -1 : 1));
  const last: Record<string, { harga: number; tgl: string; no: string }> = {};
  for (const p of sorted) for (const it of p.items || []) {
    const k = `${p.supplierId}|${it.productId}|${it.unitNama}`;
    const prev = last[k];
    if (prev && it.harga > prev.harga) {
      const pct = Math.round(((it.harga - prev.harga) / prev.harga) * 1000) / 10;
      out.push({
        jenis: 'harga', kunci: `harga:${p.id}:${it.productId}`, tone: pct >= 10 ? 'red' : 'amber',
        judul: `${it.nama}: harga beli naik ${num(pct)}% dari ${p.supplierNama}`,
        alasan: `Faktur ${p.noFaktur} (${tgl(p.tglFaktur)}, dicatat ${p.userNama}): ${rp(it.harga)} per ${it.unitNama}. Sebelumnya ${rp(prev.harga)} di faktur ${prev.no} (${tgl(prev.tgl)}). Bisa wajar karena harga distributor naik; cocokkan dengan faktur kertasnya.`,
      });
    }
    last[k] = { harga: it.harga, tgl: p.tglFaktur, no: p.noFaktur };
  }
  // 3. Nomor faktur sama dari distributor yang sama.
  const seen: Record<string, any[]> = {};
  for (const p of sorted) { const k = `${p.supplierId}|${normFaktur(p.noFaktur)}`; (seen[k] ||= []).push(p); }
  for (const ps of Object.values(seen)) if (ps.length > 1) out.push({
    jenis: 'ganda', kunci: `ganda:${ps[0].id}`, tone: 'red',
    judul: `Faktur ${ps[0].noFaktur} dari ${ps[0].supplierNama} tercatat ${ps.length} kali`,
    alasan: `${ps.map((p) => `${tgl(p.tglFaktur)} oleh ${p.userNama}, total ${rp(p.total)}`).join('; ')}. Faktur ganda bisa membuat stok dan utang tercatat dua kali.`,
  });
  const rank = { red: 0, amber: 1, blue: 2 } as const;
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}
