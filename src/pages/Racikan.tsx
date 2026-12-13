import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put, uid } from '../db';
import { useApp, actorOf, Badge, MoneyInput, Confirm, Hint } from '../ui';
import { rp, num, jam, tgl } from '../lib/fmt';
import { recipeEstimate, produceRecipe, voidProduction, logChange, logActivity } from '../lib/core';
import { useCatalog, stockText } from './Pos';

export function Racikan() {
  const { can, toast, user, approve } = useApp();
  const cat = useCatalog();
  const recipes = useLiveQuery(() => db.recipes.toArray(), []) || [];
  const productions = useLiveQuery(() => db.productions.orderBy('createdAt').reverse().limit(30).toArray(), []) || [];
  const [selId, setSelId] = useState<string | null>(null);
  const sel = recipes.find((r) => r.id === selId) || recipes[0];
  const [draft, setDraft] = useState<any>(null);
  const [kali, setKali] = useState(1);
  const [est, setEst] = useState<any>(null);
  const [voidP, setVoidP] = useState<any>(null);
  const r = draft || sel;

  useEffect(() => { setDraft(null); }, [selId]);
  useEffect(() => { if (r) recipeEstimate(r, kali).then(setEst); }, [r, kali, cat]);

  const unit = r ? cat.units.find((u) => u.productId === r.productId) : null;
  const editable = can('recipe.manage');
  const obat = cat.products.filter((p) => p.tipe !== 'racikan');

  const setK = (i: number, patch: any) => {
    const base = draft || { ...sel, komponen: sel.komponen.map((k: any) => ({ ...k })) };
    const komponen = base.komponen.map((k: any, j: number) => {
      if (j !== i) return k;
      const n = { ...k, ...patch };
      if (patch.productId) { const p = cat.products.find((x) => x.id === patch.productId); const us = cat.unitsOf(patch.productId); n.nama = p.nama; n.unitNama = us[0]?.nama; }
      const u = cat.unitsOf(n.productId).find((x) => x.nama === n.unitNama) || cat.unitsOf(n.productId)[0];
      n.qtyPcs = (Number(n.qty) || 0) * (u?.isiPcs || 1);
      return n;
    });
    setDraft({ ...base, komponen });
  };
  const edit = (patch: any) => setDraft({ ...(draft || { ...sel, komponen: sel.komponen.map((k: any) => ({ ...k })) }), ...patch });

  const saveRecipe = async () => {
    const A = actorOf(user);
    if (!draft.komponen.length || draft.komponen.some((k: any) => !k.productId || !k.qty)) { toast('Lengkapi obat bahannya', 'err'); return; }
    if (!draft.productId) {
      const pid = uid();
      await put('products', { id: pid, sku: 'RAC-' + String(recipes.length + 1).padStart(3, '0'), nama: draft.nama, tipe: 'racikan', golongan: 'Racikan', minStok: 0, aktif: true });
      await put('productUnits', { id: pid + '-bungkus', productId: pid, nama: draft.satuanHasil || 'bungkus', isiPcs: 1, hargaJual: 0, barcode: null });
      draft.productId = pid;
    }
    const old = recipes.find((x) => x.id === draft.id);
    const saved = await put('recipes', draft);
    const desc = (x: any) => x ? `${x.komponen.map((k: any) => `${k.nama} ${k.qty} ${k.unitNama}`).join(' + ')} → ${x.hasilPerResep} ${x.satuanHasil}, biaya racik ${x.biayaRacik}` : null;
    const rc = await logChange(A, 'resep', saved.id, saved.nama, 'resep', desc(old), desc(saved));
    const p = await db.products.get(saved.productId);
    if (p && p.nama !== saved.nama) await put('products', { ...p, nama: saved.nama });
    await logActivity(A, old ? 'Ubah resep racikan' : 'Buat resep racikan', saved.nama, { perubahan: rc ? [rc] : [] });
    setDraft(null); setSelId(saved.id); toast('Resep tersimpan');
  };
  const applyPrice = async () => {
    const a = await approve('price.change', `Ubah harga ${r.nama}`); if (!a) return;
    const A = actorOf(user);
    const c = await logChange(A, 'harga', unit.id, `${r.nama} / ${unit.nama}`, 'hargaJual', unit.hargaJual, est.hargaDefault);
    await put('productUnits', { ...unit, hargaJual: est.hargaDefault });
    const ok = a.id !== user.id ? { disetujuiId: a.id, disetujuiNama: a.nama } : {};
    await logActivity(A, 'Ubah harga jual', `${r.nama} · ikut harga bahan${ok.disetujuiNama ? ` · disetujui ${ok.disetujuiNama}` : ''}`, { perubahan: c ? [c] : [], ...ok });
    toast('Harga racikan diperbarui');
  };
  const produce = async () => {
    try { const pr = await produceRecipe(sel.id, kali, actorOf(user)); toast(`${pr.qtyHasil} ${sel.satuanHasil} racikan siap, kedaluwarsa ${pr.edHasil}`); }
    catch (e: any) { toast(e.message, 'err'); }
  };

  return (
    <div className="page">
      <div className="page-h"><h1>Racikan</h1>
        <div className="row wrap">
          <select value={sel?.id || ''} onChange={(e) => setSelId(e.target.value)} aria-label="Pilih racikan">{recipes.map((x) => <option key={x.id} value={x.id}>{x.nama}</option>)}</select>
          {editable && <button onClick={() => setDraft({ id: uid(), productId: null, nama: 'Racikan baru', hasilPerResep: 10, satuanHasil: 'bungkus', biayaRacik: 2000, komponen: [{ productId: obat[0]?.id, nama: obat[0]?.nama, unitNama: cat.unitsOf(obat[0]?.id)[0]?.nama, qty: 1, qtyPcs: 1 }] })}>Resep baru</button>}
        </div>
      </div>
      <Hint>Buat resep racikan sekali (misalnya Racikan A dari beberapa obat), lalu tekan "Buat stok" setiap kali meracik. Stok obat bahan otomatis berkurang dan stok racikan bertambah.</Hint>
      {r && <div className={'cols' + (draft ? '' : ' make-first')}>
        <section className="card">
          <div className="row wrap"><label className="grow">Nama racikan<input value={r.nama} disabled={!editable} onChange={(e) => edit({ nama: e.target.value })} /></label>
            <label>Satu resep jadi berapa?<input type="number" min={1} value={r.hasilPerResep} disabled={!editable} onChange={(e) => edit({ hasilPerResep: Math.max(1, Number(e.target.value) || 1) })} /></label>
            <label>Satuannya<input value={r.satuanHasil} disabled={!editable} onChange={(e) => edit({ satuanHasil: e.target.value })} /></label>
            <label>Ongkos racik per {r.satuanHasil}<MoneyInput value={r.biayaRacik} disabled={!editable} onChange={(n) => edit({ biayaRacik: n })} /></label></div>
          <h4>Obat bahan untuk satu resep</h4>
          <table><thead><tr><th>Obat</th><th>Jumlah</th><th>Satuan</th><th>Sama dengan (pcs)</th><th>Sisa stok</th>{editable && <th></th>}</tr></thead>
            <tbody>{r.komponen.map((k: any, i: number) => (
              <tr key={i}>
                <td>{editable ? <select value={k.productId} onChange={(e) => setK(i, { productId: e.target.value })}>{obat.map((p) => <option key={p.id} value={p.id}>{p.nama}</option>)}</select> : k.nama}</td>
                <td><input type="number" min={1} value={k.qty} disabled={!editable} onChange={(e) => setK(i, { qty: Number(e.target.value) })} /></td>
                <td>{editable ? <select value={k.unitNama} onChange={(e) => setK(i, { unitNama: e.target.value })}>{cat.unitsOf(k.productId).map((u) => <option key={u.id}>{u.nama}</option>)}</select> : k.unitNama}</td>
                <td>{num(k.qtyPcs)}</td>
                <td className="small">{stockText(cat.stock(k.productId), cat.unitsOf(k.productId))}</td>
                {editable && <td><button className="ghost" onClick={() => edit({ komponen: r.komponen.filter((_: any, j: number) => j !== i) })}>Hapus</button></td>}
              </tr>
            ))}</tbody></table>
          {editable && <div className="row"><button onClick={() => edit({ komponen: [...r.komponen, { productId: obat[0].id, nama: obat[0].nama, unitNama: cat.unitsOf(obat[0].id)[0].nama, qty: 1, qtyPcs: cat.unitsOf(obat[0].id)[0].isiPcs }] })}>Tambah obat bahan</button>
            {draft && <><button className="ghost" onClick={() => setDraft(null)}>Batal</button><button className="primary" onClick={saveRecipe}>Simpan resep</button></>}</div>}
        </section>
        <section className="card">
          <h4>Modal &amp; harga jual</h4>
          {est && <dl className="sum">
            <dt>Modal obat bahan ({kali}× resep)</dt><dd>{rp(est.modal)}</dd>
            <dt>Jadinya</dt><dd>{est.hasil} {r.satuanHasil}</dd>
            <dt>Modal per {r.satuanHasil}</dt><dd>{rp(est.modalPerHasil)}</dd>
            <dt>Harga saran (modal + 25% + ongkos racik)</dt><dd>{rp(est.hargaDefault)}</dd>
            <dt className="tot">Harga jual sekarang</dt><dd className="tot">{unit ? rp(unit.hargaJual) : '-'}</dd>
          </dl>}
          {unit && est && unit.hargaJual !== est.hargaDefault && !draft && <button onClick={applyPrice}>Pakai harga saran {rp(est.hargaDefault)}</button>}
          <p className="muted small info-src">Harga juga bisa diubah sendiri di menu Daftar barang. Setiap perubahan harga tercatat.</p>
          {!draft && sel?.productId && <>
            <h4>Buat stok racikan</h4>
            <p className="muted small">Stok racikan sekarang {num(cat.stock(sel.productId))} {sel.satuanHasil}. Tanggal kedaluwarsa racikan ikut obat bahan yang paling cepat kedaluwarsa.</p>
            <div className="row"><label>Berapa kali resep?<input type="number" min={1} value={kali} onChange={(e) => setKali(Math.max(1, Number(e.target.value) || 1))} /></label>
              <button className="primary" disabled={!can('recipe.produce') || (est && !est.cukup)} onClick={produce}>Buat {est?.hasil} {sel.satuanHasil}</button></div>
            {est && !est.cukup && <p className="warn">Stok obat bahan tidak cukup. Catat barang masuk dulu, atau kurangi jumlahnya.</p>}
            {!can('recipe.produce') && <p className="muted small">Akun ini belum boleh membuat stok racikan.</p>}
          </>}
        </section>
      </div>}
      <h3>Racikan yang sudah dibuat</h3>
      <div className="scroll"><table className="stack">
        <thead><tr><th className="nl">Jam</th><th className="ti">Racikan</th><th>Jumlah</th><th className="mv">Modal</th><th>Kedaluwarsa</th><th>Oleh</th><th></th></tr></thead>
        <tbody>{productions.map((p) => <tr key={p.id} className={p.status === 'void' ? 'void' : ''}><td>{jam(p.createdAt)}</td><td>{p.nama}</td><td>{p.qtyHasil}</td><td>{rp(p.modalTotal)}</td><td>{p.edHasil ? tgl(p.edHasil) : '-'}</td><td>{p.userNama}</td>
          <td>{p.status === 'void' ? <Badge tone="red">Dibatalkan</Badge> : can('recipe.produce') && <button onClick={() => setVoidP(p)}>Batalkan</button>}</td></tr>)}</tbody>
      </table></div>
      {voidP && <Confirm title="Batalkan racikan ini?" text={`Stok ${voidP.qtyHasil} ${voidP.nama} dihapus dan obat bahannya dikembalikan ke stok.`} danger yesLabel="Ya, batalkan" onNo={() => setVoidP(null)}
        onYes={async () => { try { await voidProduction(voidP.id, actorOf(user)); toast('Racikan dibatalkan'); } catch (e: any) { toast(e.message, 'err'); } setVoidP(null); }} />}
    </div>
  );
}
