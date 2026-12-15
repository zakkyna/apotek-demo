import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, actorOf, Modal, MoneyInput, Icon, Confirm } from '../ui';
import { ScanBox } from '../scanner';
import { rp, tgl, ymd, addDays } from '../lib/fmt';
import { createPurchase, addStock, findDuplicateFaktur, lotNilai, type LotIn } from '../lib/core';
import { findUnit, sepertiKode } from '../lib/scan';
import { useCatalog, stockText } from './Pos';
import { BarangForm, KodeTakDikenal } from './BarangForm';

type Lot = { ed: string; noBatch: string; n: Record<string, number> };
type Item = { productId: string; nama: string; unitNama: string; harga: number; lots: Lot[] };
const LOT = (): Lot => ({ ed: '', noBatch: '', n: {} });
const TANPA = 'tanpa-faktur';

/** Jumlah per satuan, mis. 10 strip dan 2 pcs. */
export function JumlahSatuan({ units, value, onChange, label }: { units: any[]; value: Record<string, number>; onChange: (v: Record<string, number>) => void; label: string }) {
  return <div className="jml">{[...units].sort((a, b) => b.isiPcs - a.isiPcs).map((u) => <label key={u.id}><input inputMode="numeric" value={value[u.nama] ?? ''} placeholder="0" aria-label={`${label}, jumlah ${u.nama}`} onChange={(e) => { const t = e.target.value.replace(/\D/g, '').slice(0, 7); const v = { ...value }; if (t === '') delete v[u.nama]; else v[u.nama] = Number(t); onChange(v); }} /><span>{u.nama}</span></label>)}</div>;
}
export const jadiPcs = (units: any[], n: Record<string, number>) => units.reduce((a, u) => a + (n[u.nama] || 0) * u.isiPcs, 0);

/**
 * Terima barang. Satu barang = satu kartu; tiap tanggal kedaluwarsa punya jumlahnya sendiri.
 * Barang yang belum ada di daftar bisa dibuat dari sini tanpa meninggalkan isian.
 */
