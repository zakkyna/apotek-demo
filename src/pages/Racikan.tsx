import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, actorOf, useAsync, Badge, MoneyInput, Confirm, Empty, Modal, TopButton, Icon, Waktu } from '../ui';
import { ScanBox } from '../scanner';
import { rp, num, jam, tgl } from '../lib/fmt';
import { recipeEstimate, produceRecipe, voidProduction, allocate } from '../lib/core';
import { saveRacikan, type RacikanIn } from '../lib/barang';
import { findUnit } from '../lib/scan';
import { rentang, batas } from '../lib/rentang';
import { useCatalog, stockText } from './Pos';

/** Racikan dijual di kasir seperti barang biasa. Menambah racikan tidak mengubah stok; menyiapkannya yang memakai bahan. */
export function Racikan() {
  const { can, toast, user } = useApp();
  const cat = useCatalog();
  const recipes = useLiveQuery(async () => { const arsip = new Set((await db.products.filter((p) => !p.aktif).toArray()).map((p) => p.id)); return (await db.recipes.toArray()).filter((r) => !arsip.has(r.productId)); }, []) || [];
  const [w, setW] = useState(() => rentang('30'));
  const [a, b] = batas(w);
  const productions = useLiveQuery(() => db.productions.where('createdAt').between(a, b).reverse().toArray(), [a, b]) || [];
  const [form, setForm] = useState<any>(null);
  const [siap, setSiap] = useState<any>(null);
  const [voidP, setVoidP] = useState<any>(null);
  return (
    <div className="page">
      <div className="page-h"><h1>Racikan</h1>{can('recipe.manage') && <TopButton primary label="Tambah racikan" short="Racikan" icon="plus" onClick={() => setForm({})} />}</div>
      {!recipes.length && <Empty title="Belum ada racikan" />}
      <div className="rac-l">{recipes.map((r) => { const u = cat.unitsOf(r.productId)[0]; const st = cat.stock(r.productId); return (
        <section key={r.id} className="card rac">
          <div className="rac-h"><b>{r.nama}</b><span className="amt">{u ? `${rp(u.hargaJual)} / ${u.nama}` : '-'}</span></div>
          <p className="small muted">{r.komponen.map((k: any) => `${num(k.qty)} ${k.unitNama} ${k.nama}`).join(', ')}, jadi {num(r.hasilPerResep)} {r.satuanHasil}</p>
          <p className={st > 0 ? '' : 'warn-c'}>{st > 0 ? `Siap dijual ${num(st)} ${r.satuanHasil}` : 'Belum disiapkan'}</p>
          <div className="row">
            {can('recipe.manage') && <button onClick={() => setForm(r)}>Ubah</button>}
            {can('recipe.produce') && <button className="primary grow" onClick={() => setSiap(r)}>Siapkan sekarang</button>}
          </div>
        </section>); })}</div>
      <h3>Sudah disiapkan</h3>
      <Waktu value={w} onChange={setW} />
      {!productions.length ? <Empty title="Tidak ada" /> : <div className="scroll"><table className="stack">
        <thead><tr><th className="nl">Waktu</th><th className="ti">Racikan</th><th className="mv">Jumlah</th>{can('report.view') && <th>Modal</th>}<th>Kedaluwarsa</th><th>Oleh</th><th></th></tr></thead>
        <tbody>{productions.map((p) => <tr key={p.id} className={p.status === 'void' ? 'void' : ''}><td>{jam(p.createdAt)}</td><td>{p.nama}</td><td>{num(p.qtyHasil)}</td>{can('report.view') && <td>{rp(p.modalTotal)}</td>}<td>{p.edHasil ? tgl(p.edHasil) : '-'}</td><td>{p.userNama}</td>
          <td>{p.status === 'void' ? <Badge tone="red">Dibatalkan</Badge> : can('recipe.produce') && <button onClick={() => setVoidP(p)}>Batalkan</button>}</td></tr>)}</tbody>
      </table></div>}
      {form && <RacikanForm r={form.id ? form : null} cat={cat} onClose={() => setForm(null)} onSaved={() => setForm(null)} />}
      {siap && <Siapkan r={siap} cat={cat} onClose={() => setSiap(null)} />}
      {voidP && <Confirm title="Batalkan racikan ini?" text={`${voidP.qtyHasil} ${voidP.nama} dihapus, bahannya kembali ke stok.`} danger yesLabel="Ya, batalkan" onNo={() => setVoidP(null)}
        onYes={async () => { try { await voidProduction(voidP.id, actorOf(user)); toast('Racikan dibatalkan'); } catch (e: any) { toast(e.message, 'err'); } setVoidP(null); }} />}
    </div>
  );
}

