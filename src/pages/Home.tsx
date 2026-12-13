import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put } from '../db';
import { useApp, Badge, Icon, actorOf, Confirm } from '../ui';
import { logActivity } from '../lib/core';
import { buyCfg } from '../lib/buy';
import { rp, ymd, daysUntil, tgl } from '../lib/fmt';
import { useCatalog, stockText } from './Pos';
import { dueBadge } from './Payables';
import { Owner } from './Owner';

/** Beranda: pemilik (atau yang boleh lihat laporan dan pengawasan) melihat dasbor lengkap; karyawan melihat pintasan kerja. */
export function Beranda() {
  const { user, can } = useApp();
  return user.isOwner || (can('report.view') && can('fraud.view')) ? <Owner /> : <Home />;
}

export function salamNow() {
  const h = new Date().getHours();
  return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam';
}

function useToday() {
  const today = ymd(Date.now());
  const t0 = new Date(today + 'T00:00:00').getTime();
  const sales = useLiveQuery(() => db.sales.where('createdAt').aboveOrEqual(t0).toArray(), [t0]) || [];
  return { today, t0, sales, ok: sales.filter((s) => s.status !== 'void') };
}

/** Ringkasan kasir hari ini untuk pemilik: omzet, selisih laci, laporan pelanggan, hapus barang. */
export function TodayOwner({ compact }: { compact?: boolean }) {
  const { go, can } = useApp();
  const { t0, sales, ok } = useToday();
  const own = useLiveQuery(async () => {
    if (!can('fraud.view')) return null;
    const [sh, rep, logs] = await Promise.all([
      db.shifts.filter((x) => x.status === 'tutup' && x.tutupAt >= t0).toArray(),
      db.reports.where('createdAt').aboveOrEqual(t0).toArray(),
      db.activityLogs.where('createdAt').aboveOrEqual(t0).toArray(),
    ]);
    return { sh, rep, hapus: logs.filter((l) => l.aksi === 'Hapus barang di belanjaan').length };
  }, [t0, can('fraud.view')]);
  if (!own) return null;
  const total = ok.reduce((s, x) => s + x.total, 0);
  return <section className={'card owner' + (compact ? ' today-owner' : '')}>
    <div className="row"><h3 className="grow">{compact ? 'Kasir hari ini' : 'Ringkasan hari ini untuk pemilik'}</h3>{(own.rep.length > 0 || own.sh.some((x) => x.selisih !== 0)) && <button className="ghost" onClick={() => go('awas')}>Buka pengawasan</button>}</div>
    <div className="owner-sum">
      <div><span>Uang masuk</span><b>{rp(total)}</b><span>{ok.length} transaksi{sales.length - ok.length ? `, ${sales.length - ok.length} dibatalkan` : ''}</span></div>
      <div><span>Selisih kas laci</span><b className={own.sh.some((x) => x.selisih < 0) ? 'err' : ''}>{own.sh.length ? rp(own.sh.reduce((a, x) => a + x.selisih, 0)) : 'belum ada'}</b><span>{own.sh.length ? `${own.sh.length} shift ditutup, ${own.sh.filter((x) => x.selisih !== 0).length} ada selisih` : 'belum ada shift ditutup'}</span></div>
      <div><span>Laporan pelanggan baru</span><b>{own.rep.length}</b><span>{own.rep.filter((r) => r.status === 'baru').length} belum diputuskan</span></div>
      <div><span>Hapus barang di kasir</span><b>{own.hapus}</b><span>{ok.filter((x) => x.tanpaStruk).length} transaksi tanpa struk</span></div>
    </div>
  </section>;
}

