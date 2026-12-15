import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, actorOf, Empty, Badge, Confirm, Icon, Modal, Tabs, Waktu, useAsync } from '../ui';
import { ScanBox } from '../scanner';
import { tgl, num, rp, ymd, jam } from '../lib/fmt';
import { todayYmd } from '../lib/core';
import { canApprove } from '../lib/perms';
import { toCSV, download } from '../lib/report';
import { findUnit } from '../lib/scan';
import { rentang, dalam } from '../lib/rentang';
import { approversOf } from '../lib/izin';
import { ALASAN_SELISIH, barisOpname, startOpname, countOpname, markKosong, setAlasan, submitOpname, recountOpname, cancelOpname, approveOpname, opnameSelesai, type Baris } from '../lib/opname';
import { kelompokBarang } from '../lib/kategori';
import { useCatalog, stockText } from './Pos';
import { JumlahSatuan, jadiPcs } from './Terima';

const GOL: Record<string, string> = { Bebas: 'Obat bebas', 'Bebas terbatas': 'Obat bebas terbatas', Keras: 'Obat keras' };
const tanda = (n: number, f: (x: number) => string) => (n > 0 ? '+' : n < 0 ? '−' : '') + f(Math.abs(n));

export function Opname() {
  const { user, roles, can } = useApp();
  const ops = useLiveQuery(() => db.stockOpnames.orderBy('tanggal').reverse().toArray(), []);
  const [tab, setTab] = useState<'hitung' | 'riwayat'>('hitung');
  const setuju = canApprove(user, 'stock.adjust', roles, todayYmd());
  const aktif = (ops || []).find((o) => o.status === 'berjalan' || o.status === 'menunggu');
  const lama = (ops || []).filter((o) => opnameSelesai(o) || o.status === 'batal');
  if (!ops) return null;
  return (
    <div className="page">
      <div className="page-h"><h1>Stock opname</h1></div>
      <Tabs items={[['hitung', 'Hitung'], ['riwayat', 'Riwayat']]} value={tab} onChange={setTab} />
      {tab === 'riwayat' ? <Riwayat ops={lama} uang={setuju || can('report.view')} />
        : !aktif ? (can('stock.opname') ? <Mulai lama={lama} /> : <Empty title="Tidak ada hitungan yang perlu disetujui" />)
          : aktif.status === 'berjalan' ? (can('stock.opname') ? <Hitung op={aktif} buka={setuju} /> : <Empty title={`${aktif.userNama} sedang menghitung`} />) : <Periksa op={aktif} setuju={setuju} />}
    </div>
  );
}

function Mulai({ lama }: { lama: any[] }) {
  const { user, toast } = useApp();
  const cat = useCatalog();
  const kats = useLiveQuery(() => db.categories.toArray(), []) || [];
  const namaKat = (id: string) => { const c = kats.find((x) => x.id === id); return c && !c.dihapus ? c.nama : undefined; };
  const kel = (p: any) => kelompokBarang(p, namaKat);
  const gols = [...new Set(cat.products.map(kel))].sort();
  const terakhir = (g: string) => lama.find((o) => o.status !== 'batal' && (g ? o.cakupan === (GOL[g] || g) : o.cakupan === 'Semua barang'))?.tanggal;
  const [g, setG] = useState<string | null>(null);
  const isi = (x: string) => cat.products.filter((p) => !x || kel(p) === x);
  const go = async () => { try { await startOpname(isi(g!).map((p) => p.id), g ? GOL[g] || g : 'Semua barang', actorOf(user)); } catch (e: any) { toast(e.message, 'err'); } };
  return (
    <section className="card mulai">
      <h3>Mau hitung yang mana?</h3>
      <div className="cakup">{['', ...gols].map((x) => <button key={x} className={g === x ? 'act' : ''} aria-pressed={g === x} onClick={() => setG(x)}><b>{x ? GOL[x] || x : 'Semua barang'}</b><small>{isi(x).length} barang{terakhir(x) ? `, terakhir ${tgl(terakhir(x))}` : ''}</small></button>)}</div>
      <button className="primary big-b" disabled={g === null || !isi(g).length} onClick={go}>Mulai hitung</button>
      <p className="muted small">Kasir tetap bisa jualan. Stok baru berubah setelah hasilnya disetujui.</p>
    </section>
  );
}

