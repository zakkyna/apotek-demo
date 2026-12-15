import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../db';
import { useApp, actorOf, Modal, MoneyInput, Icon } from '../ui';
import { ScanBox } from '../scanner';
import { newBarcode } from '../lib/core';
import { saveProduct, linkBarcode, similar, BarangGanda, normNama, satukanKode } from '../lib/barang';
import { normCode } from '../lib/scan';
import { tambahKategori, TANPA_KATEGORI } from '../lib/kategori';
import { kirimCatatanKode } from '../lib/catatan';
import { PESAN_IZIN } from '../lib/core';
import { LabelDialog } from './Products';

const BENTUK: [string, [string, number][]][] = [['Tablet atau kapsul', [['pcs', 1], ['strip', 10], ['box', 100]]], ['Botol', [['botol', 1]]], ['Tube atau pot', [['tube', 1]]], ['Lainnya', [['pcs', 1]]]];
const GOLONGAN: [string, string][] = [['Bebas', 'Obat bebas'], ['Bebas terbatas', 'Obat bebas terbatas'], ['Keras', 'Obat keras'], ['', 'Bukan obat']];
const satuan = (nama: string, isiPcs: number) => ({ id: uid(), nama, isiPcs, hargaJual: 0 });

/**
 * Barang baru atau ubah data barang. Dipakai di Barang & stok dan langsung dari Terima barang.
 * Stok tidak diisi di sini: stok selalu ditambahkan ke barang lewat Terima barang.
 */
