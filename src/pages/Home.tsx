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
import { LaciIngat, useLaci, teksTerakhir } from './Laci';
import { KodeBaruPanel } from './KodeBelumAda';

/** Beranda: pemilik (atau yang boleh lihat laporan dan pengawasan) melihat dasbor lengkap; karyawan melihat pintasan kerja. */
export function Beranda() {
  const { user, can } = useApp();
  return user.isOwner || (can('report.view') && can('fraud.view')) ? <Owner /> : <Home />;
}

export const hariIni = () => new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });

function useToday() {
  const today = ymd(Date.now());
  const t0 = new Date(today + 'T00:00:00').getTime();
  const sales = useLiveQuery(() => db.sales.where('createdAt').aboveOrEqual(t0).toArray(), [t0]) || [];
  return { today, t0, sales, ok: sales.filter((s) => s.status !== 'void') };
}

/** Ringkasan kasir hari ini untuk pengawas yang bukan pemilik: omzet, uang laci, laporan pelanggan, hapus barang. */
function TodayOwner() {
  const { go, can } = useApp();
  const { t0, sales, ok } = useToday();
  const own = useLiveQuery(async () => {
    if (!can('fraud.view')) return null;
    const [rep, logs] = await Promise.all([
      db.reports.where('createdAt').aboveOrEqual(t0).toArray(),
      db.activityLogs.where('createdAt').aboveOrEqual(t0).toArray(),
    ]);
    return { rep, hapus: logs.filter((l) => l.aksi === 'Hapus barang di belanjaan').length };
  }, [t0, can('fraud.view')]);
  const laci = useLaci();
  if (!own) return null;
  const total = ok.reduce((s, x) => s + x.total, 0);
  const baru = own.rep.filter((r) => r.status === 'baru').length;
  const tanpa = ok.filter((x) => x.tanpaStruk).length;
  return <section className="etiket today-e" aria-label="Ringkasan hari ini">
    <div className="in">
      <div className="uang"><span className="lab">Uang masuk hari ini<span className="m-only">, {hariIni()}</span></span><b className="fig">{rp(total)}</b><span className="lab">{ok.length} transaksi{sales.length - ok.length ? `, ${sales.length - ok.length} dibatalkan` : ''}</span></div>
      <dl>
        <div className="tap-r" onClick={() => go('laci')}><dt>Uang di laci seharusnya</dt><dd>{laci?.siap ? rp(laci.seharusnya) : 'Belum diisi'}</dd><dd className={'note' + (laci?.terakhir?.selisih < 0 ? ' err' : '')}>{laci?.siap ? teksTerakhir(laci.terakhir) : ''}</dd></div>
        <div><dt>Laporan pelanggan</dt><dd>{own.rep.length}</dd><dd className="note">{baru ? `${baru} belum ditangani` : 'Semua sudah ditangani'}</dd></div>
        <div><dt>Barang dihapus di kasir</dt><dd>{own.hapus}</dd><dd className="note">{tanpa ? `${tanpa} transaksi tanpa struk` : 'Semua transaksi ada struknya'}</dd></div>
      </dl>
      {own.rep.length > 0 && <button className="go" onClick={() => go('awas')}>Buka pengawasan</button>}
    </div>
  </section>;
}

/** Hal yang perlu ditindak: utang minggu ini, stok hampir habis, obat mendekati kedaluwarsa. Dipakai beranda pemilik dan karyawan. */
export function usePerhatian() {
  const { settings } = useApp();
  const cat = useCatalog();
  const edHari = buyCfg(settings).edBulan * 30;
  const utang = useLiveQuery(() => db.purchases.where('metode').equals('tempo').filter((p) => p.status !== 'lunas').toArray(), []) || [];
  const low = cat.products.filter((p) => cat.stock(p.id) < (p.minStok || 0));
  const ed = cat.products.flatMap((p) => (cat.byProd[p.id] || []).filter((b) => daysUntil(b.ed) <= edHari).map((b) => ({ p, b, d: daysUntil(b.ed) }))).sort((a, b) => a.d - b.d);
  const due = utang.filter((p) => daysUntil(p.jatuhTempo) <= 7).sort((a, b) => (a.jatuhTempo < b.jatuhTempo ? -1 : 1));
  return { cat, utang, low, ed, due };
}

/** Daftar obat mendekati kedaluwarsa, dengan pilihan promo atau kembalikan ke distributor. */
export function DaftarEd({ cat, ed }: Pick<ReturnType<typeof usePerhatian>, 'cat' | 'ed'>) {
  const { user, go, can, toast } = useApp();
  const [retur, setRetur] = useState<any>(null);
  const asal = useLiveQuery(async () => {
    const mv = await db.stockMoves.filter((m) => m.refType === 'purchase').toArray();
    const ps = Object.fromEntries((await db.purchases.toArray()).map((p) => [p.id, p]));
    return Object.fromEntries(mv.map((m) => [m.batchId, ps[m.refId]?.supplierNama || '']));
  }, []) || {};
  return <>
    {ed.slice(0, 8).map(({ p, b, d }) => <div key={b.id} className="watch-row"><span className="grow">{p.nama}
            <div className="muted small">{stockText(b.qtyPcs, cat.unitsOf(p.id))}, {tgl(b.ed)}{asal[b.id] ? `, dari ${asal[b.id]}` : ''}</div>
            {d < 0 && <div className="err small">Jangan dijual</div>}
            {b.rencana === 'retur' ? <div className="small"><Badge tone="blue">Akan dikembalikan ke {asal[b.id] || 'distributor'}</Badge></div> : <div className="wr-act">
              {d >= 0 && can('promo.manage') && <button onClick={() => go('member/promo')}>Buat promo</button>}
              {can('purchase.create') && <button onClick={() => setRetur({ p, b })}>Kembalikan ke distributor</button>}
            </div>}</span><Badge tone={d < 0 ? 'red' : d <= 30 ? 'amber' : 'blue'}>{d < 0 ? 'Sudah lewat' : `${d} hari lagi`}</Badge></div>)}
    {ed.length > 8 && <p className="muted small">dan {ed.length - 8} lainnya</p>}
    {retur && <Confirm title="Kembalikan ke distributor?" text={`${retur.p.nama}, ${retur.b.qtyPcs} pcs, kedaluwarsa ${tgl(retur.b.ed)}. Ini hanya penanda, stok belum berkurang.`} yesLabel="Tandai" onNo={() => setRetur(null)} onYes={async () => { const { p, b } = retur; setRetur(null); await put('stockBatches', { ...b, rencana: 'retur' }); await logActivity(actorOf(user), 'Rencana retur ke PBF', `${p.nama} · batch ${b.noBatch || '-'} · ${b.qtyPcs} pcs · ED ${b.ed}`); toast('Sudah ditandai'); }} />}
  </>;
}