/** Hal yang perlu ditindak: utang minggu ini, stok hampir habis, obat mendekati kedaluwarsa. */
export function Attention({ showUtang = true, children }: { showUtang?: boolean; children?: React.ReactNode }) {
  const { user, go, can, settings, toast } = useApp();
  const cat = useCatalog();
  const bc = buyCfg(settings);
  const edHari = bc.edBulan * 30;
  const [retur, setRetur] = useState<any>(null);
  const asal = useLiveQuery(async () => {
    const mv = await db.stockMoves.filter((m) => m.refType === 'purchase').toArray();
    const ps = Object.fromEntries((await db.purchases.toArray()).map((p) => [p.id, p]));
    return Object.fromEntries(mv.map((m) => [m.batchId, ps[m.refId]?.supplierNama || '']));
  }, []) || {};
  const utang = useLiveQuery(() => db.purchases.where('metode').equals('tempo').filter((p) => p.status !== 'lunas').toArray(), []) || [];
  const low = cat.products.filter((p) => cat.stock(p.id) < (p.minStok || 0));
  const ed = cat.products.flatMap((p) => (cat.byProd[p.id] || []).filter((b) => daysUntil(b.ed) <= edHari).map((b) => ({ p, b, d: daysUntil(b.ed) }))).sort((a, b) => a.d - b.d);
  const due = utang.filter((p) => daysUntil(p.jatuhTempo) <= 7).sort((a, b) => (a.jatuhTempo < b.jatuhTempo ? -1 : 1));
  return <>
      <div className="cols" id="perhatian">
        {children}
        {showUtang && <section className="card">
          <div className="row"><h3 className="grow">Utang yang harus dibayar minggu ini</h3>{can('payable.pay') && due.length > 0 && <button className="ghost" onClick={() => go('utang')}>Bayar</button>}</div>
          {!due.length ? <p className="ok-line"><Icon name="cek" size={20} />Tidak ada yang jatuh tempo 7 hari ke depan.</p> : due.map((p) => <div key={p.id} className="watch-row"><span className="grow">{p.supplierNama}<div className="muted small">{rp(p.total - p.terbayar)} · jatuh tempo {tgl(p.jatuhTempo)}</div></span>{dueBadge(p)}</div>)}
        </section>}
        <section className="card">
          <div className="row"><h3 className="grow">Stok hampir habis</h3>{can('purchase.create') && <button className="ghost" onClick={() => go('pembelian/saran')}>Lihat saran belanja</button>}</div>
          {!low.length ? <p className="ok-line"><Icon name="cek" size={20} />Semua stok masih di atas batas minimum.</p> : low.map((p) => <div key={p.id} className="watch-row"><span className="grow">{p.nama}<div className="muted small">Sisa {stockText(cat.stock(p.id), cat.unitsOf(p.id)) || '0'} · batas minimum {p.minStok} pcs</div></span><Badge tone="amber">Hampir habis</Badge></div>)}
        </section>
        <section className="card">
          <h3>Obat yang mendekati kedaluwarsa</h3>
          {!ed.length ? <p className="ok-line"><Icon name="cek" size={20} />Tidak ada yang kedaluwarsa dalam {bc.edBulan} bulan.</p> : ed.slice(0, 8).map(({ p, b, d }) => <div key={b.id} className="watch-row"><span className="grow">{p.nama}
            <div className="muted small">{stockText(b.qtyPcs, cat.unitsOf(p.id))} ({b.qtyPcs} pcs) · kedaluwarsa {tgl(b.ed)}{b.noBatch ? ` · batch ${b.noBatch}` : ''}{asal[b.id] ? ` · dari ${asal[b.id]}` : ''}</div>
            <div className="muted small">{d < 0 ? 'Jangan dijual. Pisahkan dari rak, lalu retur ke distributor atau musnahkan sesuai aturan.' : 'Kasir otomatis menjual batch ini lebih dulu.'}</div>
            {b.rencana === 'retur' ? <div className="small"><Badge tone="blue">Rencana retur ke {asal[b.id] || 'distributor'}</Badge></div> : <div className="wr-act">
              {d >= 0 && can('promo.manage') && <button onClick={() => go('member/promo')}>Buat promo cepat</button>}
              {can('purchase.create') && <button onClick={() => setRetur({ p, b })}>Catat rencana retur</button>}
            </div>}</span><Badge tone={d < 0 ? 'red' : d <= 30 ? 'amber' : 'blue'}>{d < 0 ? 'Sudah lewat' : `${d} hari lagi`}</Badge></div>)}
          {ed.length > 8 && <p className="muted small">dan {ed.length - 8} batch lain</p>}
        </section>
      </div>
      {retur && <Confirm title="Catat rencana retur ke distributor?" text={`${retur.p.nama}, batch ${retur.b.noBatch || 'tanpa nomor'}, ${retur.b.qtyPcs} pcs, kedaluwarsa ${tgl(retur.b.ed)}${asal[retur.b.id] ? `, dari ${asal[retur.b.id]}` : ''}. Ini hanya penanda supaya tidak lupa; stok belum dikurangi. Alur retur lengkap ke distributor belum ada di prototype.`} yesLabel="Catat rencana" onNo={() => setRetur(null)} onYes={async () => { const { p, b } = retur; setRetur(null); await put('stockBatches', { ...b, rencana: 'retur' }); await logActivity(actorOf(user), 'Rencana retur ke PBF', `${p.nama} · batch ${b.noBatch || '-'} · ${b.qtyPcs} pcs · ED ${b.ed}`); toast('Rencana retur dicatat'); }} />}
  </>;
}