export function TerimaBarang({ onClose, po, pid }: { onClose: () => void; po?: any; pid?: string }) {
  const { user, toast, approve, can } = useApp();
  const cat = useCatalog();
  const sups = useLiveQuery(() => db.suppliers.toArray(), []) || [];
  const faktur = useLiveQuery(() => db.purchases.toArray(), []);
  const [h, setH] = useState({ supplierId: po?.supplierId || '', noFaktur: '', tglFaktur: ymd(Date.now()), metode: 'tempo' as 'tunai' | 'tempo', jatuhTempo: addDays(Date.now(), 30) });
  const [items, setItems] = useState<Item[]>(() => (po?.items || []).map((i: any) => ({ productId: i.productId, nama: i.nama, unitNama: i.unitNama, harga: i.hargaPerkiraan || 0, lots: [{ ...LOT(), n: { [i.unitNama]: i.qty } }] })));
  const [q, setQ] = useState('');
  const [baru, setBaru] = useState<null | { nama: string; barcode: string }>(null);
  const [dup, setDup] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const tanpa = h.supplierId === TANPA;
  // Apotek baru belum punya distributor: yang dimasukkan pertama kali adalah stok yang sudah ada di rak.
  useEffect(() => { if (!po) db.suppliers.count().then((n) => { if (!n) setH((x) => (x.supplierId ? x : { ...x, supplierId: TANPA })); }); }, []);

  /** Harga beli dan satuan diisi dari pembelian terakhir barang itu, jadi biasanya tinggal jumlah dan tanggalnya. */
  const tambah = (p: any, unit?: any) => {
    setQ('');
    const ada = items.findIndex((i) => i.productId === p.id);
    if (ada >= 0) { toast(`${p.nama} sudah ada di bawah`); setTimeout(() => document.getElementById('t-' + p.id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50); return; }
    const last = (faktur || []).flatMap((x) => x.items.filter((i: any) => i.productId === p.id).map((i: any) => ({ ...i, t: x.tglFaktur }))).sort((a, b) => (a.t < b.t ? 1 : -1))[0];
    const us = cat.unitsOf(p.id);
    const u = us.find((x) => x.nama === last?.unitNama) || us[us.length - 1];
    setItems((xs) => [...xs, { productId: p.id, nama: p.nama, unitNama: u?.nama || 'pcs', harga: last && last.unitNama === u?.nama ? last.harga : 0, lots: [{ ...LOT(), n: unit ? { [unit.nama]: 1 } : {} }] }]);
  };
  // Dibuka dari halaman barang: barangnya langsung terisi.
  const [siap, setSiap] = useState(!pid);
  React.useEffect(() => { if (siap || !faktur || !cat.products.length) return; const p = cat.products.find((x) => x.id === pid); if (p) tambah(p); setSiap(true); }, [siap, faktur, cat]);

  const upd = (i: number, patch: Partial<Item>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const updLot = (i: number, k: number, patch: Partial<Lot>) => upd(i, { lots: items[i].lots.map((l, j) => (j === k ? { ...l, ...patch } : l)) });
  const obat = cat.products.filter((p) => p.tipe !== 'racikan');
  const s = q.trim().toLowerCase();
  const hasil = s.length >= 2 ? obat.filter((p) => p.nama.toLowerCase().includes(s) || (p.sku || '').toLowerCase().includes(s)).slice(0, 6) : [];
  const angka = sepertiKode(q);
  const onCode = (c: string) => {
    const u = findUnit(c, cat.units), p = u && obat.find((x) => x.id === u.productId);
    if (p) return tambah(p, u);
    if (hasil.length === 1) return tambah(hasil[0]);
    if (!hasil.length && can('product.manage')) setBaru(angka ? { nama: '', barcode: c } : { nama: c, barcode: '' });
  };

  const lots = (): LotIn[] => items.flatMap((i) => {
    const us = cat.unitsOf(i.productId), u = us.find((x) => x.nama === i.unitNama);
    return i.lots.map((l) => { const pcs = jadiPcs(us, l.n); return { productId: i.productId, nama: i.nama, unitNama: i.unitNama, isiPcs: u?.isiPcs || 1, qty: pcs / (u?.isiPcs || 1), qtyPcs: pcs, harga: i.harga, ed: l.ed, noBatch: l.noBatch }; });
  });
  const total = lots().reduce((a, l) => a + lotNilai(l), 0);
  const save = async (bolehGanda = false) => {
    if (busy) return; setBusy(true);
    try {
      const ls = lots();
      if (!h.supplierId) throw new Error('Pilih dari mana barangnya');
      if (!tanpa && !h.noFaktur.trim()) throw new Error('Isi nomor faktur');
      if (!ls.length) throw new Error('Tambahkan barangnya');
      for (const l of ls) {
        if (!l.qtyPcs) throw new Error(`Isi jumlah ${l.nama}`);
        if (!l.ed) throw new Error(`Isi tanggal kedaluwarsa ${l.nama}`);
        if (!l.harga) throw new Error(`Isi harga beli ${l.nama}`);
      }
      const kembar = ls.find((l, i) => ls.findIndex((x) => x.productId === l.productId && x.ed === l.ed && x.noBatch === l.noBatch) !== i);
      if (kembar) throw new Error(`Tanggal kedaluwarsa ${kembar.nama} ada yang sama, gabungkan jumlahnya`);
      if (tanpa) {
        const a = await approve('stock.adjust', `Tambah stok tanpa faktur: ${items.map((i) => i.nama).join(', ')}`, JSON.stringify(ls.map((l) => [l.productId, l.ed, l.qtyPcs, l.harga]))); if (!a) return;
        await addStock(ls, actorOf(user), actorOf(a));
      } else {
        if (!bolehGanda) { const g = await findDuplicateFaktur(h.supplierId, h.noFaktur); if (g) { setDup(g); return; } }
        await createPurchase({ ...h, items: ls, actor: actorOf(user), poId: po?.id || null, bolehGanda });
      }
      toast('Stok sudah bertambah'); onClose();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Terima barang" onClose={onClose} wide>
      <div className="form-grid">
        <label>Dari<select value={h.supplierId} onChange={(e) => setH({ ...h, supplierId: e.target.value })}><option value="">Pilih distributor</option>{sups.map((x) => <option key={x.id} value={x.id}>{x.nama}</option>)}{!po && <option value={TANPA}>Tanpa faktur (stok yang sudah ada)</option>}</select></label>
        {!tanpa && <><label>Nomor faktur<input value={h.noFaktur} onChange={(e) => setH({ ...h, noFaktur: e.target.value })} /></label>
          <label>Tanggal faktur<input type="date" value={h.tglFaktur} onChange={(e) => setH({ ...h, tglFaktur: e.target.value })} /></label>
          <label>Cara bayar<select value={h.metode} onChange={(e) => setH({ ...h, metode: e.target.value as any })}><option value="tunai">Bayar langsung</option><option value="tempo">Bayar nanti</option></select></label>
          {h.metode === 'tempo' && <label>Bayar sebelum<input type="date" value={h.jatuhTempo} onChange={(e) => setH({ ...h, jatuhTempo: e.target.value })} /></label>}</>}
      </div>
      <div className="terima-l">{items.map((it, i) => { const us = cat.unitsOf(it.productId); const pcs = it.lots.reduce((a, l) => a + jadiPcs(us, l.n), 0); return (
        <section key={it.productId} id={'t-' + it.productId} className="terima">
          <div className="row"><b className="grow">{it.nama}</b><button className="ghost icon" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label={`Hapus ${it.nama}`}><Icon name="silang" size={20} /></button></div>
          <div className="harga-b"><label>Harga beli<MoneyInput value={it.harga} placeholder="Rp" onChange={(n) => upd(i, { harga: n })} /></label>
            <label>per<select value={it.unitNama} onChange={(e) => upd(i, { unitNama: e.target.value })}>{us.map((u) => <option key={u.id} value={u.nama}>{u.nama}{u.isiPcs > 1 ? ` isi ${u.isiPcs}` : ''}</option>)}</select></label></div>
          {it.lots.map((l, k) => <div key={k} className="lot">
            <label>Kedaluwarsa<input type="date" value={l.ed} className={!l.ed ? 'need' : ''} onChange={(e) => updLot(i, k, { ed: e.target.value })} /></label>
            <div className="lot-j"><span className="lbl">Jumlah</span><JumlahSatuan units={us} value={l.n} label={it.nama} onChange={(n) => updLot(i, k, { n })} /></div>
            <label className="nb">No. batch<input value={l.noBatch} placeholder="boleh kosong" onChange={(e) => updLot(i, k, { noBatch: e.target.value })} /></label>
            {it.lots.length > 1 && <button className="ghost icon" onClick={() => upd(i, { lots: it.lots.filter((_, j) => j !== k) })} aria-label="Hapus tanggal ini"><Icon name="silang" size={18} /></button>}
          </div>)}
          <div className="row terima-f"><button onClick={() => upd(i, { lots: [...it.lots, LOT()] })}><Icon name="plus" size={18} />Tanggal kedaluwarsa lain</button><span className="muted small">{pcs > 0 && `Total ${stockText(pcs, us)}`}</span></div>
        </section>); })}</div>
      <div className="cari-b">
        <ScanBox label="Cari barang yang datang" placeholder={items.length ? 'Scan atau ketik barang berikutnya' : 'Scan atau ketik nama barang'} value={q} onChange={setQ} onCode={onCode} />
        {s.length >= 2 && <div className="pilih-l">{hasil.map((p) => <button key={p.id} onClick={() => tambah(p)}>{p.nama}<small>stok {stockText(cat.stock(p.id), cat.unitsOf(p.id))}</small></button>)}
          {can('product.manage')
            ? <button className="baru-b" onClick={() => setBaru(angka ? { nama: '', barcode: q.trim() } : { nama: q.trim(), barcode: '' })}><Icon name="plus" size={18} />Barang baru{angka ? ` dengan barcode ${q.trim()}` : `: ${q.trim()}`}</button>
            : !hasil.length && (angka ? <KodeTakDikenal kode={q.trim()} /> : <p className="muted small">Barang belum terdaftar. Minta pemilik atau apoteker menambahkannya.</p>)}</div>}
      </div>
      {total > 0 && <p className="change">Total {rp(total)}</p>}
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button><button className="primary" disabled={!items.length || busy} onClick={() => save()}>Simpan</button></div>
      {baru && <BarangForm nama={baru.nama} barcode={baru.barcode} products={cat.products} onClose={() => setBaru(null)} onPilih={(p) => { setBaru(null); tambah(p); }}
        onSaved={async (p) => { setBaru(null); const us = (await db.productUnits.where('productId').equals(p.id).toArray()).sort((a, b) => b.isiPcs - a.isiPcs); setQ(''); setItems((xs) => [...xs, { productId: p.id, nama: p.nama, unitNama: us[0].nama, harga: 0, lots: [LOT()] }]); }} />}
      {dup && <Confirm danger title="Faktur ini sudah dicatat" text={`${dup.noFaktur} dari ${dup.supplierNama}, ${tgl(dup.tglFaktur)}, ${rp(dup.total)}. Kalau disimpan lagi, stok dan utang bisa tercatat dua kali.`} yesLabel="Tetap simpan" onNo={() => setDup(null)} onYes={() => { setDup(null); save(true); }} />}
    </Modal>
  );
}