/** Kartu perhatian di beranda karyawan. */
function Attention({ showUtang }: { showUtang: boolean }) {
  const { go, can } = useApp();
  const { cat, low, ed, due } = usePerhatian();
  return (
      <div className="cols ledger" id="perhatian">
        {showUtang && <section className="card">
          <div className="row"><h3 className="grow">Utang minggu ini</h3>{can('payable.pay') && due.length > 0 && <button className="ghost" onClick={() => go('utang')}>Bayar</button>}</div>
          {!due.length ? <p className="ok-line"><Icon name="cek" size={20} />Tidak ada</p> : due.map((p) => <div key={p.id} className="watch-row"><span className="grow">{p.supplierNama}<div className="muted small">{rp(p.total - p.terbayar)}, bayar sebelum {tgl(p.jatuhTempo)}</div></span>{dueBadge(p)}</div>)}
        </section>}
        <section className="card">
          <div className="row"><h3 className="grow">Stok hampir habis</h3>{can('purchase.create') && <button className="ghost" onClick={() => go('pembelian/saran')}>Pesan barang</button>}</div>
          {!low.length ? <p className="ok-line"><Icon name="cek" size={20} />Stok aman</p> : low.map((p) => <div key={p.id} className="watch-row"><span className="grow">{p.nama}<div className="muted small">Sisa {stockText(cat.stock(p.id), cat.unitsOf(p.id)) || '0'}</div></span></div>)}
        </section>
        <section className="card">
          <h3>Segera kedaluwarsa</h3>
          {!ed.length ? <p className="ok-line"><Icon name="cek" size={20} />Tidak ada</p> : <DaftarEd cat={cat} ed={ed} />}
        </section>
      </div>
  );
}

/** Beranda karyawan: pintasan kerja, angka hari ini, dan hal yang perlu diperhatikan. */
export function Home() {
  const { user, go, can } = useApp();
  const { ok } = useToday();
  const utang = useLiveQuery(() => db.purchases.where('metode').equals('tempo').filter((p) => p.status !== 'lunas').toArray(), []) || [];
  const total = ok.reduce((s, x) => s + x.total, 0), laba = ok.reduce((s, x) => s + x.total - x.modal, 0);
  const sisaUtang = utang.reduce((s, p) => s + p.total - p.terbayar, 0);
  const tiles: [string, string, string, string, boolean][] = [
    ['kasir', 'kasir', 'Mulai jualan', 'Pilih obat, lalu Bayar', can('sale.create')],
    ['pembelian', 'masuk', 'Barang masuk', 'Saat barang datang', can('purchase.create')],
    ['produk', 'barang', 'Cek stok & harga', 'Sisa stok dan harga jual', can('product.manage') || can('price.change')],
    ['opname', 'hitung', 'Stock opname', 'Cocokkan dengan isi rak', can('stock.opname')],
    ['utang', 'utang', 'Bayar utang', 'Yang belum lunas', can('payable.pay')],
    ['laporan', 'laporan', 'Lihat laporan', 'Penjualan dan untung', can('report.view')],
  ];
  return (
    <div className="page">
      <div className="hello"><h1>{hariIni()}</h1><p>Yang bertugas: {user.nama}</p></div>
      <LaciIngat />
      <div className="tiles">
        {tiles.filter((t) => t[4]).map(([k, ic, b, sm], i) => (
          <button key={k} className={'tile' + (i === 0 && k === 'kasir' ? ' main' : '')} onClick={() => go(k)}><Icon name={ic} /><span><b>{b}</b><small>{sm}</small></span></button>
        ))}
      </div>
      <h2>Hari ini</h2>
      <div className="today">
        {can('report.view') && <div><span>Uang masuk dari jualan</span><b className="big-num">{rp(total)}</b><small>{ok.length} transaksi</small></div>}
        {can('report.view') && <div><span>Perkiraan untung</span><b className="big-num">{rp(laba)}</b><small>setelah modal barang</small></div>}
        {can('payable.pay') && <div><span>Utang ke distributor</span><b className="big-num">{rp(sisaUtang)}</b><small>{utang.length} faktur belum lunas</small></div>}
      </div>
      <TodayOwner />
      <KodeBaruPanel />
      <h2>Perlu diperhatikan</h2>
      <Attention showUtang={can('payable.pay')} />
    </div>
  );
}
