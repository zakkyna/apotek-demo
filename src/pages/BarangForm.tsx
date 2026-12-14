import React, { useState } from 'react';
import { uid } from '../db';
import { useApp, actorOf, Modal, MoneyInput, Icon } from '../ui';
import { ScanBox } from '../scanner';
import { newBarcode } from '../lib/core';
import { saveProduct, linkBarcode, similar, BarangGanda, normNama } from '../lib/barang';
import { normCode } from '../lib/scan';
import { LabelDialog } from './Products';

const BENTUK: [string, [string, number][]][] = [['Tablet atau kapsul', [['pcs', 1], ['strip', 10], ['box', 100]]], ['Botol', [['botol', 1]]], ['Tube atau pot', [['tube', 1]]], ['Lainnya', [['pcs', 1]]]];
const satuan = (nama: string, isiPcs: number) => ({ id: uid(), nama, isiPcs, hargaJual: 0, barcode: '' });

/**
 * Barang baru atau ubah data barang. Dipakai di Barang & stok dan langsung dari Terima barang.
 * Stok tidak diisi di sini: stok selalu ditambahkan ke barang lewat Terima barang.
 */
export function BarangForm({ prod, units: awal, nama, barcode, products, onClose, onSaved, onPilih }: {
  prod?: any; units?: any[]; nama?: string; barcode?: string; products: any[]; onClose: () => void;
  onSaved: (p: any) => void; onPilih?: (p: any) => void;
}) {
  const { can, approve, toast, user } = useApp();
  const baru = !prod?.id;
  const [p, setP] = useState<any>({ sku: '', tipe: 'obat', golongan: 'Bebas', minStok: 0, aktif: true, nama: nama || '', ...(prod || {}) });
  const [bentuk, setBentuk] = useState(BENTUK[0][0]);
  const [units, setUnits] = useState<any[]>(() => (awal || BENTUK[0][1].map(([n, i]) => satuan(n, i))).map((u, i, a) => (baru && barcode && (a.length === 1 ? i === 0 : i === 1) ? { ...u, barcode } : { ...u, barcode: u.barcode || '' })));
  const [ganda, setGanda] = useState<{ produk: any; m: string } | null>(null);
  const [label, setLabel] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const bolehData = baru || can('product.manage');
  const upd = (i: number, k: string, v: any) => setUnits(units.map((u, j) => (j === i ? { ...u, [k]: v } : u)));
  const pilihBentuk = (b: string) => { setBentuk(b); const kode = units.find((u) => u.barcode)?.barcode || ''; setUnits(BENTUK.find((x) => x[0] === b)![1].map(([n, i], j, a) => ({ ...satuan(n, i), barcode: kode && (a.length === 1 ? j === 0 : j === 1) ? kode : '' }))); };
  const mirip = baru && !ganda ? similar(p.nama, products) : [];
  const sama = mirip.find((x) => normNama(x.nama) === normNama(p.nama));

  const save = async () => {
    const kosong = units.find((u) => !(u.hargaJual > 0));
    if (!p.nama.trim()) return toast('Isi nama barang', 'err');
    if (kosong) return toast(`Isi harga jual per ${kosong.nama || 'satuan'}`, 'err');
    setBusy(true);
    try {
      let by: any = null;
      if (baru && !can('product.manage')) { by = await approve('product.manage', `Tambah barang baru ${p.nama.trim()}`); if (!by) return; }
      const berubah = !baru && units.some((u) => { const o = awal?.find((x) => x.id === u.id); return o && o.hargaJual !== u.hargaJual; });
      if (berubah) { by = await approve('price.change', `Ubah harga jual ${p.nama}: ${units.filter((u) => awal?.find((x) => x.id === u.id)?.hargaJual !== u.hargaJual).map((u) => `${u.nama} jadi Rp${u.hargaJual.toLocaleString('id-ID')}`).join(', ')}`); if (!by) return; }
      const saved = await saveProduct(p, units, actorOf(user), by && by.id !== user.id ? actorOf(by) : null);
      toast(baru ? `${saved.nama} ditambahkan` : 'Perubahan tersimpan'); onSaved(saved);
    } catch (e: any) { if (e instanceof BarangGanda) setGanda({ produk: e.produk, m: e.message }); else toast(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <Modal title={baru ? 'Barang baru' : `Ubah ${prod.nama}`} onClose={onClose} wide>
      <label>Nama barang<input value={p.nama} autoFocus={baru} placeholder="mis. Paracetamol 500 mg tablet" disabled={!bolehData} onChange={(e) => { setP({ ...p, nama: e.target.value }); setGanda(null); }} /></label>
      {ganda ? <div className="ganda" role="alert"><span><b>{ganda.m}</b> Tambah stoknya ke barang itu saja.</span>{onPilih && <button type="button" className="primary" onClick={() => onPilih(ganda.produk)}>Pakai {ganda.produk.nama}</button>}</div>
        : mirip.length > 0 && onPilih && <div className={'mirip' + (sama ? ' sama' : '')}><span>{sama ? 'Barang ini sudah ada' : 'Maksudnya yang ini?'}</span>{mirip.map((x) => <button type="button" key={x.id} onClick={() => onPilih(x)}>{x.nama}</button>)}</div>}
      <label>Golongan<select value={p.golongan} disabled={!bolehData || p.tipe === 'racikan'} onChange={(e) => setP({ ...p, golongan: e.target.value })}>{(p.tipe === 'racikan' ? ['Racikan'] : ['Bebas', 'Bebas terbatas', 'Keras', 'Alkes']).map((g) => <option key={g} value={g}>{g === 'Keras' ? 'Obat keras' : g === 'Alkes' ? 'Alat kesehatan' : `Obat ${g.toLowerCase()}`}</option>)}</select></label>
      {baru && <div className="bentuk"><span className="lbl">Bentuknya</span><div className="chips">{BENTUK.map(([b]) => <button type="button" key={b} className={bentuk === b ? 'act' : ''} aria-pressed={bentuk === b} onClick={() => pilihBentuk(b)}>{b}</button>)}</div></div>}
      <h4>Satuan dan harga jual</h4>
      <div className="satuan-l">{units.map((u, i) => (
        <div key={u.id} className="satuan">
          <label>Satuan<input value={u.nama} disabled={!bolehData} onChange={(e) => upd(i, 'nama', e.target.value)} /></label>
          <label>Isi{units[0]?.nama && i > 0 ? ` (${units[0].nama})` : ''}<input type="number" inputMode="numeric" min={1} value={u.isiPcs || ''} disabled={!bolehData || (i === 0 && u.isiPcs === 1)} onChange={(e) => upd(i, 'isiPcs', Number(e.target.value))} /></label>
          <label>Harga jual<MoneyInput value={u.hargaJual} placeholder="Rp" disabled={!bolehData && !can('price.change')} onChange={(n) => upd(i, 'hargaJual', n)} /></label>
          <label className="bc">Barcode<ScanBox label={`Barcode ${u.nama}`} placeholder="Scan, boleh kosong" value={u.barcode} disabled={!bolehData} onChange={(v) => upd(i, 'barcode', v)} onCode={(c) => upd(i, 'barcode', normCode(c))} /></label>
          {(u.barcodeLain || []).length > 0 && <small className="muted bc">Kode lain: {u.barcodeLain.join(', ')}</small>}
          <div className="sat-a">
            {bolehData && !u.barcode && <button type="button" className="link" onClick={async () => upd(i, 'barcode', await newBarcode())}>Buat barcode sendiri</button>}
            {u.barcode && !baru && <button type="button" className="link" onClick={() => setLabel({ nama: p.nama, unitNama: u.nama, harga: u.hargaJual, barcode: u.barcode })}>Cetak label</button>}
            {bolehData && i > 0 && <button type="button" className="link danger-t" onClick={() => setUnits(units.filter((_, j) => j !== i))}>Hapus satuan</button>}
          </div>
        </div>))}</div>
      {bolehData && <button type="button" onClick={() => setUnits([...units, satuan('', 0)])}><Icon name="plus" size={18} />Satuan lain</button>}
      <details className="lain"><summary>Pengingat stok dan kode<Icon name="bawah" size={18} /></summary><div className="form-grid">
        <label>Ingatkan kalau stok di bawah ({units[0]?.nama || 'pcs'})<input type="number" inputMode="numeric" value={p.minStok || ''} disabled={!bolehData} placeholder="0" onChange={(e) => setP({ ...p, minStok: e.target.value })} /></label>
        <label>Kode barang<input value={p.sku} disabled={!bolehData} placeholder="dibuat otomatis" onChange={(e) => { setP({ ...p, sku: e.target.value }); setGanda(null); }} /></label>
        {!baru && <label className="check"><input type="checkbox" checked={p.aktif} disabled={!bolehData} onChange={(e) => setP({ ...p, aktif: e.target.checked })} /> Masih dijual</label>}
      </div></details>
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button><button className="primary" disabled={busy || !!sama} onClick={save}>Simpan</button></div>
      {label && <LabelDialog item={label} onClose={() => setLabel(null)} />}
    </Modal>
  );
}

/** Barcode yang belum terdaftar dipasang ke barang yang sudah ada, atau jadi barang baru. */
export function KodeBaru({ code, cat, onClose, onDone }: { code: string; cat: any; onClose: () => void; onDone: (unit: any, baru?: any) => void }) {
  const { approve, toast, user } = useApp();
  const [q, setQ] = useState('');
  const [p, setP] = useState<any>(null);
  const [baru, setBaru] = useState(false);
  const list = q.trim().length >= 2 ? cat.products.filter((x: any) => x.nama.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];
  const pasang = async (u: any) => {
    const a = await approve('product.manage', `Pasang barcode ${code} ke ${p.nama}, ${u.nama}`); if (!a) return;
    try { const r = await linkBarcode(u.id, code, actorOf(user), actorOf(a)); toast('Barcode terdaftar'); onDone(r); } catch (e: any) { toast(e.message, 'err'); }
  };
  if (baru) return <BarangForm nama={q} barcode={code} products={cat.products} onClose={() => setBaru(false)} onSaved={(x) => onDone(null, x)} onPilih={(x) => { setBaru(false); setP(x); }} />;
  return (
    <Modal title="Daftarkan barcode" onClose={onClose}>
      <p className="kode"><Icon name="scan" size={18} />{code}</p>
      {!p ? <>
        <label>Ini barcode barang apa?<input autoFocus value={q} placeholder="Ketik nama barang" onChange={(e) => setQ(e.target.value)} /></label>
        {list.length > 0 && <div className="pilih-l">{list.map((x: any) => <button key={x.id} onClick={() => setP(x)}>{x.nama}</button>)}</div>}
        <button className="baru-b" onClick={() => setBaru(true)}><Icon name="plus" size={18} />{q.trim() ? `Barang baru: ${q.trim()}` : 'Barang baru'}</button>
      </> : <>
        <p><b>{p.nama}</b> <button className="link" onClick={() => setP(null)}>Ganti</button></p>
        <span className="lbl">Barcode ini ada di</span>
        <div className="pilih-l">{cat.unitsOf(p.id).map((u: any) => <button key={u.id} onClick={() => pasang(u)}>{u.nama}{u.isiPcs > 1 && <small>isi {u.isiPcs}</small>}</button>)}</div>
      </>}
    </Modal>
  );
}