const status = (r: Baris): [string, any] => (r.lengkap ? (r.beda ? ['Beda', r.alasan ? 'amber' : 'red'] : ['Cocok', 'green']) : r.mulai ? ['Belum selesai', 'amber'] : ['Belum dihitung', 'gray']);

function Hitung({ op, buka }: { op: any; buka: boolean }) {
  const { user, toast } = useApp();
  const cat = useCatalog();
  const products = useLiveQuery(() => db.products.toArray(), []) || [];
  const batches = useLiveQuery(() => db.stockBatches.toArray(), []) || [];
  const [q, setQ] = useState('');
  const [f, setF] = useState(op.ulang?.length ? 'belum' : 'semua');
  const [pid, setPid] = useState<string | null>(null);
  const [kirim, setKirim] = useState(false);
  const [batal, setBatal] = useState(false);
  const rows = barisOpname(op, products, batches).sort((a, b) => a.nama.localeCompare(b.nama));
  const uji: Record<string, (r: Baris) => boolean> = { semua: () => true, belum: (r) => !r.lengkap, beda: (r) => r.lengkap && r.beda };
  const s = q.trim().toLowerCase();
  const list = rows.filter((r) => uji[f](r) && (!s || r.nama.toLowerCase().includes(s)));
  const selesai = rows.filter((r) => r.lengkap).length;
  const onCode = (c: string) => {
    const u = findUnit(c, cat.units);
    if (u) { if (op.productIds.includes(u.productId)) { setPid(u.productId); setQ(''); } else toast('Barang ini tidak termasuk hitungan sekarang', 'err'); }
    else if (list.length === 1) { setPid(list[0].productId); setQ(''); }
    else if (!list.length) toast(`"${c}" tidak ditemukan`, 'err');
  };
  const ok = async () => { setKirim(false); try { await submitOpname(op.id, actorOf(user)); toast('Hasil hitungan dikirim'); } catch (e: any) { toast(e.message, 'err'); } };
  const cur = rows.find((r) => r.productId === pid);
  return (
    <>
      <div className="op-p"><div><b>{op.cakupan}</b><span>{selesai} dari {rows.length} barang sudah dihitung</span></div><div className="meter"><i style={{ width: `${rows.length ? (selesai / rows.length) * 100 : 0}%` }} /></div></div>
      {op.ulang?.length > 0 && <p className="warn">{op.ulangOleh} minta {op.ulang.length} barang dihitung ulang</p>}
      <ScanBox big grab label="Scan atau cari barang yang dihitung" placeholder="Scan barang di rak" value={q} onChange={setQ} onCode={onCode} />
      <div className="chips">{[['semua', 'Semua'], ['belum', 'Belum dihitung'], ['beda', 'Beda']].map(([k, l]) => <button key={k} className={f === k ? 'act' : ''} aria-pressed={f === k} onClick={() => setF(k)}>{l}<span className="cnt">{rows.filter(uji[k]).length}</span></button>)}</div>
      {!list.length ? <Empty title={f === 'belum' ? 'Semua sudah dihitung' : 'Tidak ada'} /> : <div className="op-l">{list.map((r) => { const [t, tone] = status(r); return <button key={r.productId} onClick={() => setPid(r.productId)}><span><b>{r.nama}</b>{r.beda && r.alasan && <small>{r.alasan}</small>}</span><Badge tone={tone}>{t}{buka && r.lengkap && r.beda ? ` ${tanda(r.selisih, num)}` : ''}</Badge></button>; })}</div>}
      <div className="sticky-act row"><button className="ghost" onClick={() => setBatal(true)}>Batalkan</button><button className="primary grow" disabled={!selesai} onClick={() => setKirim(true)}>Kirim hasil ({selesai} barang)</button></div>
      {cur && <HitungBarang op={op} r={cur} us={cat.unitsOf(cur.productId)} buka={buka} onClose={() => setPid(null)} />}
      {kirim && <Confirm title="Kirim hasil hitungan?" text={`${selesai} barang dihitung, ${rows.filter(uji.beda).length} beda dengan catatan.${selesai < rows.length ? ` ${rows.length - selesai} barang belum dihitung, stoknya tidak diubah.` : ''}`} yesLabel="Kirim" onYes={ok} onNo={() => setKirim(false)} />}
      {batal && <Confirm danger title="Batalkan hitungan ini?" text="Semua hitungan di sesi ini dibuang. Stok tidak berubah." yesLabel="Ya, batalkan" onNo={() => setBatal(false)} onYes={async () => { setBatal(false); try { await cancelOpname(op.id, actorOf(user)); } catch (e: any) { toast(e.message, 'err'); } }} />}
    </>
  );
}

