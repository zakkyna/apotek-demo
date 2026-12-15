import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, useAsync, Waktu } from '../ui';
import { rp, ymd } from '../lib/fmt';
import { balances } from '../lib/core';
import { periodFrom, kpi, change, dailySeries, hourly, payMix, topProducts, plFromBalances, byGroup, monthly } from '../lib/report';
import { kelompokBarang } from '../lib/kategori';
import { rentang } from '../lib/rentang';
import { SalesChart, HourChart, HBars, StackBar, Delta, rpShort } from '../charts';

/** Perkembangan usaha: angka dan grafik yang cukup dilihat seminggu atau sebulan sekali. */
export function Perkembangan() {
  const { go, can } = useApp();
  const [w, setW] = useState(() => rentang('30'));
  const p = periodFrom(w);
  const sales = useLiveQuery(() => db.sales.toArray(), []) || [];
  const products = useLiveQuery(() => db.products.toArray(), []) || [];
  const laci = useLiveQuery(() => db.cashMoves.toArray(), []) || [];
  const jl = useLiveQuery(() => db.journalEntries.count(), []);
  const pl = plFromBalances(useAsync(() => balances(p.to, p.from), [p.from, p.to, jl]) || {});
  const plPrev = plFromBalances(useAsync(() => balances(p.prevTo, p.prevFrom), [p.prevFrom, p.prevTo, jl]) || {});

  const k = kpi(sales, p.from, p.to), kp = kpi(sales, p.prevFrom, p.prevTo);
  const hrs = hourly(sales, p.from, p.to);
  const peak = hrs.indexOf(Math.max(...hrs));
  const mix = payMix(sales, p.from, p.to);
  const kats = useLiveQuery(() => db.categories.toArray(), []) || [];
  const namaKat = (id: string) => { const c = kats.find((x) => x.id === id); return c && !c.dihapus ? c.nama : undefined; };
  const golOf = Object.fromEntries(products.map((x) => [x.id, kelompokBarang(x, namaKat)]));
  const groups = byGroup(sales, p.from, p.to, (id) => golOf[id]);
  const months = (() => { const m = monthly(sales, 6); let n = m.length; while (n > 2 && !m[n - 1].n) n--; return m.slice(0, n); })();
  const hitung = laci.filter((s) => s.jenis === 'hitung' && !s.diulang && ymd(s.createdAt) >= p.from && ymd(s.createdAt) <= p.to);
  const selisihKas = hitung.reduce((a, s) => a + (s.selisih || 0), 0);

  return <>
    <Waktu value={w} onChange={setW} tanpa={['semua']} />
    <div className="kpis">
      <div className="kpi"><span>Penjualan</span><b>{rp(k.omzet)}</b><Delta v={change(k.omzet, kp.omzet)} /><small>dibanding {p.days === 1 ? 'kemarin' : `${p.days} hari sebelumnya`}</small></div>
      <div className="kpi"><span>Untung kotor</span><b>{rp(k.laba)}</b><Delta v={change(k.laba, kp.laba)} /><small>setelah modal barang</small></div>
      <div className="kpi"><span>{pl.laba < 0 ? 'Rugi' : 'Untung bersih'}</span><b className={pl.laba < 0 ? 'neg' : ''}>{rp(pl.laba)}</b><Delta v={change(pl.laba, plPrev.laba)} /><small>setelah biaya {rpShort(pl.beban)}</small></div>
      <div className="kpi"><span>Transaksi</span><b>{k.n.toLocaleString('id-ID')}</b><Delta v={change(k.n, kp.n)} /><small>rata-rata {rp(k.rata)} per struk</small></div>
    </div>

    <section className="panel">
      <div className="panel-h"><h2>Penjualan per hari</h2></div>
      {k.n ? <SalesChart data={dailySeries(sales, p.from, p.to)} /> : <p className="muted">Belum ada penjualan.</p>}
    </section>

    <div className="grid2">
      <section className="panel"><div className="panel-h"><h2>Paling laku</h2></div><HBars items={topProducts(sales, p.from, p.to, 'omzet').map((t) => ({ label: t.nama, value: t.omzet }))} /></section>
      <section className="panel"><div className="panel-h"><h2>Paling banyak untung</h2></div><HBars tone="c2" items={topProducts(sales, p.from, p.to, 'laba').map((t) => ({ label: t.nama, value: t.laba, sub: t.omzet ? `${Math.round((t.laba / t.omzet) * 100)}% dari harga jual` : undefined }))} /></section>
    </div>

    <div className="grid2 lead">
      <section className="panel">
        <div className="panel-h"><h2>Jam ramai</h2></div>
        {k.n ? <><HourChart hours={hrs} /><p className="small muted">Paling ramai pukul {peak}.00 sampai {peak + 1}.00.</p></> : <p className="muted small">Belum ada data.</p>}
      </section>
      <section className="panel">
        <div className="panel-h"><h2>Cara bayar</h2>{can('fraud.view') && <button className="ghost" onClick={() => go('awas')}>Cocokkan dengan bank</button>}</div>
        <StackBar items={mix.map((m) => ({ label: m.nama, value: m.t, sub: `${m.n} transaksi, ${rp(m.t)}` }))} />
      </section>
    </div>

    <section className="panel">
      <div className="panel-h"><h2>Per bulan</h2></div>
      <div className="scroll"><table className="month-tbl keep"><thead><tr><th>Bulan</th><th>Penjualan</th><th>Untung kotor</th><th>Transaksi</th><th>Rata-rata per hari</th><th>Rata-rata per struk</th></tr></thead>
        <tbody>{months.map((m, i) => <tr key={m.ym} className={i === 0 ? 'hl' : ''}><td>{m.label}</td><td>{rp(m.omzet)}{months[i + 1] && <> <Delta v={change(m.perHari, months[i + 1].perHari)} /></>}</td><td>{rp(m.laba)}</td><td>{m.n.toLocaleString('id-ID')}</td><td>{rp(m.perHari)}</td><td>{rp(m.rata)}</td></tr>)}</tbody></table></div>
    </section>

    <section className="panel"><div className="panel-h"><h2>Penjualan per golongan</h2></div><HBars tone="c3" items={groups.map((g) => ({ label: g.label, value: g.value, sub: k.omzet ? `${Math.round((g.value / k.omzet) * 100)}% dari penjualan` : undefined }))} /></section>

    {can('fraud.view') && <section className="panel"><div className="panel-h"><h2>Selisih uang laci</h2><button className="ghost" onClick={() => go('laci')}>Buka uang laci</button></div>
      <p><b className={'big-num' + (selisihKas < 0 ? ' neg' : '')}>{rp(selisihKas)}</b> <span className="muted small">dari {hitung.length} kali dihitung</span></p></section>}
  </>;
}
