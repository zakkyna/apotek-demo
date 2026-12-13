import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put } from '../db';
import { useApp, actorOf, Modal, MoneyInput, Badge, Empty, Icon, Confirm, useAsync, Tabs, TopButton } from '../ui';
import { rp, num, tgl, ymd, addDays } from '../lib/fmt';
import { createPurchase, logActivity, findDuplicateFaktur } from '../lib/core';
import { purchaseSuggestions, createPurchaseOrder, setPOStatus, PO_STATUS, poText, waLink, poTotalText, type Suggestion } from '../lib/buy';
import { useCatalog } from './Pos';

type Tab = 'faktur' | 'saran' | 'sp' | 'harga' | 'pbf';
const TABS: [Tab, string][] = [['faktur', 'Sudah diterima'], ['saran', 'Perlu dibeli'], ['sp', 'Pesanan'], ['harga', 'Harga beli'], ['pbf', 'Distributor']];

export function Purchases() {
  const { page, go } = useApp();
  const sub = (page.split('/')[1] || '') as Tab;
  const [tab, setTabS] = useState<Tab>(TABS.some(([k]) => k === sub) ? sub : 'faktur');
  useEffect(() => { if (TABS.some(([k]) => k === sub)) setTabS(sub); }, [sub]);
  const setTab = (t: Tab) => { setTabS(t); go(t === 'faktur' ? 'pembelian' : `pembelian/${t}`); };
  const [form, setForm] = useState<null | { po?: any }>(null);
  const purchases = useLiveQuery(() => db.purchases.orderBy('tglFaktur').reverse().toArray(), []) || [];
  const spOpen = useLiveQuery(() => db.purchaseOrders.filter((p) => p.status === 'draft' || p.status === 'dikirim').count(), []) || 0;
  return (
    <div className="page">
      <div className="page-h"><h1>Barang masuk</h1>
        <div className="row wrap">
          <Tabs items={TABS.map(([k, l]) => [k, k === 'sp' && spOpen ? `${l} (${spOpen})` : l] as const)} value={tab} onChange={setTab} />
          <TopButton primary label="Terima barang" short="Terima" icon="plus" onClick={() => setForm({})} />
        </div>
      </div>
      {tab === 'faktur' && !purchases.length && <Empty title="Belum ada barang masuk" />}
      {tab === 'faktur' && purchases.length > 0 && <div className="scroll"><table className="stack">
        <thead><tr><th className="nl">Tanggal</th><th className="nl">No. faktur</th><th className="ti">Distributor</th><th>Jenis barang</th><th className="mv">Total</th><th className="nl">Cara bayar</th><th className="nl">Status</th></tr></thead>
        <tbody>{purchases.map((p) => <tr key={p.id}><td>{tgl(p.tglFaktur)}</td><td>{p.noFaktur}{p.nomorGanda && <> <Badge tone="red">Nomor ganda</Badge></>}</td><td>{p.supplierNama}</td><td>{p.items.length}</td><td>{rp(p.total)}</td>
          <td>{p.metode === 'tunai' ? 'Bayar langsung' : `Bayar sebelum ${tgl(p.jatuhTempo)}`}</td>
          <td>{p.status === 'lunas' ? <Badge tone="green">Lunas</Badge> : p.status === 'sebagian' ? <Badge tone="amber">Dicicil</Badge> : <Badge tone="red">Belum dibayar</Badge>}</td></tr>)}</tbody>
      </table></div>}
      {tab === 'saran' && <BuySuggestions onMade={() => setTab('sp')} />}
      {tab === 'sp' && <PurchaseOrders onReceive={(po) => setForm({ po })} />}
      {tab === 'harga' && <PriceHistory purchases={purchases} />}
      {tab === 'pbf' && <Suppliers />}
      {form && <PurchaseForm po={form.po} onClose={() => setForm(null)} />}
    </div>
  );
}

