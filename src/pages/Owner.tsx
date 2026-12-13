import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, useAsync, Hint } from '../ui';
import { rp, tgl, ymd, addDays, daysUntil } from '../lib/fmt';
import { balances } from '../lib/core';
import { buyCfg } from '../lib/buy';
import { PERIODS, periodOf, kpi, change, dailySeries, hourly, payMix, topProducts, plFromBalances, byGroup, monthly } from '../lib/report';
import { metodeNama } from '../lib/core';
import { usePrinter } from './Receipt';
import { TodayOwner, Attention, salamNow } from './Home';
import { SalesChart, HourChart, HBars, StackBar, Delta, rpShort } from '../charts';

/** Beranda pemilik: yang perlu ditindak hari ini di atas, lalu angka, grafik, dan kesehatan usaha. */
export function Owner() {
  const { settings, go, user } = useApp();
  const [pk, setPk] = useState('30');
  const p = periodOf(pk);
  const sales = useLiveQuery(() => db.sales.toArray(), []) || [];
  const batches = useLiveQuery(() => db.stockBatches.filter((b) => b.qtyPcs > 0).toArray(), []) || [];
  const payables = useLiveQuery(() => db.purchases.where('metode').equals('tempo').filter((x) => x.status !== 'lunas').toArray(), []) || [];
  const shifts = useLiveQuery(() => db.shifts.filter((x) => x.status === 'tutup').toArray(), []) || [];
  const products = useLiveQuery(() => db.products.toArray(), []) || [];
  const nUsers = useLiveQuery(() => db.users.count(), []) || 0;
  const openPo = useLiveQuery(() => db.purchaseOrders.filter((x) => x.status === 'draft' || x.status === 'dikirim').toArray(), []) || [];
  const printer = usePrinter();
  const [hideSetup, setHideSetup] = useState(() => { try { return localStorage.getItem('apotek.setupHidden') === '1'; } catch { return false; } });
  const jl = useLiveQuery(() => db.journalEntries.count(), []);
  const pl = plFromBalances(useAsync(() => balances(p.to, p.from), [p.from, p.to, jl]) || {});
  const plPrev = plFromBalances(useAsync(() => balances(p.prevTo, p.prevFrom), [p.prevFrom, p.prevTo, jl]) || {});

  const k = kpi(sales, p.from, p.to), kp = kpi(sales, p.prevFrom, p.prevTo);
  const series = dailySeries(sales, p.from, p.to);
  const hrs = hourly(sales, p.from, p.to);
  const peak = hrs.indexOf(Math.max(...hrs));
  const mix = payMix(sales, p.from, p.to);
  const topO = topProducts(sales, p.from, p.to, 'omzet');
  const topL = topProducts(sales, p.from, p.to, 'laba');

  const today = ymd(Date.now());
  const edLimit = addDays(Date.now(), buyCfg(settings).edBulan * 30);
  const live = batches.filter((b) => b.ed >= today);
  const nilaiStok = live.reduce((a, b) => a + b.qtyPcs * (b.hargaBeliPerPcs || 0), 0);
  const nilaiEd = live.filter((b) => b.ed <= edLimit).reduce((a, b) => a + b.qtyPcs * (b.hargaBeliPerPcs || 0), 0);
  const nilaiLewat = batches.filter((b) => b.ed < today).reduce((a, b) => a + b.qtyPcs * (b.hargaBeliPerPcs || 0), 0);
  const utang = payables.reduce((a, x) => a + x.total - x.terbayar, 0);
  const next = [...payables].sort((a, b) => (a.jatuhTempo < b.jatuhTempo ? -1 : 1))[0];
  const shP = shifts.filter((s) => ymd(s.tutupAt) >= p.from && ymd(s.tutupAt) <= p.to);
  const selisihKas = shP.reduce((a, s) => a + (s.selisih || 0), 0);
  const golOf = Object.fromEntries(products.map((x) => [x.id, x.golongan || 'Lainnya']));
  const groups = byGroup(sales, p.from, p.to, (id) => golOf[id]);
  const months = (() => { const m = monthly(sales, 6); let n = m.length; while (n > 2 && !m[n - 1].n) n--; return m.slice(0, n); })();
  const recent = [...sales].sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);

  // Langkah awal: supaya pemilik baru tahu harus mulai dari mana tanpa membaca panduan.
  const steps = [
    { done: !!(settings.namaApotek && settings.alamat), t: 'Isi nama dan alamat apotek', d: 'Tercetak di setiap struk', to: 'pengaturan' },
    { done: products.length > 0, t: 'Masukkan daftar barang', d: 'Harga jual, satuan, stok awal', to: 'produk' },
    { done: nUsers > 1, t: 'Buat akun karyawan', d: 'Satu orang satu akun dan PIN', to: 'akun' },
    { done: !!printer, t: 'Hubungkan printer struk', d: 'Printer thermal Bluetooth atau USB', to: 'pengaturan' },
    { done: sales.length > 0, t: 'Coba jualan pertama', d: 'Buka shift lalu catat satu penjualan', to: 'kasir' },
  ];
  const nDone = steps.filter((x) => x.done).length;
  const closeSetup = () => { try { localStorage.setItem('apotek.setupHidden', '1'); } catch { /* abaikan */ } setHideSetup(true); };

  // Kegiatan yang perlu diurus: utang jatuh tempo dan surat pesanan yang belum datang.
  const agenda = [
    ...payables.map((x) => ({ id: x.id, date: x.jatuhTempo, t: `Bayar ${x.supplierNama}`, d: `${rp(x.total - x.terbayar)}${x.noFaktur ? `, faktur ${x.noFaktur}` : ''}`, to: 'utang' })),
    ...openPo.map((x) => ({ id: x.id, date: x.tanggal, t: `${x.status === 'draft' ? 'Kirim' : 'Tunggu barang'} ${x.noSP}`, d: `${x.supplierNama}, ${x.items?.length || 0} barang`, to: 'pembelian/sp' })),
  ].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 6);

  return (
    <div className="page owner-page">
      <div className="hello"><div><h1>{salamNow()}, {user.nama.split(' ')[0].replace(/[()]/g, '')}</h1><p>{new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {settings.namaApotek || 'Apotek'}</p></div></div>

      {!hideSetup && nDone < steps.length && <section className="setup" aria-label="Langkah awal">
        <div className="setup-h"><h2>Langkah awal apotek</h2><span className="muted small">{nDone} dari {steps.length} selesai</span></div>
        <div className="meter"><i style={{ width: `${(nDone / steps.length) * 100}%` }} /></div>
        <ol>{steps.map((x, i) => <li key={i} className={x.done ? 'done' : ''}><button onClick={() => go(x.to)}><span className="tick">{x.done ? '✓' : i + 1}</span><span><b>{x.t}</b><small>{x.d}</small></span></button></li>)}</ol>
        <div className="row end"><button className="ghost" onClick={closeSetup}>Sembunyikan daftar ini</button></div>
      </section>}
      <TodayOwner compact />
      <h2 className="sec-h">Perlu ditindak</h2>
      <Attention showUtang={false}>
        <section className="card">
          <div className="row"><h3 className="grow">Utang dan pesanan</h3><button className="ghost" onClick={() => go('utang')}>Semua utang</button></div>
          {agenda.length ? <ul className="agenda">{agenda.map((a) => { const n = daysUntil(a.date); return <li key={a.id} className={n < 0 ? 'late' : n <= 3 ? 'soon' : ''}>
            <span className="when"><b>{a.date.slice(8, 10)}</b><small>{tgl(a.date).split(' ')[1]}</small></span>
            <span className="grow"><b>{a.t}</b><div className="muted small">{a.d}{a.to === 'utang' ? (n < 0 ? `, lewat ${-n} hari` : n === 0 ? ', hari ini' : `, ${n} hari lagi`) : ''}</div></span>
            <button className="ghost" onClick={() => go(a.to)}>Buka</button></li>; })}</ul>
            : <p className="muted small">Tidak ada utang jatuh tempo atau surat pesanan yang menunggu.</p>}
        </section>
      </Attention>

      <div className="page-h stats-h">
        <div><h2>Perkembangan usaha</h2><p className="page-sub">{tgl(p.from)} sampai {tgl(p.to)}</p></div>
        <div className="seg" role="group" aria-label="Pilih periode">{PERIODS.map(([key, l]) => <button key={key} className={pk === key ? 'act' : ''} aria-pressed={pk === key} onClick={() => setPk(key)}>{l}</button>)}</div>
      </div>
      <div className="kpis">
        <div className="kpi hero"><span>Penjualan</span><b>{rp(k.omzet)}</b><Delta v={change(k.omzet, kp.omzet)} /><small>dibanding {p.days} hari sebelumnya</small></div>
        <div className="kpi"><span>Laba kotor</span><b>{rp(k.laba)}</b><Delta v={change(k.laba, kp.laba)} /><small>margin {(k.margin * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 })}% dari penjualan</small></div>
        <div className="kpi"><span>Laba bersih</span><b className={pl.laba < 0 ? 'neg' : ''}>{rp(pl.laba)}</b><Delta v={change(pl.laba, plPrev.laba)} /><small>setelah biaya {rpShort(pl.beban)} dan selisih stok</small></div>
        <div className="kpi"><span>Transaksi</span><b>{k.n.toLocaleString('id-ID')}</b><Delta v={change(k.n, kp.n)} /><small>rata-rata {rp(k.rata)} per struk</small></div>
      </div>

      <section className="panel">
        <div className="panel-h"><h2>Penjualan dan laba per hari</h2><button className="ghost" onClick={() => go('laporan/lr')}>Lihat laporan laba rugi</button></div>
        {k.n ? <SalesChart data={series} /> : <p className="muted">Belum ada penjualan di periode ini. Grafik muncul setelah ada transaksi di kasir.</p>}
      </section>

      <div className="grid2">
        <section className="panel">
          <div className="panel-h"><h2>Jam ramai</h2></div>
          {k.n ? <><HourChart hours={hrs} /><p className="small muted">Paling ramai pukul {peak}.00 sampai {peak + 1}.00. Pastikan ada cukup kasir di jam ini.</p></> : <p className="muted small">Belum ada data.</p>}
        </section>
        <section className="panel">
          <div className="panel-h"><h2>Cara bayar</h2><button className="ghost" onClick={() => go('awas')}>Cocokkan QRIS/EDC</button></div>
          <StackBar items={mix.map((m) => ({ label: m.nama, value: m.t, sub: `${m.n} transaksi · ${rp(m.t)}` }))} />
        </section>
      </div>

      <div className="grid2">
        <section className="panel"><div className="panel-h"><h2>Paling laku</h2></div><HBars items={topO.map((t) => ({ label: t.nama, value: t.omzet }))} /></section>
        <section className="panel"><div className="panel-h"><h2>Paling banyak untung</h2></div><HBars tone="c2" items={topL.map((t) => ({ label: t.nama, value: t.laba, sub: t.omzet ? `margin ${Math.round((t.laba / t.omzet) * 100)}%` : undefined }))} /></section>
      </div>


      <section className="panel">
        <div className="panel-h"><h2>Perbandingan per bulan</h2><span className="muted small">bulan ini dihitung sampai hari ini</span></div>
        <div className="scroll"><table className="month-tbl keep"><thead><tr><th>Bulan</th><th>Penjualan</th><th>Laba kotor</th><th>Transaksi</th><th>Rata-rata per hari</th><th>Rata-rata per struk</th></tr></thead>
          <tbody>{months.map((m, i) => <tr key={m.ym} className={i === 0 ? 'hl' : ''}><td>{m.label}</td><td>{rp(m.omzet)}{months[i + 1] && <> <Delta v={change(m.perHari, months[i + 1].perHari)} /></>}</td><td>{rp(m.laba)}</td><td>{m.n.toLocaleString('id-ID')}</td><td>{rp(m.perHari)}</td><td>{rp(m.rata)}</td></tr>)}</tbody></table></div>
        <p className="muted small">Tanda naik atau turun membandingkan rata-rata penjualan per hari dengan bulan sebelumnya, supaya bulan berjalan yang baru setengah tetap adil dibandingkan.</p>
      </section>

      <div className="grid2">
        <section className="panel"><div className="panel-h"><h2>Penjualan per golongan</h2></div><HBars tone="c3" items={groups.map((g) => ({ label: g.label, value: g.value, sub: k.omzet ? `${Math.round((g.value / k.omzet) * 100)}% dari penjualan` : undefined }))} /></section>
        <section className="panel">
          <div className="panel-h"><h2>Transaksi terakhir</h2><button className="ghost" onClick={() => go('transaksi')}>Semua transaksi</button></div>
          {recent.length ? <ul className="agenda">{recent.map((x) => <li key={x.id}><span className="when"><b>{new Date(x.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</b><small>{tgl(x.createdAt).split(' ').slice(0, 2).join(' ')}</small></span><span className="grow"><b className={x.status === 'void' ? 'void' : ''}>{rp(x.total)}</b><div className="muted small">{x.noStruk} · {x.kasirNama} · {metodeNama(x.metodeBayar)}{x.memberNama ? ` · ${x.memberNama}` : ''}{x.status === 'void' ? ' · dibatalkan' : ''}</div></span></li>)}</ul> : <p className="muted small">Belum ada transaksi. Mulai dari menu Kasir.</p>}
        </section>
      </div>

      <section className="panel">
        <div className="panel-h"><h2>Kesehatan usaha</h2></div>
        <div className="health">
          <button onClick={() => go('produk')}><span>Nilai stok di rak</span><b>{rp(nilaiStok)}</b><small>dihitung dari harga beli</small></button>
          <button onClick={() => document.getElementById('perhatian')?.scrollIntoView({ behavior: 'smooth' })} className={nilaiEd ? 'warn-t' : ''}><span>Stok mendekati ED</span><b>{rp(nilaiEd)}</b><small>{nilaiLewat ? `ditambah ${rp(nilaiLewat)} sudah lewat ED` : `dalam ${buyCfg(settings).edBulan} bulan ke depan`}</small></button>
          <button onClick={() => go('utang')} className={next && daysUntil(next.jatuhTempo) < 0 ? 'bad-t' : ''}><span>Utang ke distributor</span><b>{rp(utang)}</b><small>{next ? `terdekat ${tgl(next.jatuhTempo)}, ${next.supplierNama}` : 'tidak ada utang'}</small></button>
          <button onClick={() => go('awas')} className={selisihKas < 0 ? 'bad-t' : ''}><span>Selisih kas laci</span><b>{rp(selisihKas)}</b><small>{shP.length} shift ditutup di periode ini</small></button>
        </div>
      </section>
      <Hint>Angka di layar ini dihitung otomatis dari kasir, barang masuk, hitung stok dan biaya. Laba kotor = penjualan dikurangi modal barang. Laba bersih = laba kotor dikurangi biaya operasional dan selisih hitung stok.</Hint>
    </div>
  );
}