/** Beranda karyawan: pintasan kerja, angka hari ini, dan hal yang perlu diperhatikan. */
export function Home() {
  const { user, go, can } = useApp();
  const { ok } = useToday();
  const utang = useLiveQuery(() => db.purchases.where('metode').equals('tempo').filter((p) => p.status !== 'lunas').toArray(), []) || [];
  const total = ok.reduce((s, x) => s + x.total, 0), laba = ok.reduce((s, x) => s + x.total - x.modal, 0);
  const sisaUtang = utang.reduce((s, p) => s + p.total - p.terbayar, 0);
  const tiles: [string, string, string, string, boolean][] = [
    ['kasir', 'kasir', 'Mulai jualan', 'Scan atau cari obat, lalu bayar', can('sale.create')],
    ['pembelian', 'masuk', 'Barang masuk', 'Catat faktur dari distributor', can('purchase.create')],
    ['produk', 'barang', 'Cek stok & harga', 'Lihat isi gudang dan harga jual', can('product.manage') || can('price.change')],
    ['opname', 'hitung', 'Hitung stok', 'Cocokkan stok di rak dengan sistem', can('stock.opname')],
    ['utang', 'utang', 'Bayar utang', 'Faktur tempo ke distributor', can('payable.pay')],
    ['laporan', 'laporan', 'Lihat laporan', 'Uang masuk, untung, harta', can('report.view')],
  ];
  return (
    <div className="page">
      <div className="hello"><div><h1>{salamNow()}, {user.nama.split(' ')[0]}</h1><p>{new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div></div>
      <div className="tiles">
        {tiles.filter((t) => t[4]).map(([k, ic, b, sm], i) => (
          <button key={k} className={'tile' + (i === 0 && k === 'kasir' ? ' main' : '')} onClick={() => go(k)}><Icon name={ic} /><span><b>{b}</b><small>{sm}</small></span></button>
        ))}
      </div>
      <h2>Hari ini</h2>
      <div className="today">
        <div><span>Uang masuk dari jualan</span><b className="big-num">{rp(total)}</b><small>{ok.length} transaksi</small></div>
        <div><span>Perkiraan untung</span><b className="big-num">{rp(laba)}</b><small>uang masuk dikurangi modal barang</small></div>
        <div><span>Utang ke distributor</span><b className="big-num">{rp(sisaUtang)}</b><small>{utang.length} faktur belum lunas</small></div>
      </div>
      <TodayOwner />
      <h2>Perlu diperhatikan</h2>
      <Attention />
    </div>
  );
}