function PriceHistory({ purchases }: { purchases: any[] }) {
  const cat = useCatalog();
  const [pid, setPid] = useState(cat.products[0]?.id || '');
  const rows = purchases.flatMap((p) => p.items.filter((i: any) => i.productId === pid).map((i: any) => ({ ...i, tgl: p.tglFaktur, pbf: p.supplierNama, perPcs: i.harga / i.isiPcs })));
  const best = rows.length ? Math.min(...rows.map((r) => r.perPcs)) : 0;
  return (
    <>
      <label>Pilih barang<select value={pid} onChange={(e) => setPid(e.target.value)}>{cat.products.filter((p) => p.tipe !== 'racikan').map((p) => <option key={p.id} value={p.id}>{p.nama}</option>)}</select></label>
      {!rows.length ? <Empty title="Belum pernah dibeli" /> : <table>
        <thead><tr><th className="nl">Tanggal</th><th className="ti">Distributor</th><th className="mv">Harga beli</th><th>Per pcs</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}><td>{tgl(r.tgl)}</td><td>{r.pbf}</td><td>{rp(r.harga)} / {r.unitNama}</td><td>{rp(r.perPcs)} {r.perPcs === best && <Badge tone="green">Paling murah</Badge>}</td></tr>)}</tbody>
      </table>}
      <p className="muted small">Harga jual sekarang: {cat.unitsOf(pid).map((u) => `${u.nama} ${rp(u.hargaJual)}`).join(', ')}</p>
    </>
  );
}

function Suppliers() {
  const { user, toast } = useApp();
  const sups = useLiveQuery(() => db.suppliers.toArray(), []) || [];
  const [n, setN] = useState(''); const [t, setT] = useState('');
  return (
    <>
      <table><thead><tr><th>Distributor</th><th>Telepon</th></tr></thead><tbody>{sups.map((s) => <tr key={s.id}><td>{s.nama}</td><td>{s.telepon}</td></tr>)}</tbody></table>
      <form className="row wrap" onSubmit={async (e) => { e.preventDefault(); if (!n.trim()) return; await put('suppliers', { nama: n.trim(), telepon: t, alamat: '' }); await logActivity(actorOf(user), 'Tambah distributor', n); setN(''); setT(''); toast('Distributor ditambahkan'); }}>
        <input placeholder="Nama distributor" value={n} onChange={(e) => setN(e.target.value)} /><input placeholder="Telepon" value={t} onChange={(e) => setT(e.target.value)} /><button className="primary">Tambah distributor</button>
      </form>
    </>
  );
}

/** Baris baru sengaja belum berisi obat, supaya tidak ada barang yang tercatat tanpa dipilih. */
const KOSONG = { productId: '', nama: '', unitNama: '', isiPcs: 1, qty: 1, harga: 0, ed: '', noBatch: '' };