export function BarangForm({ prod, units: awal, nama, barcode, products, onClose, onSaved, onPilih }: {
  prod?: any; units?: any[]; nama?: string; barcode?: string; products: any[]; onClose: () => void;
  onSaved: (p: any) => void; onPilih?: (p: any) => void;
}) {
  const { can, toast, user } = useApp();
  const baru = !prod?.id;
  const [p, setP] = useState<any>({ sku: '', tipe: 'obat', golongan: 'Bebas', kategoriId: '', minStok: 0, aktif: true, nama: nama || '', ...(prod || {}) });
  const [bentuk, setBentuk] = useState(BENTUK[0][0]);
  const [units, setUnits] = useState<any[]>(() => awal || BENTUK[0][1].map(([n, i]) => satuan(n, i)));
  // Satu barcode untuk satu barang (disimpan di satuan terkecil).
  const awalKode = awal ? satukanKode([...awal].sort((a, b) => (a.isiPcs || 0) - (b.isiPcs || 0))).find((u) => u.barcode || u.barcodeLain) : null;
  const [kode, setKode] = useState<string>(barcode || awalKode?.barcode || '');
  const kodeLain: string[] = awalKode?.barcodeLain || [];
  const [ganda, setGanda] = useState<{ produk: any; m: string } | null>(null);
  const [label, setLabel] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const kats = (useLiveQuery(() => db.categories.toArray(), []) || []).filter((c) => !c.dihapus).sort((a, b) => a.nama.localeCompare(b.nama));
  const [katBaru, setKatBaru] = useState<string | null>(null);
  // Kategori yang sudah dihapus tampil sebagai Tanpa kategori.
  const katId = kats.some((c) => c.id === p.kategoriId) ? p.kategoriId : '';
  const tambahKat = async () => {
    try { const c = await tambahKategori(katBaru || '', actorOf(user)); setP({ ...p, kategoriId: c.id }); setKatBaru(null); toast(`Kategori ${c.nama} ditambahkan`); } catch (e: any) { toast(e.message, 'err'); }
  };
  const bolehData = can('product.manage');
  const bolehHarga = bolehData || can('price.change');
  const upd = (i: number, k: string, v: any) => setUnits(units.map((u, j) => (j === i ? { ...u, [k]: v } : u)));
  const pilihBentuk = (b: string) => { setBentuk(b); setUnits(BENTUK.find((x) => x[0] === b)![1].map(([n, i]) => satuan(n, i))); };
  const kecil = units.find((u) => Number(u.isiPcs) === 1) || units[0];
  const mirip = baru && !ganda ? similar(p.nama, products) : [];
  const sama = mirip.find((x) => normNama(x.nama) === normNama(p.nama));

  const save = async () => {
    const kosong = units.find((u) => !(u.hargaJual > 0));
    if (!bolehHarga) return toast(PESAN_IZIN, 'err');
    if (!p.nama.trim()) return toast('Isi nama barang', 'err');
    if (kosong) return toast(`Isi harga jual per ${kosong.nama || 'satuan'}`, 'err');
    setBusy(true);
    try {
      const isi = units.map((u) => (u === kecil ? { ...u, barcode: kode.trim() || null } : { ...u, barcode: null }));
      const saved = await saveProduct(p, isi, actorOf(user));
      toast(baru ? `${saved.nama} ditambahkan` : 'Perubahan tersimpan'); onSaved(saved);
    } catch (e: any) { if (e instanceof BarangGanda) setGanda({ produk: e.produk, m: e.message }); else toast(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <Modal title={baru ? 'Barang baru' : `Ubah ${prod.nama}`} onClose={onClose} wide>
      <label>Nama barang<input value={p.nama} autoFocus={baru} placeholder="mis. Paracetamol 500 mg tablet" disabled={!bolehData} onChange={(e) => { setP({ ...p, nama: e.target.value }); setGanda(null); }} /></label>
      {ganda ? <div className="ganda" role="alert"><span><b>{ganda.m}</b> {ganda.produk.aktif === false ? (user.isOwner ? 'Pulihkan dari Barang & stok, bagian Diarsipkan.' : 'Minta pemilik memulihkannya.') : 'Tambah stoknya ke barang itu saja.'}</span>{onPilih && ganda.produk.aktif !== false && <button type="button" className="primary" onClick={() => onPilih(ganda.produk)}>Pakai {ganda.produk.nama}</button>}</div>
        : mirip.length > 0 && onPilih && <div className={'mirip' + (sama ? ' sama' : '')}><span>{sama ? 'Barang ini sudah ada' : 'Maksudnya yang ini?'}</span>{mirip.map((x) => <button type="button" key={x.id} onClick={() => onPilih(x)}>{x.nama}</button>)}</div>}
      <div className="form-grid">
        <label>Golongan obat<select value={p.tipe === 'racikan' ? 'Racikan' : p.golongan || ''} disabled={!bolehData || p.tipe === 'racikan'} onChange={(e) => setP({ ...p, golongan: e.target.value })}>{p.tipe === 'racikan' ? <option value="Racikan">Racikan</option> : GOLONGAN.map(([g, l]) => <option key={g} value={g}>{l}</option>)}</select></label>
        {katBaru === null
          ? <label>Kategori<select value={katId} disabled={!bolehData} onChange={(e) => (e.target.value === '+baru' ? setKatBaru('') : setP({ ...p, kategoriId: e.target.value }))}><option value="">{TANPA_KATEGORI}</option>{kats.map((c) => <option key={c.id} value={c.id}>{c.nama}</option>)}{user.isOwner && bolehData && <option value="+baru">+ Kategori baru</option>}</select></label>
          : <div className="kat-baru"><span className="lbl">Kategori baru</span><div className="row"><input autoFocus aria-label="Nama kategori baru" value={katBaru} placeholder="mis. Susu" onChange={(e) => setKatBaru(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); tambahKat(); } }} /><button type="button" className="primary" disabled={!katBaru.trim()} onClick={tambahKat}>Tambah</button><button type="button" className="ghost" onClick={() => setKatBaru(null)}>Batal</button></div></div>}
      </div>
      {baru && <div className="bentuk"><span className="lbl">Bentuknya</span><div className="chips">{BENTUK.map(([b]) => <button type="button" key={b} className={bentuk === b ? 'act' : ''} aria-pressed={bentuk === b} onClick={() => pilihBentuk(b)}>{b}</button>)}</div></div>}
      <div className="bc-b">
        <label>Barcode<ScanBox label="Barcode barang" placeholder="Scan, boleh kosong" value={kode} disabled={!bolehData} onChange={setKode} onCode={(c) => setKode(normCode(c))} /></label>
        {kodeLain.length > 0 && <small className="muted">Kode lain: {kodeLain.join(', ')}</small>}
        <div className="sat-a">
          {bolehData && !kode && <button type="button" className="link" onClick={async () => setKode(await newBarcode())}>Buat barcode sendiri</button>}
          {kode && !baru && kecil && <button type="button" className="link" onClick={() => setLabel({ nama: p.nama, unitNama: kecil.nama, harga: kecil.hargaJual, barcode: kode })}>Cetak label</button>}
        </div>
      </div>
      <h4>Satuan dan harga jual</h4>
      <div className="satuan-l">{units.map((u, i) => (
        <div key={u.id} className="satuan">
          <label>Satuan<input value={u.nama} disabled={!bolehData} onChange={(e) => upd(i, 'nama', e.target.value)} /></label>
          <label>Isi{units[0]?.nama && i > 0 ? ` (${units[0].nama})` : ''}<input type="number" inputMode="numeric" min={1} value={u.isiPcs || ''} disabled={!bolehData || (i === 0 && u.isiPcs === 1)} onChange={(e) => upd(i, 'isiPcs', Number(e.target.value))} /></label>
          <label>Harga jual<MoneyInput value={u.hargaJual} placeholder="Rp" disabled={!bolehData && !can('price.change')} onChange={(n) => upd(i, 'hargaJual', n)} /></label>
          <div className="sat-a">
            {bolehData && i > 0 && <button type="button" className="link danger-t" onClick={() => setUnits(units.filter((_, j) => j !== i))}>Hapus satuan</button>}
          </div>
        </div>))}</div>
      {bolehData && <button type="button" onClick={() => setUnits([...units, satuan('', 0)])}><Icon name="plus" size={18} />Satuan lain</button>}
      <details className="lain"><summary>Pengingat stok dan kode<Icon name="bawah" size={18} /></summary><div className="form-grid">
        <label>Ingatkan kalau stok di bawah ({units[0]?.nama || 'pcs'})<input type="number" inputMode="numeric" value={p.minStok || ''} disabled={!bolehData} placeholder="0" onChange={(e) => setP({ ...p, minStok: e.target.value })} /></label>
        <label>Kode barang<input value={p.sku} disabled={!bolehData} placeholder="dibuat otomatis" onChange={(e) => { setP({ ...p, sku: e.target.value }); setGanda(null); }} /></label>
      </div></details>
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button><button className="primary" disabled={busy || !!sama || !bolehHarga} onClick={save}>Simpan</button></div>
      {label && <LabelDialog item={label} onClose={() => setLabel(null)} />}
    </Modal>
  );
}

