import React, { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, actorOf, Empty, Badge, Confirm, Icon, Tabs } from '../ui';
import { tgl, num, rp, ymd } from '../lib/fmt';
import { saveOpname } from '../lib/core';
import { matchScan } from '../lib/report';
import { useCatalog, stockText, CameraScan } from './Pos';

type Count = { fisik: string; snap: number; catatan: string };
type Filter = 'semua' | 'belum' | 'beda' | 'sesuai';

export function Opname() {
  const { user, toast } = useApp();
  const cat = useCatalog();
  const allBatches = useLiveQuery(() => db.stockBatches.toArray(), []) || [];
  const hist = useLiveQuery(() => db.stockOpnames.orderBy('tanggal').reverse().toArray(), []) || [];
  const [tab, setTab] = useState<'hitung' | 'riwayat'>('hitung');
  const [q, setQ] = useState('');
  const [counts, setCounts] = useState<Record<string, Count>>({});
  const [catatan, setCatatan] = useState('');
  const [ask, setAsk] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('semua');
  const [scanMsg, setScanMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [cam, setCam] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);

  const { sistem, hpp } = useMemo(() => {
    const m: Record<string, number> = {}, c: Record<string, number> = {};
    const today = ymd(Date.now());
    for (const b of allBatches) { m[b.productId] = (m[b.productId] || 0) + b.qtyPcs; if (b.qtyPcs > 0 && (b.ed >= today || !c[b.productId])) c[b.productId] = b.hargaBeliPerPcs || 0; }
    return { sistem: m, hpp: c };
  }, [allBatches]);
  const gols = useMemo(() => [...new Set(cat.products.map((p) => p.golongan || 'Lainnya'))].sort(), [cat.products]);
  // Giliran harian: satu golongan per hari, berputar. Ini saran urutan, bukan aturan.
  const giliran = gols.length ? gols[Math.floor(Date.now() / 86400000) % gols.length] : '';
  const [gol, setGol] = useState('');
  const lastCount = useMemo(() => {
    const m: Record<string, string> = {};
    for (const h of [...hist].reverse()) for (const i of h.items || []) m[i.productId] = h.tanggal;
    return m;
  }, [hist]);

  const setCount = (pid: string, fisik: string, extra?: Partial<Count>) => setCounts((c) => {
    const prev = c[pid];
    if (fisik === '' && !prev?.catatan && !extra?.catatan) { const { [pid]: _x, ...rest } = c; return rest; }
    // Stok catatan dicatat saat barang mulai dihitung, supaya jualan di tengah hitungan tidak terbaca sebagai selisih.
    return { ...c, [pid]: { fisik, snap: prev ? prev.snap : sistem[pid] || 0, catatan: prev?.catatan || '', ...extra } };
  });
  const bump = (pid: string, d: number) => { const cur = counts[pid]?.fisik; const n = Math.max(0, (cur === undefined || cur === '' ? 0 : Number(cur)) + d); setCount(pid, String(n)); };
  const selOf = (pid: string) => { const c = counts[pid]; return !c || c.fisik === '' ? null : Number(c.fisik) - c.snap; };

  const base = cat.products.filter((p) => (!gol || (p.golongan || 'Lainnya') === gol));
  const nBelum = base.filter((p) => selOf(p.id) === null).length;
  const nBeda = base.filter((p) => { const s = selOf(p.id); return s !== null && s !== 0; }).length;
  const nSesuai = base.filter((p) => selOf(p.id) === 0).length;
  const list = base.filter((p) => {
    const s = selOf(p.id);
    if (filter === 'belum' && s !== null) return false;
    if (filter === 'beda' && (s === null || s === 0)) return false;
    if (filter === 'sesuai' && s !== 0) return false;
    return !q || p.nama.toLowerCase().includes(q.toLowerCase()) || (p.sku || '').toLowerCase().includes(q.toLowerCase());
  }).sort((a, b) => (lastCount[a.id] || '') < (lastCount[b.id] || '') ? -1 : (lastCount[a.id] || '') > (lastCount[b.id] || '') ? 1 : a.nama.localeCompare(b.nama));

  const filled = Object.entries(counts).filter(([, v]) => v.fisik !== '');
  const totSelPcs = filled.reduce((a, [, v]) => a + Number(v.fisik) - v.snap, 0);
  const totSelNilai = filled.reduce((a, [pid, v]) => a + (Number(v.fisik) - v.snap) * (hpp[pid] || 0), 0);
  const nDihitung = filled.filter(([pid]) => cat.products.some((p) => p.id === pid)).length;

  /** Satu kotak untuk scan dan cari: barcode yang cocok menambah hitungan, selain itu menyaring daftar. */
  const onScan = (code: string) => {
    const m = matchScan(code, cat.products, cat.units);
    if (!m) { if (list.length) return; setScanMsg({ ok: false, t: `"${code.trim()}" tidak ditemukan` }); return; }
    const p = cat.products.find((x) => x.id === m.productId)!;
    const cur = counts[m.productId]?.fisik; const n = (cur === undefined || cur === '' ? 0 : Number(cur)) + m.pcs;
    setCount(m.productId, String(n));
    setScanMsg({ ok: true, t: `${p.nama}: ${num(n)} pcs` });
    setQ(''); scanRef.current?.focus();
  };

  const save = async () => {
    setAsk(false);
    try {
      await saveOpname(filled.map(([pid, v]) => ({ productId: pid, nama: cat.products.find((p) => p.id === pid)?.nama, fisikPcs: Number(v.fisik) || 0, sistemSaatHitung: v.snap, catatan: v.catatan })), catatan, actorOf(user));
      toast('Hitungan tersimpan'); setCounts({}); setCatatan(''); setScanMsg(null);
    } catch (e: any) { toast(e.message, 'err'); }
  };

  return (
    <div className="page">
      <div className="page-h"><div><h1>Hitung stok</h1></div></div>
      <Tabs items={[['hitung', 'Hitung sekarang'], ['riwayat', `Riwayat (${hist.length})`]]} value={tab} onChange={setTab} />

      {tab === 'hitung' && <>
        <div className={'kpis kpis-3 op-k' + (filled.length ? '' : ' none')}>
          <div className="kpi"><span>Sudah dihitung</span><b>{num(nDihitung)} <em>/ {num(cat.products.length)}</em></b><div className="meter"><i style={{ width: `${cat.products.length ? (nDihitung / cat.products.length) * 100 : 0}%` }} /></div></div>
          <div className="kpi"><span>Selisih jumlah</span><b className={totSelPcs < 0 ? 'neg' : totSelPcs > 0 ? 'warn-c' : ''}>{totSelPcs > 0 ? '+' : ''}{num(totSelPcs)} <em>pcs</em></b><small>{filled.filter(([, v]) => Number(v.fisik) !== v.snap).length} barang beda</small></div>
          <div className="kpi"><span>Nilai selisih</span><b className={totSelNilai < 0 ? 'neg' : totSelNilai > 0 ? 'warn-c' : ''}>{totSelNilai > 0 ? '+' : ''}{rp(totSelNilai)}</b></div>
        </div>

        <form className="scan-box" onSubmit={(e) => { e.preventDefault(); onScan(q); }}>
          <Icon name="scan" />
          <input ref={scanRef} value={q} onChange={(e) => { setQ(e.target.value); setScanMsg(null); }} placeholder="Scan atau cari barang" aria-label="Scan atau cari barang" />
          <button type="button" className="ghost icon" onClick={() => setCam(true)} aria-label="Scan pakai kamera"><Icon name="kamera" /></button>
        </form>
        {scanMsg && <p className={'scan-msg ' + (scanMsg.ok ? 'ok' : 'bad')} role="status">{scanMsg.t}</p>}
        <select className="op-gol" value={gol} onChange={(e) => setGol(e.target.value)} aria-label="Golongan"><option value="">Semua golongan</option>{[...gols].sort((a, b) => Number(b === giliran) - Number(a === giliran)).map((g) => <option key={g} value={g}>{g === giliran ? `${g} (giliran hari ini)` : g}</option>)}</select>
        <div className="chips">
          {([['semua', 'Semua', base.length], ['belum', 'Belum dihitung', nBelum], ['beda', 'Ada selisih', nBeda], ['sesuai', 'Sesuai', nSesuai]] as const).map(([k, l, n]) => <button key={k} className={filter === k ? 'act' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}<span className="cnt">{n}</span></button>)}
        </div>

        {!list.length ? <Empty title={filter === 'beda' ? 'Tidak ada selisih' : filter === 'belum' ? 'Semua sudah dihitung' : 'Barang tidak ditemukan'} /> :
          <div className="scroll"><table className="op-tbl">
            <thead><tr><th>Barang</th><th className="mv">Di catatan</th><th>Jumlah di rak (pcs)</th><th>Selisih</th><th>Nilai</th><th>Catatan</th></tr></thead>
            <tbody>{list.map((p) => {
              const c = counts[p.id]; const s = c ? c.snap : sistem[p.id] || 0; const sel = selOf(p.id);
              return <tr key={p.id} className={sel === null ? 'idle' : sel === 0 ? 'ok-row' : 'diff-row'}>
                <td><b>{p.nama}</b><div className="muted small">{lastCount[p.id] ? `Terakhir dihitung ${tgl(lastCount[p.id])}` : 'Belum pernah dihitung'}</div></td>
                <td>{num(s)} pcs<div className="muted small">{stockText(s, cat.unitsOf(p.id))}</div></td>
                <td><div className="stepper">
                  <button type="button" onClick={() => bump(p.id, -1)} aria-label={`Kurangi hitungan ${p.nama}`}>−</button>
                  <input type="number" min={0} inputMode="numeric" value={c?.fisik ?? ''} placeholder="–" onChange={(e) => setCount(p.id, e.target.value)} aria-label={`Hasil hitung ${p.nama}`} />
                  <button type="button" onClick={() => bump(p.id, 1)} aria-label={`Tambah hitungan ${p.nama}`}>+</button>
                  <button type="button" className="eq" onClick={() => setCount(p.id, String(s))} aria-label={`${p.nama} sama dengan catatan`}>Cocok</button>
                </div></td>
                <td>{sel === null ? <span className="muted">–</span> : sel === 0 ? <Badge tone="green">Sesuai</Badge> : <Badge tone={sel < 0 ? 'red' : 'amber'}>{sel > 0 ? '+' : ''}{num(sel)} pcs</Badge>}</td>
                <td className={sel && sel < 0 ? 'neg' : ''}>{sel === null || sel === 0 ? <span className="muted">–</span> : `${sel > 0 ? '+' : ''}${rp(sel * (hpp[p.id] || 0))}`}</td>
                <td><input className="note-in" value={c?.catatan ?? ''} placeholder="mis. kemasan rusak" onChange={(e) => setCount(p.id, c?.fisik ?? '', { catatan: e.target.value })} aria-label={`Catatan ${p.nama}`} /></td>
              </tr>;
            })}</tbody>
          </table></div>}

        {filled.length > 0 && <div className="sticky-act row wrap">
          <input className="grow" value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Catatan (boleh kosong)" aria-label="Catatan hitungan" />
          <button className="primary" disabled={!filled.length} onClick={() => setAsk(true)}>Simpan {filled.length} barang</button>
        </div>}
      </>}

      {tab === 'riwayat' && (!hist.length ? <Empty title="Belum pernah hitung stok" /> : <div className="list">{hist.map((h) => {
        const nilai = (h.items || []).reduce((a: number, i: any) => a + (i.nilai || 0), 0);
        const beda = (h.items || []).filter((i: any) => i.selisih).length;
        return <div key={h.id} className="list-i">
          <button className="ghost row grow hist-btn" onClick={() => setOpen(open === h.id ? null : h.id)} aria-expanded={open === h.id}>
            <span className="grow"><b>{tgl(h.tanggal)}</b>, {h.userNama}, {h.items.length} barang</span>
            {beda ? <Badge tone="amber">{beda} beda</Badge> : <Badge tone="green">semua sesuai</Badge>}
            {nilai !== 0 && <b className={nilai < 0 ? 'neg' : ''}>{nilai > 0 ? '+' : ''}{rp(nilai)}</b>}
          </button>
          {open === h.id && <table className="keep"><thead><tr><th>Barang</th><th>Catatan</th><th>Di rak</th><th>Selisih</th><th>Nilai</th></tr></thead><tbody>{h.items.map((i: any) => <tr key={i.productId}><td>{i.nama}{i.catatan && <div className="muted small">{i.catatan}</div>}</td><td>{num(i.sistemPcs)}</td><td>{num(i.fisikPcs)}</td><td>{i.selisih > 0 ? '+' : ''}{num(i.selisih)}</td><td>{i.nilai ? rp(i.nilai) : '–'}</td></tr>)}</tbody></table>}
          {open === h.id && h.catatan && <p className="muted small">{h.catatan}</p>}
        </div>;
      })}</div>)}

      {cam && <CameraScan onCode={(c) => { setCam(false); onScan(c); }} onClose={() => setCam(false)} />}
      {ask && <Confirm title="Simpan hitungan?" text={`Stok ${filled.length} barang diganti sesuai hitungan. Selisih ${totSelPcs > 0 ? '+' : ''}${num(totSelPcs)} pcs (${rp(totSelNilai)}).`} yesLabel="Simpan" onYes={save} onNo={() => setAsk(false)} />}
    </div>
  );
}