function RacikanForm({ r, cat, onClose, onSaved }: { r: any; cat: any; onClose: () => void; onSaved: () => void }) {
  const { can, approve, toast, user } = useApp();
  const unit = r ? cat.unitsOf(r.productId)[0] : null;
  const [f, setF] = useState<RacikanIn>(() => r ? { id: r.id, nama: r.nama, satuanHasil: r.satuanHasil, hasilPerResep: r.hasilPerResep, biayaRacik: r.biayaRacik || 0, komponen: r.komponen.map((k: any) => ({ ...k })), hargaJual: unit?.hargaJual || 0 } : { nama: '', satuanHasil: 'bungkus', hasilPerResep: 10, biayaRacik: 2000, komponen: [], hargaJual: 0 });
  const [q, setQ] = useState('');
  const obat = cat.products.filter((p: any) => p.tipe !== 'racikan');
  const s = q.trim().toLowerCase();
  const hasil = s.length >= 2 ? obat.filter((p: any) => p.nama.toLowerCase().includes(s) && !f.komponen.some((k) => k.productId === p.id)).slice(0, 6) : [];
  const tambah = (p: any) => { setQ(''); if (f.komponen.some((k) => k.productId === p.id)) return toast(`${p.nama} sudah ada`); const u = cat.unitsOf(p.id)[0]; setF({ ...f, komponen: [...f.komponen, { productId: p.id, nama: p.nama, unitNama: u.nama, qty: 1, qtyPcs: u.isiPcs }] }); };
  const upd = (i: number, patch: any) => setF({ ...f, komponen: f.komponen.map((k, j) => { if (j !== i) return k; const n = { ...k, ...patch }; n.qtyPcs = n.qty * (cat.unitsOf(n.productId).find((u: any) => u.nama === n.unitNama)?.isiPcs || 1); return n; }) });
  const est = useAsync(() => recipeEstimate(f, 1), [JSON.stringify([f.komponen, f.hasilPerResep, f.biayaRacik])]);
  const saran = f.komponen.length ? est?.hargaDefault || 0 : 0;
  const save = async () => {
    let by: any = null;
    if (r && unit && unit.hargaJual !== f.hargaJual) { by = await approve('price.change', `Ubah harga ${f.nama} dari ${rp(unit.hargaJual)} jadi ${rp(f.hargaJual)}`); if (!by) return; }
    try { await saveRacikan(f, actorOf(user), by ? actorOf(by) : null); toast(r ? 'Perubahan tersimpan' : `${f.nama.trim()} ditambahkan`); onSaved(); }
    catch (e: any) { toast(e.message, 'err'); }
  };
  return (
    <Modal title={r ? `Ubah ${r.nama}` : 'Tambah racikan'} onClose={onClose} wide>
      <label>Nama racikan<input value={f.nama} autoFocus={!r} placeholder="mis. Puyer batuk anak" onChange={(e) => setF({ ...f, nama: e.target.value })} /></label>
      <h4>Isinya</h4>
      <div className="bahan-l">{f.komponen.map((k, i) => <div key={k.productId} className="bahan">
        <b>{k.nama}</b>
        <input inputMode="numeric" value={k.qty || ''} aria-label={`Jumlah ${k.nama}`} onChange={(e) => upd(i, { qty: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
        <select value={k.unitNama} aria-label={`Satuan ${k.nama}`} onChange={(e) => upd(i, { unitNama: e.target.value })}>{cat.unitsOf(k.productId).map((u: any) => <option key={u.id}>{u.nama}</option>)}</select>
        <button className="ghost icon" aria-label={`Hapus ${k.nama}`} onClick={() => setF({ ...f, komponen: f.komponen.filter((_, j) => j !== i) })}><Icon name="silang" size={18} /></button>
      </div>)}</div>
      <ScanBox label="Cari obat untuk isi" placeholder={f.komponen.length ? 'Tambah obat lain' : 'Scan atau ketik nama obat'} value={q} onChange={setQ} onCode={(c) => { const u = findUnit(c, cat.units), p = u && obat.find((x: any) => x.id === u.productId); if (p) tambah(p); else if (hasil.length === 1) tambah(hasil[0]); }} />
      {s.length >= 2 && <div className="pilih-l">{hasil.map((p: any) => <button key={p.id} onClick={() => tambah(p)}>{p.nama}</button>)}{!hasil.length && <p className="muted small">Tidak ditemukan</p>}</div>}
      <div className="form-grid">
        <label>Jadi berapa<input inputMode="numeric" value={f.hasilPerResep || ''} onChange={(e) => setF({ ...f, hasilPerResep: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></label>
        <label>Satuan<input value={f.satuanHasil} onChange={(e) => setF({ ...f, satuanHasil: e.target.value })} /></label>
        <label>Ongkos racik per {f.satuanHasil || 'bungkus'}<MoneyInput value={f.biayaRacik} onChange={(n) => setF({ ...f, biayaRacik: n })} /></label>
        <label>Harga jual per {f.satuanHasil || 'bungkus'}<MoneyInput value={f.hargaJual} placeholder="Rp" onChange={(n) => setF({ ...f, hargaJual: n })} /></label>
      </div>
      {saran > 0 && saran !== f.hargaJual && <button className="link" onClick={() => setF({ ...f, hargaJual: saran })}>Pakai harga saran {rp(saran)}{can('report.view') && est ? ` (modal ${rp(est.modalPerHasil)})` : ''}</button>}
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button><button className="primary" onClick={save}>Simpan</button></div>
    </Modal>
  );
}

/** Pratinjau sebelum stok berubah: bahan apa yang dipakai, sisanya, dan dari tanggal kedaluwarsa mana. */
function Siapkan({ r, cat, onClose }: { r: any; cat: any; onClose: () => void }) {
  const { toast, user } = useApp();
  const [kali, setKali] = useState(1);
  const [busy, setBusy] = useState(false);
  const rows = useAsync(() => Promise.all(r.komponen.map(async (k: any) => {
    const need = k.qtyPcs * kali, ada = cat.stock(k.productId);
    let alloc: any[] = []; try { alloc = await allocate(k.productId, need); } catch { /* stok kurang, ditunjukkan di baris */ }
    return { ...k, need, ada, eds: [...new Set(alloc.map((x) => x.ed as string))].sort() };
  })), [kali, cat]) as any[] | undefined;
  const kurang = (rows || []).some((x) => x.need > x.ada);
  const maks = useMemo(() => Math.min(...r.komponen.map((k: any) => Math.floor(cat.stock(k.productId) / k.qtyPcs))), [cat]);
  const ed = (rows || []).flatMap((x) => x.eds).sort()[0];
  const n = r.hasilPerResep * kali;
  const buat = async () => {
    setBusy(true);
    try { const p = await produceRecipe(r.id, kali, actorOf(user)); toast(`${num(p.qtyHasil)} ${r.satuanHasil} siap dijual`); onClose(); }
    catch (e: any) { toast(e.message, 'err'); setBusy(false); }
  };
  return (
    <Modal title={`Siapkan ${r.nama}`} onClose={onClose}>
      <div className="mk-n"><span>Mau buat berapa?</span><div className="stepper"><button onClick={() => setKali(Math.max(1, kali - 1))} disabled={kali <= 1} aria-label="Kurangi">−</button><b>{num(n)} {r.satuanHasil}</b><button onClick={() => setKali(kali + 1)} disabled={kali >= maks} aria-label="Tambah">+</button></div></div>
      <h4>Bahan yang terpakai</h4>
      <ul className="pakai">{(rows || []).map((x) => { const us = cat.unitsOf(x.productId); return <li key={x.productId} className={x.need > x.ada ? 'kurang' : ''}>
        <span><b>{x.nama}</b>{x.eds.length > 0 && <small>kedaluwarsa {x.eds.map((e: string) => tgl(e)).join(', ')}</small>}</span>
        <span className="kan"><b>{stockText(x.need, us)}</b><small>{x.need > x.ada ? `stok hanya ${stockText(x.ada, us)}` : `sisa ${x.ada - x.need ? stockText(x.ada - x.need, us) : 'habis'}`}</small></span></li>; })}</ul>
      {!kurang && ed && <p className="jadi">Jadi <b>{num(n)} {r.satuanHasil}</b>, kedaluwarsa {tgl(ed)}</p>}
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button><button className="primary" disabled={!rows || kurang || busy} onClick={buat}>{kurang ? 'Bahan kurang' : `Siapkan ${num(n)} ${r.satuanHasil}`}</button></div>
    </Modal>
  );
}