/** Barcode yang belum terdaftar dipasang ke barang yang sudah ada, atau jadi barang baru. */
export function KodeBaru({ code, cat, onClose, onDone }: { code: string; cat: any; onClose: () => void; onDone: (unit: any, baru?: any) => void }) {
  const { toast, user } = useApp();
  const [q, setQ] = useState('');
  const [p, setP] = useState<any>(null);
  const [baru, setBaru] = useState(false);
  const list = q.trim().length >= 2 ? cat.products.filter((x: any) => x.nama.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];
  const pasang = async (u: any) => {
    try { const r = await linkBarcode(u.id, code, actorOf(user)); toast('Barcode terdaftar'); onDone(r); } catch (e: any) { toast(e.message, 'err'); }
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
        <button className="primary" onClick={() => { const us = cat.unitsOf(p.id); pasang(us.find((u: any) => u.isiPcs === 1) || us[0]); }}>Pasang barcode ke barang ini</button>
      </>}
    </Modal>
  );
}

/**
 * Kode yang tidak dikenal. Yang berizin ubah data barang bisa mendaftarkannya; yang lain (kasir) hanya mengabari
 * pemilik atau apoteker, dan tidak bisa membuat atau menautkan barcode.
 */
export function KodeTakDikenal({ kode, onDaftar }: { kode: string; onDaftar?: () => void }) {
  const { can, toast, user } = useApp();
  const c = normCode(kode);
  const terkirim = useLiveQuery(async () => !!(await db.notes.where('status').equals('baru').filter((n) => n.jenis === 'kode-baru' && n.kode === c).first()), [c]);
  if (can('product.manage')) return <div className="empty"><b>Kode {kode} belum terdaftar</b>{onDaftar && <button className="primary" onClick={onDaftar}>Daftarkan kode ini</button>}</div>;
  const kirim = async () => { try { await kirimCatatanKode(kode, actorOf(user)); toast('Pemilik sudah dikabari'); } catch (e: any) { toast(e.message, 'err'); } };
  return <div className="empty"><b>Barang belum terdaftar</b>{terkirim ? <p className="ok-line"><Icon name="cek" size={20} />Sudah dikabari</p> : <button className="primary" onClick={kirim}>Kabari pemilik</button>}</div>;
}
