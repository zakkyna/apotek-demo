import React, { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import JsBarcode from 'jsbarcode';
import { db } from '../db';
import { useApp, actorOf, Modal, Badge, Empty, TopButton, Confirm } from '../ui';
import { tambahKategori, ubahNamaKategori, hapusKategori, TANPA_KATEGORI } from '../lib/kategori';
import { hapusBarang, pulihkanBarang, punyaRiwayat } from '../lib/barang';
import { ScanBox } from '../scanner';
import { rp, num, ymd, tgl, daysUntil } from '../lib/fmt';
import { findUnit, sepertiKode } from '../lib/scan';
import { printLabel, printerState, browserPrint } from '../lib/printer';
import { useCatalog, stockText } from './Pos';
import { BarangForm, KodeBaru, KodeTakDikenal } from './BarangForm';
import { TerimaBarang } from './Terima';
import { KodeBaruPanel } from './KodeBelumAda';

/** Data induk: satu barang satu baris. Stok ditambah lewat Terima barang ke barang yang sudah ada. */
export function Products() {
  const { can, user } = useApp();
  const cat = useCatalog();
  const [s, setS] = useState('');
  const [buka, setBuka] = useState<string | null>(null);
  const [baru, setBaru] = useState<null | { nama: string; barcode: string }>(null);
  const [terima, setTerima] = useState<string | null>(null);
  const [kode, setKode] = useState('');
  const [kat, setKat] = useState(false);
  const [pilih, setFilter] = useState('semua');
  const mati = useLiveQuery(() => db.products.filter((p) => !p.aktif).toArray(), []) || [];
  // Arsip terakhir dipulihkan: kembali ke daftar barang, bukan daftar kosong.
  const filter = pilih === 'mati' && !mati.length ? 'semua' : pilih;
  const today = ymd(Date.now());
  const kelola = can('product.manage');
  const scan = findUnit(s, cat.units);
  const cocok = (p: any) => p.nama.toLowerCase().includes(s.trim().toLowerCase()) || (p.sku || '').toLowerCase().includes(s.trim().toLowerCase()) || scan?.productId === p.id;
  const semua = (filter === 'mati' ? mati : cat.products).map((p) => {
    const bs = cat.byProd[p.id] || [];
    const st = cat.stock(p.id);
    const edNear = bs.find((b) => b.ed >= today)?.ed;
    const expired = bs.filter((b) => b.ed < today).reduce((a, b) => a + b.qtyPcs, 0);
    return { p, st, edNear, expired, low: st <= (p.minStok || 0), soon: edNear && daysUntil(edNear) <= 90, nEd: new Set(bs.map((b) => b.ed)).size };
  });
  const uji: Record<string, (r: any) => boolean> = { semua: () => true, rendah: (r) => r.low, ed: (r) => !!(r.soon || r.expired), mati: () => true };
  const rows = semua.filter((r) => cocok(r.p) && uji[filter](r)).sort((a, b) => a.p.nama.localeCompare(b.p.nama));
  const jml = (k: string) => (k === 'mati' ? mati.length : filter === 'mati' ? '' : semua.filter(uji[k]).length);
  const angka = sepertiKode(s);

  return (
    <div className="page">
      <div className="page-h"><h1>Barang &amp; stok</h1>
        <div className="row">
          {user.isOwner && <TopButton label="Kategori" short="Kategori" onClick={() => setKat(true)} />}
          {kelola && <TopButton primary label="Barang baru" short="Barang" icon="plus" onClick={() => setBaru({ nama: '', barcode: '' })} />}
        </div>
      </div>
      {!user.isOwner && <KodeBaruPanel />}
      <ScanBox label="Cari barang" placeholder="Scan atau ketik nama barang" value={s} onChange={setS} grab onCode={(c) => { const u = findUnit(c, cat.units); if (u) setBuka(u.productId); else if (rows.length === 1) setBuka(rows[0].p.id); else if (!rows.length && kelola && sepertiKode(c)) setKode(c); }} />
      <div className="chips">{[['semua', 'Semua'], ['rendah', 'Hampir habis'], ['ed', 'Segera kedaluwarsa'], ...(user.isOwner && mati.length ? [['mati', 'Diarsipkan']] : [])].map(([k, l]) => <button key={k} className={filter === k ? 'act' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}<span className="cnt">{jml(k)}</span></button>)}</div>
      {rows.length > 0 && <div className="scroll">
        <table className="stack">
          <thead><tr><th>Barang</th><th className="hm">Kode</th><th className="mv">Sisa stok</th><th className="nl">Harga jual</th><th>Kedaluwarsa terdekat</th><th></th></tr></thead>
          <tbody>
            {rows.map(({ p, st, edNear, expired, low, soon, nEd }) => (
              <tr key={p.id}>
                <td><b>{p.nama}</b> {p.tipe === 'racikan' && <Badge tone="blue">Racikan</Badge>}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{p.sku}</td>
                <td>{st > 0 ? stockText(st, cat.unitsOf(p.id)) : 'Habis'} {low && st > 0 && <Badge tone="amber">Hampir habis</Badge>}</td>
                <td className="small">{cat.unitsOf(p.id).map((u) => `${u.nama} ${rp(u.hargaJual)}`).join(', ')}</td>
                <td>{edNear ? tgl(edNear) : '-'} {soon && <Badge tone="amber">{daysUntil(edNear!)} hari lagi</Badge>} {expired > 0 && <Badge tone="red">{num(expired)} pcs sudah lewat</Badge>}{nEd > 1 && <small className="muted"> {nEd} tanggal</small>}</td>
                <td><button onClick={() => setBuka(p.id)}>Buka</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
      {!rows.length && (s.trim() ? (angka ? <KodeTakDikenal kode={s.trim()} onDaftar={() => setKode(s.trim())} /> : <div className="empty"><b>"{s.trim()}" belum ada</b>{kelola && <button className="primary" onClick={() => setBaru({ nama: s.trim(), barcode: '' })}>Tambah barang baru</button>}</div>) : semua.length ? <Empty title="Tidak ada" /> : <div className="empty"><b>Belum ada barang</b>{kelola && <button className="primary" onClick={() => setBaru({ nama: '', barcode: '' })}>Tambah barang pertama</button>}</div>)}
      {buka && <ProductDetail id={buka} cat={cat} onClose={() => setBuka(null)} onTambah={() => { setTerima(buka); setBuka(null); }} />}
      {baru && <BarangForm {...baru} products={[...cat.products, ...mati]} onClose={() => setBaru(null)} onPilih={(p) => { setBaru(null); setBuka(p.id); }} onSaved={(p) => { setBaru(null); setS(''); setBuka(p.id); }} />}
      {kode && <KodeBaru code={kode} cat={cat} onClose={() => setKode('')} onDone={(u, p) => { setKode(''); setS(''); setBuka(u ? u.productId : p.id); }} />}
      {terima && <TerimaBarang pid={terima} onClose={() => setTerima(null)} />}
      {kat && <KategoriDialog onClose={() => setKat(false)} />}
    </div>
  );
}

/** Kelola kategori barang (pemilik): tambah, ganti nama, hapus. Barang yang memakai kategori dipindah dulu saat dihapus. */
function KategoriDialog({ onClose }: { onClose: () => void }) {
  const { user, toast } = useApp();
  const kats = (useLiveQuery(() => db.categories.toArray(), []) || []).filter((c) => !c.dihapus).sort((a, b) => a.nama.localeCompare(b.nama));
  const prods = useLiveQuery(() => db.products.toArray(), []) || [];
  const jml = (id: string) => prods.filter((p) => p.kategoriId === id).length;
  const [baru, setBaru] = useState('');
  const [ubah, setUbah] = useState<{ id: string; nama: string } | null>(null);
  const [hapus, setHapus] = useState<any>(null);
  const [tujuan, setTujuan] = useState('');
  const jalan = async (f: () => Promise<any>, ok: string, selesai?: () => void) => { try { await f(); toast(ok); selesai?.(); } catch (e: any) { toast(e.message, 'err'); } };
  const n = hapus ? jml(hapus.id) : 0;
  return (
    <Modal title="Kategori barang" onClose={onClose}>
      {kats.length > 0 && <ul className="ed-l kat-l">{kats.map((c) => (
        <li key={c.id}>{ubah?.id === c.id
          ? <form className="row kat-u" onSubmit={(e) => { e.preventDefault(); jalan(() => ubahNamaKategori(c.id, ubah.nama, actorOf(user)), 'Nama kategori diganti', () => setUbah(null)); }}>
            <input autoFocus aria-label="Nama kategori" value={ubah.nama} onChange={(e) => setUbah({ id: c.id, nama: e.target.value })} />
            <button className="primary" disabled={!ubah.nama.trim()}>Simpan</button><button type="button" className="ghost" onClick={() => setUbah(null)}>Batal</button>
          </form>
          : <><span><b>{c.nama}</b><small>{jml(c.id)} barang</small></span>
            <span className="row"><button className="link" onClick={() => setUbah({ id: c.id, nama: c.nama })}>Ganti nama</button><button className="link danger-t" onClick={() => { setTujuan(''); setHapus(c); }}>Hapus</button></span></>}
        </li>))}</ul>}
      <form className="row kat-b" onSubmit={(e) => { e.preventDefault(); jalan(() => tambahKategori(baru, actorOf(user)), `Kategori ${baru.trim()} ditambahkan`, () => setBaru('')); }}>
        <label>Kategori baru<input value={baru} placeholder="mis. Susu" onChange={(e) => setBaru(e.target.value)} /></label>
        <button className="primary" disabled={!baru.trim()}>Tambah</button>
      </form>
      {hapus && (n === 0
        ? <Confirm title={`Hapus ${hapus.nama}?`} text="Tidak ada barang yang memakai kategori ini." danger yesLabel="Hapus kategori" onNo={() => setHapus(null)} onYes={() => jalan(() => hapusKategori(hapus.id, '', actorOf(user)), `Kategori ${hapus.nama} dihapus`, () => setHapus(null))} />
        : <Modal title={`Hapus ${hapus.nama}?`} onClose={() => setHapus(null)}>
          <p><b>{n} barang</b> memakai kategori ini.</p>
          <label>Pindahkan ke<select value={tujuan} onChange={(e) => setTujuan(e.target.value)}><option value="">{TANPA_KATEGORI}</option>{kats.filter((c) => c.id !== hapus.id).map((c) => <option key={c.id} value={c.id}>{c.nama}</option>)}</select></label>
          <div className="row end"><button className="ghost" onClick={() => setHapus(null)}>Batal</button><button className="danger" onClick={() => jalan(() => hapusKategori(hapus.id, tujuan, actorOf(user)), `Kategori ${hapus.nama} dihapus`, () => setHapus(null))}>Hapus kategori</button></div>
        </Modal>)}
    </Modal>
  );
}

/** Satu barang: sisa stok per tanggal kedaluwarsa, harga, dan dua tindakan: tambah stok atau ubah data. */
function ProductDetail({ id, cat, onClose, onTambah }: { id: string; cat: any; onClose: () => void; onTambah: () => void }) {
  const { can, user, toast } = useApp();
  const p = useLiveQuery(() => db.products.get(id), [id]);
  const [ubah, setUbah] = useState(false);
  const [hapus, setHapus] = useState<{ riwayat: boolean } | null>(null);
  if (!p) return null;
  const us = cat.unitsOf(id), today = ymd(Date.now());
  const eds: Record<string, { pcs: number; batch: string[]; modal: Set<number> }> = {};
  for (const b of cat.byProd[id] || []) { const e = (eds[b.ed] ||= { pcs: 0, batch: [], modal: new Set() }); e.pcs += b.qtyPcs; if (b.noBatch && !e.batch.includes(b.noBatch)) e.batch.push(b.noBatch); e.modal.add(b.hargaBeliPerPcs); }
  const rows = Object.entries(eds).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const sisa = rows.reduce((a, [, e]) => a + e.pcs, 0);
  const pertama = rows.find(([ed]) => ed >= today)?.[0];
  if (ubah) return <BarangForm prod={p} units={us} products={cat.products} onClose={() => setUbah(false)} onSaved={() => setUbah(false)} />;
  return (
    <Modal title={p.nama} onClose={onClose}>
      <div className="stok-b"><span>Sisa stok</span><b>{cat.stock(id) > 0 ? stockText(cat.stock(id), us) : 'Habis'}</b>{!p.aktif && <Badge>Diarsipkan</Badge>}</div>
      {rows.length > 0 && <ul className="ed-l">{rows.map(([ed, e]) => <li key={ed} className={ed < today ? 'lewat' : ''}><span><b>{tgl(ed)}</b><small>{ed < today ? 'Sudah lewat, jangan dijual' : ed === pertama && rows.length > 1 ? 'Dijual lebih dulu' : daysUntil(ed) <= 90 ? `${daysUntil(ed)} hari lagi` : ''}{e.batch.length ? `${ed === pertama || ed < today || daysUntil(ed) <= 90 ? ', ' : ''}batch ${e.batch.join(', ')}` : ''}</small></span><span className="kan">{stockText(e.pcs, us)}{can('report.view') && <small>modal {[...e.modal].map((x) => rp(x)).join(' / ')} per {us[0]?.nama}</small>}</span></li>)}</ul>}
      <dl className="sum">{us.map((u: any) => <React.Fragment key={u.id}><dt>Harga {u.nama}{u.isiPcs > 1 ? ` isi ${u.isiPcs}` : ''}</dt><dd>{rp(u.hargaJual)}</dd></React.Fragment>)}</dl>
      {user.isOwner && p.aktif && <button className="ghost danger-t hapus-b" onClick={async () => setHapus({ riwayat: await punyaRiwayat(id) })}>Hapus barang</button>}
      <div className="row end">
        {user.isOwner && !p.aktif && <button className="primary" onClick={async () => { try { await pulihkanBarang(id, actorOf(user)); toast(`${p.nama} dijual lagi`); onClose(); } catch (e: any) { toast(e.message, 'err'); } }}>Pulihkan</button>}
        {p.aktif && (can('product.manage') || can('price.change')) && p.tipe !== 'racikan' && <button onClick={() => setUbah(true)}>Ubah data</button>}
        {can('purchase.create') && p.tipe !== 'racikan' && p.aktif && <button className="primary" onClick={onTambah}>Tambah stok</button>}
      </div>
      {hapus && <Modal title={`Hapus ${p.nama}?`} onClose={() => setHapus(null)}>
        {sisa > 0 && <p className="warn"><b>Masih ada stok {stockText(sisa, us)}.</b> Stok itu tidak bisa dijual lagi.</p>}
        <p>{hapus.riwayat ? 'Barang hilang dari daftar dan kasir. Laporan lama tetap utuh, dan barang bisa dipulihkan dari bagian Diarsipkan.' : 'Barang ini belum pernah dipakai, jadi dihapus permanen dan tidak bisa dikembalikan.'}</p>
        <div className="row end"><button className="ghost" onClick={() => setHapus(null)}>Batal</button><button className="danger" onClick={async () => { try { const h = await hapusBarang(id, actorOf(user)); toast(h === 'dihapus' ? `${p.nama} dihapus` : `${p.nama} diarsipkan`); onClose(); } catch (e: any) { toast(e.message, 'err'); setHapus(null); } }}>{hapus.riwayat ? 'Hapus dan arsipkan' : 'Hapus permanen'}</button></div>
      </Modal>}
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
      <div className="label-prev"><b>{item.nama}</b><span>{item.unitNama}, {rp(item.harga)}</span><svg ref={svg} /></div>
      <label>Jumlah label<input type="number" min={1} value={n} onChange={(e) => setN(Math.max(1, Number(e.target.value) || 1))} /></label>
      <div className="row end">
        <button onClick={() => { const html = Array.from({ length: n }, () => `<div style="text-align:center;margin-bottom:6mm"><b>${item.nama.replace(/</g, '')}</b><br>${item.unitNama} ${rp(item.harga)}<br>${svg.current?.outerHTML}</div>`).join(''); if (!browserPrint(html)) toast('Tidak bisa mencetak di sini. Buka aplikasi di Chrome.', 'err'); }}>Cetak biasa</button>
        <button className="primary" disabled={!printerState()} onClick={async () => { try { await printLabel(item, n); toast('Label dicetak'); } catch (e: any) { toast(e.message, 'err'); } }}>{printerState() ? 'Cetak ke printer struk' : 'Printer belum terhubung'}</button>
      </div>
    </Modal>
  );
}