/** Satu barang dihitung per tanggal kedaluwarsa. Penghitung tidak diberi tahu angka di catatan, supaya benar-benar menghitung. */
function HitungBarang({ op, r, us, buka, onClose }: { op: any; r: Baris; us: any[]; buka: boolean; onClose: () => void }) {
  const { user, toast } = useApp();
  const pecah = (pcs: number) => { const o: Record<string, number> = {}; let x = pcs; for (const u of [...us].sort((a, b) => b.isiPcs - a.isiPcs)) { const n = Math.floor(x / u.isiPcs); if (n || u.isiPcs === 1) { o[u.nama] = n; x -= n * u.isiPcs; } } return o; };
  const [n, setN] = useState<Record<string, Record<string, number>>>(() => Object.fromEntries(r.eds.filter((e) => e.hitung !== null).map((e) => [e.ed, pecah(e.hitung!)])));
  const [lain, setLain] = useState<{ ed: string; n: Record<string, number> }[]>([]);
  const [cek, setCek] = useState(r.lengkap);
  const today = ymd(Date.now());
  const ubah = (ed: string, v: Record<string, number>) => { setN({ ...n, [ed]: v }); setCek(false); };
  const isi = (v?: Record<string, number>) => !!v && Object.keys(v).length > 0;
  const siap = r.eds.every((e) => isi(n[e.ed])) && (r.eds.length > 0 || lain.length > 0) && lain.every((l) => l.ed && isi(l.n));
  const simpan = async () => {
    try {
      const A = actorOf(user);
      for (const e of r.eds) await countOpname(op.id, r.productId, e.ed, jadiPcs(us, n[e.ed]), A);
      for (const l of lain) { if (r.eds.some((e) => e.ed === l.ed)) throw new Error('Tanggal itu sudah ada di atas'); await countOpname(op.id, r.productId, l.ed, jadiPcs(us, l.n), A); }
      const o = await db.stockOpnames.get(op.id);
      const x = barisOpname({ ...o, productIds: [r.productId] }, await db.products.toArray(), await db.stockBatches.toArray())[0];
      if (!x.beda) { if (x.alasan) await setAlasan(op.id, r.productId, ''); toast(`${r.nama} cocok`); onClose(); return; }
      setN((v) => ({ ...v, ...Object.fromEntries(lain.map((l) => [l.ed, l.n])) })); setLain([]); setCek(true);
    } catch (e: any) { toast(e.message, 'err'); }
  };
  return (
    <Modal title={r.nama} onClose={onClose}>
      {!r.eds.length && !lain.length && <p>Di catatan tidak ada stoknya. Kalau ada di rak, tambahkan tanggal kedaluwarsanya.</p>}
      {r.eds.map((e) => <div key={e.ed} className={'hit' + (cek && e.selisih ? ' beda' : '')}>
        <div className="hit-h"><span>Kedaluwarsa <b>{tgl(e.ed)}</b></span>{e.ed < today && <Badge tone="red">Sudah lewat</Badge>}</div>
        <JumlahSatuan units={us} value={n[e.ed] || {}} label={`${r.nama} ${tgl(e.ed)}`} onChange={(v) => ubah(e.ed, v)} />
        {cek && !!e.selisih && <small className="err">{buka ? `Di catatan ${stockText(e.catatan, us)}, selisih ${tanda(e.selisih, (x) => stockText(x, us))}` : 'Beda dengan catatan, hitung sekali lagi'}</small>}
      </div>)}
      {lain.map((l, i) => <div key={i} className="hit">
        <div className="hit-h"><label>Kedaluwarsa<input type="date" value={l.ed} onChange={(e) => { setLain(lain.map((x, j) => (j === i ? { ...x, ed: e.target.value } : x))); setCek(false); }} /></label><button className="ghost icon" aria-label="Hapus tanggal ini" onClick={() => setLain(lain.filter((_, j) => j !== i))}><Icon name="silang" size={18} /></button></div>
        <JumlahSatuan units={us} value={l.n} label={`${r.nama} tanggal lain`} onChange={(v) => { setLain(lain.map((x, j) => (j === i ? { ...x, n: v } : x))); setCek(false); }} />
      </div>)}
      <button onClick={() => setLain([...lain, { ed: '', n: {} }])}><Icon name="plus" size={18} />Tanggal kedaluwarsa lain</button>
      {cek && r.beda && <div className="sebab"><span className="lbl">Kalau hitungannya sudah benar, kenapa beda?</span><div className="chips">{ALASAN_SELISIH.map((x) => <button key={x} className={r.alasan === x ? 'act' : ''} aria-pressed={r.alasan === x} onClick={async () => { await setAlasan(op.id, r.productId, x); onClose(); }}>{x}</button>)}</div></div>}
      <div className="row end"><button className="ghost" onClick={onClose}>Tutup</button>
        {!r.eds.length && !lain.length ? <button className="primary" onClick={async () => { await markKosong(op.id, r.productId, true); onClose(); }}>Memang kosong</button>
          : !cek && <button className="primary" disabled={!siap} onClick={simpan}>Simpan</button>}</div>
    </Modal>
  );
}

