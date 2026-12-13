import React, { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { db, put, uid } from '../db';
import { useApp, actorOf, Modal, Badge, MoneyInput, Empty, TopButton, useMobile } from '../ui';
import { rp, num, ymd, tgl, daysUntil } from '../lib/fmt';
import { logActivity, changeCollector, newBarcode } from '../lib/core';
import { printLabel, printerState, browserPrint } from '../lib/printer';
import { useCatalog, stockText } from './Pos';

export function Products() {
  const { can } = useApp();
  const cat = useCatalog();
  const [s, setS] = useState('');
  const [edit, setEdit] = useState<any>(null);
  const m = useMobile();
  const [filter, setFilter] = useState('semua');
  const today = ymd(Date.now());
  const rows = cat.products.filter((p) => p.nama.toLowerCase().includes(s.toLowerCase()) || p.sku.toLowerCase().includes(s.toLowerCase())).map((p) => {
    const bs = cat.byProd[p.id] || [];
    const st = cat.stock(p.id);
    const edNear = bs.find((b) => b.ed >= today)?.ed;
    const expired = bs.filter((b) => b.ed < today).reduce((a, b) => a + b.qtyPcs, 0);
    return { p, st, edNear, expired, low: st < (p.minStok || 0), soon: edNear && daysUntil(edNear) <= 90 };
  }).filter((r) => filter === 'semua' || (filter === 'rendah' && r.low) || (filter === 'ed' && (r.soon || r.expired)));

  return (
    <div className="page">
      <div className="page-h"><h1>Daftar barang &amp; stok</h1>
        <div className="row wrap">
          <input placeholder="Cari nama atau kode barang" value={s} onChange={(e) => setS(e.target.value)} />
          {!m && <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter"><option value="semua">Semua barang</option><option value="rendah">Stok hampir habis</option><option value="ed">Kedaluwarsa dalam 3 bulan</option></select>}
          {can('product.manage') && <TopButton primary label="Tambah barang" short="Barang" icon="plus" onClick={() => setEdit({ id: null, sku: '', nama: '', tipe: 'obat', golongan: 'Bebas', minStok: 0, aktif: true })} />}
        </div>
      </div>
      {m && <div className="chips">{[['semua', 'Semua'], ['rendah', 'Hampir habis'], ['ed', 'Segera kedaluwarsa']].map(([k, l]) => <button key={k} className={filter === k ? 'act' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}</div>}
      <div className="scroll">
        <table className="stack">
          <thead><tr><th>Barang</th><th className="hm">Kode</th><th className="mv">Sisa stok</th><th className="nl">Harga jual</th><th>Kedaluwarsa terdekat</th><th></th></tr></thead>
          <tbody>
            {rows.map(({ p, st, edNear, expired, low, soon }) => (
              <tr key={p.id}>
                <td><b>{p.nama}</b> {p.tipe === 'racikan' && <Badge tone="blue">Racikan</Badge>}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{p.sku}</td>
                <td>{stockText(st, cat.unitsOf(p.id))} {low && <Badge tone="amber">Hampir habis</Badge>}</td>
                <td className="small">{cat.unitsOf(p.id).map((u) => `${u.nama} ${rp(u.hargaJual)}`).join(' · ')}</td>
                <td>{edNear ? tgl(edNear) : '-'} {soon && <Badge tone="amber">{daysUntil(edNear)} hari lagi</Badge>} {expired > 0 && <Badge tone="red">{num(expired)} pcs sudah kedaluwarsa</Badge>}</td>
                <td><button onClick={() => setEdit(p)}>Buka</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <Empty title="Barang tidak ditemukan">Coba kata lain, atau pilih "Semua barang".</Empty>}
      {edit && <ProductDialog prod={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ProductDialog({ prod, onClose }: { prod: any; onClose: () => void }) {
  const { can, approve, toast, user } = useApp();
  const [p, setP] = useState({ ...prod });
  const [units, setUnits] = useState<any[]>([]);
  const [orig, setOrig] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [label, setLabel] = useState<any>(null);
  const canEdit = can('product.manage');
  useEffect(() => {
    (async () => {
      if (!prod.id) { const u = [{ id: uid(), nama: 'pcs', isiPcs: 1, hargaJual: 0, barcode: '' }]; setUnits(u); return; }
      const us = (await db.productUnits.where('productId').equals(prod.id).toArray()).sort((a, b) => a.isiPcs - b.isiPcs);
      setUnits(us.map((u) => ({ ...u }))); setOrig(us);
      setBatches((await db.stockBatches.where('productId').equals(prod.id).toArray()).filter((b) => b.qtyPcs > 0).sort((a, b) => (a.ed < b.ed ? -1 : 1)));
    })();
  }, [prod.id]);
  const upd = (i: number, k: string, v: any) => setUnits(units.map((u, j) => (j === i ? { ...u, [k]: v } : u)));

  const save = async () => {
    if (!p.nama.trim()) { toast('Nama barang wajib diisi', 'err'); return; }
    if (!units.some((u) => u.isiPcs === 1)) { toast('Harus ada satu satuan dengan isi 1 pcs', 'err'); return; }
    const priceChanged = units.some((u) => { const o = orig.find((x) => x.id === u.id); return o ? o.hargaJual !== u.hargaJual : false; });
    let approver: any = null;
    if (priceChanged) { const a = await approve('price.change', `Ubah harga jual ${p.nama}`); if (!a) return; approver = a; }
    // Yang mengubah = akun yang sedang masuk. Kalau perlu persetujuan atasan, namanya ikut dicatat.
    const A = actorOf(user);
    const harga = changeCollector(A), lain = changeCollector(A);
    const saved = await put('products', { ...p, minStok: Number(p.minStok) || 0 });
    if (prod.id) for (const k of ['nama', 'sku', 'golongan', 'minStok', 'aktif']) await lain.log('produk', saved.id, saved.nama, k, prod[k], saved[k]);
    else await lain.log('produk', saved.id, saved.nama, 'dibuat', null, saved.nama);
    for (const u of units) {
      const o = orig.find((x) => x.id === u.id);
      const rec = await put('productUnits', { ...u, productId: saved.id, isiPcs: Number(u.isiPcs) || 1, barcode: u.barcode || null });
      if (o) {
        await harga.log('harga', rec.id, `${saved.nama} / ${rec.nama}`, 'hargaJual', o.hargaJual, rec.hargaJual);
        await lain.log('satuan', rec.id, `${saved.nama} / ${rec.nama}`, 'isiPcs', o.isiPcs, rec.isiPcs);
        await lain.log('satuan', rec.id, `${saved.nama} / ${rec.nama}`, 'barcode', o.barcode, rec.barcode);
      } else await lain.log('satuan', rec.id, `${saved.nama} / ${rec.nama}`, 'dibuat', null, `${rec.isiPcs} pcs @ ${rec.hargaJual}`);
    }
    for (const o of orig) if (!units.find((u) => u.id === o.id)) { await db.productUnits.delete(o.id); await lain.log('satuan', o.id, `${saved.nama} / ${o.nama}`, 'dihapus', o.nama, null); }
    const ok = approver && approver.id !== user.id ? { disetujuiId: approver.id, disetujuiNama: approver.nama } : {};
    if (harga.list.length) await logActivity(A, 'Ubah harga jual', `${saved.nama} · ${harga.list.length} satuan${ok.disetujuiNama ? ` · disetujui ${ok.disetujuiNama}` : ''}`, { perubahan: harga.list, ...ok });
    if (!prod.id || lain.list.length) await logActivity(A, prod.id ? 'Ubah produk' : 'Tambah produk', saved.nama, { perubahan: lain.list });
    toast('Barang tersimpan'); onClose();
  };

  return (
    <Modal title={prod.id ? p.nama : 'Barang baru'} onClose={onClose} wide>
      <div className="form-grid">
        <label>Nama barang<input value={p.nama} disabled={!canEdit} onChange={(e) => setP({ ...p, nama: e.target.value })} /></label>
        <label>Kode barang<input value={p.sku} disabled={!canEdit} onChange={(e) => setP({ ...p, sku: e.target.value })} /></label>
        <label>Golongan obat<select value={p.golongan} disabled={!canEdit} onChange={(e) => setP({ ...p, golongan: e.target.value })}>{['Bebas', 'Bebas terbatas', 'Keras', 'Alkes', 'Racikan'].map((g) => <option key={g}>{g}</option>)}</select></label>
        <label>Ingatkan kalau stok di bawah (pcs)<input type="number" value={p.minStok} disabled={!canEdit} onChange={(e) => setP({ ...p, minStok: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={p.aktif} disabled={!canEdit} onChange={(e) => setP({ ...p, aktif: e.target.checked })} /> Masih dijual</label>
      </div>
      <h4>Satuan &amp; harga jual</h4>
      <p className="muted small">Stok dihitung dalam pcs (satuan terkecil). Kolom Isi artinya berapa pcs dalam satu satuan, misalnya 1 strip isi 10 pcs.</p>
      <div className="scroll"><table>
        <thead><tr><th>Satuan</th><th>Isi (pcs)</th><th>Harga jual</th><th>Barcode</th><th></th></tr></thead>
        <tbody>{units.map((u, i) => (
          <tr key={u.id}>
            <td><input value={u.nama} disabled={!canEdit} onChange={(e) => upd(i, 'nama', e.target.value)} /></td>
            <td><input type="number" min={1} value={u.isiPcs} disabled={!canEdit || u.isiPcs === 1 && i === 0} onChange={(e) => upd(i, 'isiPcs', Number(e.target.value))} /></td>
            <td><MoneyInput value={u.hargaJual} disabled={!canEdit && !can('price.change')} onChange={(n) => upd(i, 'hargaJual', n)} /></td>
            <td><input value={u.barcode || ''} disabled={!canEdit} placeholder="scan atau buat baru" onChange={(e) => upd(i, 'barcode', e.target.value)} /></td>
            <td className="actions">
              {canEdit && <button onClick={async () => upd(i, 'barcode', await newBarcode())}>Buat barcode</button>}
              {u.barcode && <button onClick={() => setLabel({ nama: p.nama, unitNama: u.nama, harga: u.hargaJual, barcode: u.barcode })}>Label</button>}
              {canEdit && i > 0 && <button className="ghost" onClick={() => setUnits(units.filter((_, j) => j !== i))}>Hapus</button>}
            </td>
          </tr>
        ))}</tbody>
      </table></div>
      {canEdit && <button onClick={() => setUnits([...units, { id: uid(), nama: 'strip', isiPcs: 10, hargaJual: 0, barcode: '' }])}>Tambah satuan</button>}
      {prod.id && <>
        <h4>Stok menurut tanggal kedaluwarsa</h4>
        <p className="muted small">Saat jualan, yang paling cepat kedaluwarsa otomatis keluar duluan.</p>
        {!batches.length ? <p className="muted">Belum ada stok. Stok bertambah lewat menu Barang masuk.</p> : (
          <table><thead><tr><th>Kedaluwarsa</th><th>No. batch</th><th>Sisa (pcs)</th><th>Modal per pcs</th><th>Asal</th></tr></thead>
            <tbody>{batches.map((b) => <tr key={b.id} className={b.ed < ymd(Date.now()) ? 'void' : ''}><td>{b.ed} {daysUntil(b.ed) <= 90 && <Badge tone={b.ed < ymd(Date.now()) ? 'red' : 'amber'}>{daysUntil(b.ed) < 0 ? 'lewat' : `${daysUntil(b.ed)} hari`}</Badge>}</td><td>{b.noBatch || '-'}</td><td>{num(b.qtyPcs)}</td><td>{rp(b.hargaBeliPerPcs)}</td><td>{b.sumber}</td></tr>)}</tbody></table>
        )}
      </>}
      <div className="row end"><button className="ghost" onClick={onClose}>Tutup</button>{(canEdit || can('price.change')) && <button className="primary" onClick={save}>Simpan</button>}</div>
      {label && <LabelDialog item={label} onClose={() => setLabel(null)} />}
    </Modal>
  );
}

export function LabelDialog({ item, onClose }: { item: any; onClose: () => void }) {
  const { toast } = useApp();
  const svg = useRef<SVGSVGElement>(null);
  const [n, setN] = useState(1);
  useEffect(() => {
    try { JsBarcode(svg.current, item.barcode, { format: item.barcode.length === 13 ? 'EAN13' : 'CODE128', height: 50, fontSize: 14, margin: 4 }); }
    catch { JsBarcode(svg.current, item.barcode, { format: 'CODE128', height: 50, fontSize: 14, margin: 4 }); }
  }, [item.barcode]);
  return (
    <Modal title="Cetak label barcode" onClose={onClose}>
      <div className="label-prev"><b>{item.nama}</b><span>{item.unitNama} · {rp(item.harga)}</span><svg ref={svg} /></div>
      <label>Jumlah label<input type="number" min={1} value={n} onChange={(e) => setN(Math.max(1, Number(e.target.value) || 1))} /></label>
      <div className="row end">
        <button onClick={() => { const html = Array.from({ length: n }, () => `<div style="text-align:center;margin-bottom:6mm"><b>${item.nama.replace(/</g, '')}</b><br>${item.unitNama} ${rp(item.harga)}<br>${svg.current?.outerHTML}</div>`).join(''); if (!browserPrint(html)) toast('Halaman ini tidak mengizinkan print. Buka aplikasi langsung di Chrome.', 'err'); }}>Print biasa</button>
        <button className="primary" disabled={!printerState()} onClick={async () => { try { await printLabel(item, n); toast('Label terkirim ke printer'); } catch (e: any) { toast(e.message, 'err'); } }}>{printerState() ? 'Cetak ke printer thermal' : 'Printer belum terhubung'}</button>
      </div>
    </Modal>
  );
}