function PurchaseForm({ onClose, po }: { onClose: () => void; po?: any }) {
  const { user, toast } = useApp();
  const cat = useCatalog();
  const sups = useLiveQuery(() => db.suppliers.toArray(), []) || [];
  const [h, setH] = useState({ supplierId: po?.supplierId || '', noFaktur: '', tglFaktur: ymd(Date.now()), metode: 'tempo' as 'tunai' | 'tempo', jatuhTempo: addDays(Date.now(), 30) });
  const [items, setItems] = useState<any[]>(() => [...(po?.items || []).map((i: any) => ({ productId: i.productId, nama: i.nama, unitNama: i.unitNama, isiPcs: i.isiPcs, qty: i.qty, harga: i.hargaPerkiraan || 0, ed: '', noBatch: '' })), ...(po ? [] : [KOSONG])]);
  const [dup, setDup] = useState<any>(null);
  const obat = cat.products.filter((p) => p.tipe !== 'racikan');
  const addItem = () => setItems([...items, KOSONG]);
  const upd = (i: number, patch: any) => setItems(items.map((it, j) => {
    if (j !== i) return it;
    const n = { ...it, ...patch };
    if (patch.productId) { const p = cat.products.find((x) => x.id === patch.productId); const u = cat.unitsOf(p.id).slice(-1)[0]; Object.assign(n, { nama: p.nama, unitNama: u.nama, isiPcs: u.isiPcs }); }
    if (patch.unitNama) n.isiPcs = cat.unitsOf(n.productId).find((u) => u.nama === patch.unitNama)?.isiPcs || 1;
    return n;
  }));
  const total = items.reduce((s, i) => s + i.qty * i.harga, 0);
  const save = async (bolehGanda = false) => {
    try {
      if (!h.supplierId) throw new Error('Pilih distributor');
      if (!h.noFaktur.trim()) throw new Error('Isi nomor faktur');
      if (items.some((i) => !i.productId)) throw new Error('Pilih barangnya');
      const tanpaEd = items.find((i) => !i.ed); if (tanpaEd) throw new Error(`Isi tanggal kedaluwarsa ${tanpaEd.nama}`);
      if (!bolehGanda) { const g = await findDuplicateFaktur(h.supplierId, h.noFaktur); if (g) { setDup(g); return; } }
      await createPurchase({ ...h, items, actor: actorOf(user), poId: po?.id || null, bolehGanda });
      toast('Stok sudah bertambah'); onClose();
    } catch (e: any) { toast(e.message, 'err'); }
  };
  return (
    <Modal title="Terima barang" onClose={onClose} wide>
      <div className="form-grid">
        <label>Distributor<select value={h.supplierId} onChange={(e) => setH({ ...h, supplierId: e.target.value })}><option value="">Pilih distributor</option>{sups.map((s) => <option key={s.id} value={s.id}>{s.nama}</option>)}</select></label>
        <label>Nomor faktur<input value={h.noFaktur} onChange={(e) => setH({ ...h, noFaktur: e.target.value })} /></label>
        <label>Tanggal faktur<input type="date" value={h.tglFaktur} onChange={(e) => setH({ ...h, tglFaktur: e.target.value })} /></label>
        <label>Cara bayar<select value={h.metode} onChange={(e) => setH({ ...h, metode: e.target.value as any })}><option value="tunai">Bayar langsung</option><option value="tempo">Bayar nanti</option></select></label>
        {h.metode === 'tempo' && <label>Bayar sebelum<input type="date" value={h.jatuhTempo} onChange={(e) => setH({ ...h, jatuhTempo: e.target.value })} /></label>}
      </div>
      <div className="scroll"><table>
        <thead><tr><th>Barang</th><th>Satuan</th><th>Jumlah</th><th>Harga beli satuan</th><th>Kedaluwarsa</th><th>No. batch</th><th></th></tr></thead>
        <tbody>{items.map((it, i) => (
          <tr key={i}>
            <td><select value={it.productId} onChange={(e) => upd(i, { productId: e.target.value })}>{!it.productId && <option value="">Pilih barang</option>}{obat.map((p) => <option key={p.id} value={p.id}>{p.nama}</option>)}</select></td>
            <td><select value={it.unitNama} onChange={(e) => upd(i, { unitNama: e.target.value })}>{cat.unitsOf(it.productId).map((u) => <option key={u.id} value={u.nama}>{u.nama} isi {u.isiPcs}</option>)}</select></td>
            <td><input type="number" min={1} value={it.qty} onChange={(e) => upd(i, { qty: Math.max(1, Number(e.target.value) || 1) })} /></td>
            <td><MoneyInput value={it.harga} onChange={(n) => upd(i, { harga: n })} /></td>
            <td><input type="date" value={it.ed} onChange={(e) => upd(i, { ed: e.target.value })} className={!it.ed ? 'need' : ''} /></td>
            <td><input value={it.noBatch} placeholder="boleh kosong" onChange={(e) => upd(i, { noBatch: e.target.value })} /></td>
            <td>{items.length > 1 && <button className="ghost" onClick={() => setItems(items.filter((_, j) => j !== i))}>Hapus</button>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <button onClick={addItem}><Icon name="plus" size={18} />Tambah barang</button>
      <p className="change">Total {rp(total)}</p>
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button><button className="primary" disabled={!items.length} onClick={() => save()}>Simpan</button></div>
      {dup && <Confirm danger title="Faktur ini sudah dicatat" text={`${dup.noFaktur} dari ${dup.supplierNama}, ${tgl(dup.tglFaktur)}, ${rp(dup.total)}. Kalau disimpan lagi, stok dan utang bisa tercatat dua kali.`} yesLabel="Tetap simpan" onNo={() => setDup(null)} onYes={() => { setDup(null); save(true); }} />}
    </Modal>
  );
}

function BuySuggestions({ onMade }: { onMade: () => void }) {
  const { user, toast, settings, can } = useApp();
  const sups = useLiveQuery(() => db.suppliers.toArray(), []) || [];
  const tick = useLiveQuery(() => Promise.all([db.stockMoves.count(), db.purchaseOrders.count(), db.stockBatches.count()]).then((a) => a.join('-')), []) || '';
  const rows = useAsync(() => purchaseSuggestions(settings), [tick, JSON.stringify(settings?.belanja || {})]);
  const [pick, setPick] = useState<Record<string, { on: boolean; qty: number; supplierId: string }>>({});
  const [busy, setBusy] = useState(false);
  const cur = (r: Suggestion) => pick[r.productId] || { on: true, qty: r.qty, supplierId: r.supplierId || '' };
  const chosen = (rows || []).filter((r) => cur(r).on && cur(r).qty > 0);
  const make = async () => {
    setBusy(true);
    try {
      const miss = chosen.filter((r) => !cur(r).supplierId);
      if (miss.length) throw new Error(`Pilih distributor untuk ${miss.map((r) => r.nama).join(', ')}`);
      const bySup: Record<string, Suggestion[]> = {};
      for (const r of chosen) (bySup[cur(r).supplierId] ||= []).push(r);
      const made: string[] = [];
      for (const [sid, rs] of Object.entries(bySup)) {
        const po = await createPurchaseOrder({ supplierId: sid, actor: actorOf(user), items: rs.map((r) => ({ productId: r.productId, nama: r.nama, unitNama: r.unitNama, isiPcs: r.isiPcs, qty: cur(r).qty, hargaPerkiraan: cur(r).supplierId === r.supplierId ? r.hargaTerakhir : null, alasan: r.alasan })) });
        made.push(po.noSP);
      }
      toast(`${made.length} pesanan dibuat`); setPick({}); onMade();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  if (!rows) return <p className="pad">Menghitung saran…</p>;
  return (
    <>
      {!rows.length ? <Empty title="Stok masih cukup" /> : <>
        <div className="list sug">{rows.map((r) => { const v = cur(r); return (
          <div key={r.productId} className={'list-i sug-i' + (v.on ? ' on' : '')}>
            <label className="check grow"><input type="checkbox" checked={v.on} onChange={(e) => setPick({ ...pick, [r.productId]: { ...v, on: e.target.checked } })} />
              <span><b>{r.nama}</b> {r.golongan === 'Keras' && <Badge tone="amber">Obat keras</Badge>} {r.spTerbuka && <Badge tone="blue">Sebagian sudah dipesan</Badge>}
                <div className="small sug-why">Sisa {num(r.stokPcs)} pcs, terpakai {num(r.terpakaiPcs)} pcs dalam {r.hariData} hari</div></span></label>
            <div className="row wrap sug-act">
              <label className="mini">Jumlah<span className="row"><input type="number" min={0} value={v.qty} onChange={(e) => setPick({ ...pick, [r.productId]: { ...v, qty: Math.max(0, Number(e.target.value) || 0) } })} style={{ maxWidth: 80 }} /><span className="muted small">{r.unitNama}</span></span></label>
              <label className="mini grow">Distributor<select value={v.supplierId} onChange={(e) => setPick({ ...pick, [r.productId]: { ...v, supplierId: e.target.value } })}><option value="">Pilih</option>{sups.map((s) => <option key={s.id} value={s.id}>{s.nama}</option>)}</select>
                <small className="muted">{r.supplierNama ? `Terakhir dari ${r.supplierNama}${r.hargaTerakhir ? `, ${rp(r.hargaTerakhir)} per ${r.unitNama}` : ''}` : 'Belum pernah dibeli'}</small></label>
            </div>
          </div>); })}</div>
        <div className="row end sticky-act"><span className="muted small grow">{chosen.length} barang dipilih</span>
          <button className="primary" disabled={!chosen.length || busy || !can('purchase.create')} onClick={make}>Buat pesanan</button></div>
      </>}
    </>
  );
}

function PurchaseOrders({ onReceive }: { onReceive: (po: any) => void }) {
  const pos = useLiveQuery(() => db.purchaseOrders.orderBy('createdAt').reverse().toArray(), []) || [];
  const [open, setOpen] = useState<any>(null);
  if (!pos.length) return <Empty title="Belum ada pesanan" />;
  return (
    <>
      <div className="scroll"><table>
        <thead><tr><th className="nl">Nomor</th><th className="nl">Tanggal</th><th className="ti">Distributor</th><th className="mv">Barang</th><th className="nl">Status</th><th></th></tr></thead>
        <tbody>{pos.map((p) => <tr key={p.id}><td>{p.noSP}</td><td>{tgl(p.tanggal)}</td><td>{p.supplierNama}</td><td>{p.items.length} jenis</td>
          <td><Badge tone={PO_STATUS[p.status]?.[1]}>{PO_STATUS[p.status]?.[0] || p.status}</Badge></td>
          <td><button className="ghost" onClick={() => setOpen(p)}>Lihat</button></td></tr>)}</tbody>
      </table></div>
      {open && <PODetail id={open.id} onClose={() => setOpen(null)} onReceive={(po) => { setOpen(null); onReceive(po); }} />}
    </>
  );
}

function PODetail({ id, onClose, onReceive }: { id: string; onClose: () => void; onReceive: (po: any) => void }) {
  const { user, toast, settings } = useApp();
  const po = useLiveQuery(() => db.purchaseOrders.get(id), [id]);
  const sup = useLiveQuery(() => (po ? db.suppliers.get(po.supplierId) : Promise.resolve(null)), [po?.supplierId]);
  const [batal, setBatal] = useState(false);
  const keras = useLiveQuery(async () => !!po && (await db.products.bulkGet(po.items.map((i: any) => i.productId))).some((p) => p?.golongan === 'Keras'), [po]);
  const text = useMemo(() => (po ? poText(po, settings) : ''), [po, settings]);
  if (!po) return null;
  const wa = waLink(sup?.telepon || '', text);
  const copy = async () => { try { await navigator.clipboard.writeText(text); toast('Teks disalin'); } catch { toast('Tidak bisa menyalin di sini', 'err'); } };
  const aktif = po.status === 'draft' || po.status === 'dikirim';
  return (
    <Modal title={`Pesanan ${po.noSP}`} onClose={onClose} wide>
      <p><Badge tone={PO_STATUS[po.status]?.[1]}>{PO_STATUS[po.status]?.[0]}</Badge> {po.supplierNama}, {tgl(po.tanggal)}, oleh {po.dibuatOleh}</p>
      <table className="keep"><thead><tr><th>Barang</th><th>Jumlah</th><th>Perkiraan harga</th></tr></thead>
        <tbody>{po.items.map((i: any) => <tr key={i.productId}><td>{i.nama}</td><td>{i.qty} {i.unitNama}</td><td>{i.hargaPerkiraan ? rp(i.hargaPerkiraan * i.qty) : 'belum ada'}</td></tr>)}</tbody></table>
      <p>Perkiraan total: <b>{poTotalText(po)}</b></p>
      <label>Pesan untuk distributor<textarea rows={8} readOnly value={text} /></label>
      {aktif && keras && <p className="small">Ada obat keras: surat pesanannya perlu tanda tangan apoteker.</p>}
      <div className="row wrap end">
        <button onClick={copy}>Salin teks</button>
        {wa ? <a className="btn" href={wa} target="_blank" rel="noreferrer">Kirim lewat WhatsApp</a> : null}
        {po.status === 'draft' && <button onClick={async () => { await setPOStatus(po.id, 'dikirim', actorOf(user)); toast('Ditandai sudah dikirim'); }}>Sudah dikirim</button>}
        {aktif && <button className="primary" onClick={() => onReceive(po)}>Terima barang</button>}
        {aktif && <button className="ghost danger-t" onClick={() => setBatal(true)}>Batalkan</button>}
      </div>
      {batal && <Confirm danger needReason title="Batalkan pesanan?" text={`${po.noSP} ke ${po.supplierNama}`} yesLabel="Batalkan pesanan" onNo={() => setBatal(false)} onYes={async (r) => { setBatal(false); await setPOStatus(po.id, 'batal', actorOf(user), r); toast('Pesanan dibatalkan'); }} />}
    </Modal>
  );
}