function Selisih({ items, uang, pilih, setPilih }: { items: any[]; uang: boolean; pilih?: string[]; setPilih?: (p: string[]) => void }) {
  const cat = useCatalog();
  return <ul className="sel-l">{items.map((i) => { const us = cat.unitsOf(i.productId); return <li key={i.productId}>
    <div className="sel-h">{setPilih && <input type="checkbox" aria-label={`Hitung ulang ${i.nama}`} checked={pilih!.includes(i.productId)} onChange={(e) => setPilih(e.target.checked ? [...pilih!, i.productId] : pilih!.filter((x) => x !== i.productId))} />}<span className="grow"><b>{i.nama}</b>{(i.alasan || i.catatan) && <small>{i.alasan || i.catatan}</small>}</span><span className="kan"><b className={i.selisih < 0 ? 'neg' : ''}>{tanda(i.selisih, (x) => stockText(x, us))}</b>{uang && !!i.nilai && <small>{tanda(i.nilai, rp)}</small>}</span></div>
    {(i.eds || []).filter((e: any) => e.selisih).map((e: any) => <small key={e.ed} className="sel-e">Kedaluwarsa {tgl(e.ed)}: catatan {stockText(e.catatan ?? e.sistemPcs, us)}, dihitung {stockText(e.hitung ?? e.fisikPcs, us)}</small>)}
  </li>; })}</ul>;
}

function Periksa({ op, setuju }: { op: any; setuju: boolean }) {
  const { user, toast } = useApp();
  const products = useLiveQuery(() => db.products.toArray(), []) || [];
  const batches = useLiveQuery(() => db.stockBatches.toArray(), []) || [];
  const rows = barisOpname(op, products, batches).filter((r) => r.lengkap);
  const beda = rows.filter((r) => r.beda);
  const nilai = beda.reduce((a, r) => a + r.nilai, 0);
  const [pilih, setPilih] = useState<string[]>([]);
  const [ask, setAsk] = useState<'' | 'setuju' | 'batal'>('');
  const siapa = useAsync(() => approversOf('stock.adjust', op.dikirimOlehId), [op.id]) || [];
  const sendiri = op.dikirimOlehId === user.id && !user.isOwner;
  const jalan = async (f: () => Promise<any>, m: string) => { setAsk(''); try { await f(); toast(m); } catch (e: any) { toast(e.message, 'err'); } };
  if (!setuju || sendiri) return <div className="card tunggu" role="status"><i /><div><b>Menunggu disetujui</b><span className="muted small">{rows.length} barang, {op.dikirimAt ? jam(op.dikirimAt) : ''}. Yang bisa menyetujui: {siapa.map((u: any) => u.nama.split(' ')[0]).join(', ') || 'pemilik'}.</span></div></div>;
  return (
    <>
      <div className="op-p"><div><b>{op.cakupan}</b><span>Dihitung {op.dikirimOleh}, {op.dikirimAt ? jam(op.dikirimAt) : ''}</span></div></div>
      <div className="kpis kpis-3"><div className="kpi"><span>Dihitung</span><b>{rows.length}</b><small>dari {op.productIds.length} barang</small></div><div className="kpi"><span>Beda</span><b>{beda.length}</b><small>{rows.length - beda.length} cocok</small></div><div className="kpi"><span>Nilai selisih</span><b className={nilai < 0 ? 'neg' : ''}>{tanda(nilai, rp)}</b></div></div>
      {beda.length ? <><p className="small muted">Centang yang perlu dihitung ulang.</p><Selisih items={beda} uang pilih={pilih} setPilih={setPilih} /></> : <p className="ok-line"><Icon name="cek" size={20} />Semua cocok dengan catatan</p>}
      <div className="sticky-act row wrap"><button className="ghost" onClick={() => setAsk('batal')}>Batalkan</button>
        {pilih.length > 0 ? <button className="primary grow" onClick={() => jalan(() => recountOpname(op.id, pilih, actorOf(user)), 'Dikembalikan ke penghitung')}>Hitung ulang {pilih.length} barang</button> : <button className="primary grow" onClick={() => setAsk('setuju')}>Setujui dan sesuaikan stok</button>}</div>
      {ask === 'setuju' && <Confirm title="Sesuaikan stok?" text={beda.length ? `Stok ${beda.length} barang diubah sesuai hitungan. Nilainya ${tanda(nilai, rp)}.` : 'Tidak ada stok yang berubah.'} yesLabel="Setujui" onNo={() => setAsk('')} onYes={() => jalan(() => approveOpname(op.id, actorOf(user)), 'Stok sudah disesuaikan')} />}
      {ask === 'batal' && <Confirm danger title="Batalkan hitungan ini?" text="Semua hitungan di sesi ini dibuang. Stok tidak berubah." yesLabel="Ya, batalkan" onNo={() => setAsk('')} onYes={() => jalan(() => cancelOpname(op.id, actorOf(user)), 'Hitungan dibatalkan')} />}
    </>
  );
}

function Riwayat({ ops, uang }: { ops: any[]; uang: boolean }) {
  const [w, setW] = useState(() => rentang('semua'));
  const [open, setOpen] = useState<string | null>(null);
  const list = ops.filter((o) => dalam(o.tanggal, w));
  const unduh = (h: any) => download(`stock-opname-${h.tanggal}.csv`, toCSV([['Stock opname', tgl(h.tanggal)], ['Dihitung', h.userNama], ['Disetujui', h.disetujuiOleh || '-'], [], ['Barang', 'Kedaluwarsa', 'Di catatan (pcs)', 'Dihitung (pcs)', 'Selisih (pcs)', 'Nilai', 'Penyebab'],
    ...h.items.flatMap((i: any) => (i.eds?.length ? i.eds.map((e: any, k: number) => [i.nama, e.ed, e.sistemPcs, e.fisikPcs, e.selisih, uang && k === 0 ? i.nilai : '', i.catatan]) : [[i.nama, '', i.sistemPcs, i.fisikPcs, i.selisih, uang ? i.nilai : '', i.catatan || '']]))]));
  return (
    <>
      <Waktu value={w} onChange={setW} />
      {!list.length ? <Empty title="Belum ada" /> : <div className="list">{list.map((h) => {
        const items = h.items || [], beda = items.filter((i: any) => i.selisih || (i.eds || []).some((e: any) => e.selisih)), nilai = items.reduce((a: number, i: any) => a + (i.nilai || 0), 0);
        return <div key={h.id} className="list-i">
          <button className="ghost row grow hist-btn" onClick={() => setOpen(open === h.id ? null : h.id)} aria-expanded={open === h.id}>
            <span className="grow"><b>{tgl(h.tanggal)}</b>{h.cakupan ? `, ${h.cakupan}` : ''}<small>{h.userNama}{h.disetujuiOleh ? `, disetujui ${h.disetujuiOleh}` : ''}</small></span>
            {h.status === 'batal' ? <Badge>Dibatalkan</Badge> : beda.length ? <Badge tone="amber">{beda.length} beda</Badge> : <Badge tone="green">Semua cocok</Badge>}
            {uang && nilai !== 0 && <b className={nilai < 0 ? 'neg' : ''}>{tanda(nilai, rp)}</b>}
          </button>
          {open === h.id && h.status !== 'batal' && <><Selisih items={beda} uang={uang} />{h.catatan && <p className="muted small">{h.catatan}</p>}<button onClick={() => unduh(h)}>Unduh untuk Excel</button></>}
        </div>; })}</div>}
    </>
  );
}
