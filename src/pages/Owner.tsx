import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, useAsync, Icon } from '../ui';
import { rp, num, tgl, ymd, addDays, daysUntil, startOfDay } from '../lib/fmt';
import { balances, metodeNama } from '../lib/core';
import { buyCfg } from '../lib/buy';
import { periodOf, kpi, change, dailySeries, hariBerjalan, plFromBalances } from '../lib/report';
import { usePrinter } from './Receipt';
import { DaftarEd, hariIni, usePerhatian } from './Home';
import { DaftarKodeBaru, useKodeBaru } from './KodeBelumAda';
import { LaciIngat, useLaci, teksTerakhir } from './Laci';
import { DayBars, Delta } from '../charts';

/**
 * Beranda pemilik, urut dari yang paling sering dilihat dan paling sering berubah:
 * hari ini (tiap transaksi), transaksi terakhir, perlu ditindak (harian), 7 hari dan bulan ini, lalu stok dan utang.
 * Angka yang cukup dilihat mingguan atau bulanan ada di Laporan, tab Perkembangan.
 */
export function Owner() {
  const { settings, go } = useApp();
  const laci = useLaci(); // diperbarui tiap menit, jadi pembanding "kemarin jam segini" ikut jalan
  const t0 = startOfDay(Date.now());
  const sales = useLiveQuery(() => db.sales.toArray(), []) || [];
  const batches = useLiveQuery(() => db.stockBatches.filter((b) => b.qtyPcs > 0).toArray(), []) || [];
  const products = useLiveQuery(() => db.products.toArray(), []) || [];
  const openPo = useLiveQuery(() => db.purchaseOrders.filter((x) => x.status === 'draft' || x.status === 'dikirim').toArray(), []) || [];
  const kerja = useLiveQuery(() => db.shifts.where('status').equals('buka').toArray(), []) || [];
  const laporan = useLiveQuery(() => db.reports.where('status').equals('baru').count(), []) || 0;
  const opname = useLiveQuery(() => db.stockOpnames.filter((o) => o.status === 'menunggu').first(), []);
  const hapus = useLiveQuery(() => db.activityLogs.where('createdAt').aboveOrEqual(t0).filter((l) => l.aksi === 'Hapus barang di belanjaan').count(), [t0]) || 0;

  const h = hariBerjalan(sales);
  const recent = [...sales].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5);
  const minggu = dailySeries(sales, addDays(Date.now(), -6), ymd(Date.now()));

  const b = periodOf('bulan');
  const bl = kpi(sales, b.from, b.to), blLalu = kpi(sales, b.prevFrom, b.prevTo);
  const jl = useLiveQuery(() => db.journalEntries.count(), []);
  const pl = plFromBalances(useAsync(() => balances(b.to, b.from), [b.from, b.to, jl]) || {});
  const plLalu = plFromBalances(useAsync(() => balances(b.prevTo, b.prevFrom), [b.prevFrom, b.prevTo, jl]) || {});

  return (
    <div className="page owner-page">
      <div className="hello"><h1>{hariIni()}</h1></div>
      <LaciIngat />
      <section className="etiket today-e" aria-label="Ringkasan hari ini">
        <div className="in">
          <div className="uang"><span className="lab">Uang masuk hari ini<span className="m-only">, {hariIni()}</span></span><b className="fig">{rp(h.omzet)}</b>
            <span className="lab">{h.n} transaksi</span>
            {h.kemarin > 0 && <span className="lab banding"><Delta v={change(h.omzet, h.kemarin)} /> dari kemarin jam segini</span>}</div>
          <dl>
            <div><dt>Perkiraan untung</dt><dd>{rp(h.laba)}</dd></div>
            <div><dt>Dibayar tunai</dt><dd>{rp(h.tunai)}</dd></div>
            <div><dt>Dibayar QRIS dan kartu</dt><dd>{rp(h.nontunai)}</dd></div>
            <div className="tap-r" onClick={() => go('laci')}><dt>Uang di laci seharusnya</dt><dd>{laci?.siap ? rp(laci.seharusnya) : 'Belum diisi'}</dd>{laci?.siap && <dd className={'note' + (laci.terakhir?.selisih < 0 ? ' err' : '')}>{teksTerakhir(laci.terakhir)}</dd>}</div>
          </dl>
        </div>
      </section>
      <LangkahAwal products={products.length} sales={sales.length} />

      <div className="grid2">
        <section className="panel">
          <div className="panel-h"><h2>Transaksi terakhir</h2><button className="ghost" onClick={() => go('transaksi')}>Semua transaksi</button></div>
          {recent.length ? <ul className="agenda baru-saja">{recent.map((x) => <li key={x.id}><span className="when t"><b>{new Date(x.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</b>{x.createdAt < t0 && <small>{tgl(x.createdAt).split(' ').slice(0, 2).join(' ')}</small>}</span>
            <span className="grow"><b className={x.status === 'void' ? 'void' : ''}>{rp(x.total)}</b><div className="muted small">{metodeNama(x.metodeBayar)}, kasir {x.kasirNama}{x.status === 'void' ? ', dibatalkan' : ''}</div></span></li>)}</ul> : <p className="muted small">Belum ada transaksi.</p>}
          <p className="muted small jaga">{kerja.length ? <>Sedang kerja: <b>{[...new Set(kerja.map((s) => s.kasirNama))].join(', ')}</b></> : 'Tidak ada yang sedang kerja.'}</p>
        </section>
        <PerluDitindak laporan={laporan} opname={opname} hapus={hapus} openPo={openPo} hariIniSales={sales.filter((s) => s.createdAt >= t0)} />
      </div>

      <div className="grid2 lead">
        <section className="panel">
          <div className="panel-h"><h2>Penjualan 7 hari</h2><button className="ghost" onClick={() => go('laporan/kembang')}>Lihat perkembangan</button></div>
          {minggu.some((d) => d.n) ? <DayBars data={minggu} /> : <p className="muted small">Belum ada penjualan.</p>}
        </section>
        <section className="panel">
          <div className="panel-h"><h2>Bulan ini</h2></div>
          <dl className="bulan">
            <div><dt>Penjualan</dt><dd>{rp(bl.omzet)}</dd>{blLalu.n > 0 && <dd><Delta v={change(bl.omzet, blLalu.omzet)} /></dd>}</div>
            <div><dt>{pl.laba < 0 ? 'Rugi' : 'Untung bersih'}</dt><dd className={pl.laba < 0 ? 'neg' : ''}>{rp(pl.laba)}</dd>{blLalu.n > 0 && <dd><Delta v={change(pl.laba, plLalu.laba)} /></dd>}</div>
            <div><dt>Transaksi</dt><dd>{num(bl.n)}</dd>{blLalu.n > 0 && <dd><Delta v={change(bl.n, blLalu.n)} /></dd>}</div>
          </dl>
          {blLalu.n > 0 && <p className="muted small">dibanding {tgl(b.prevFrom).split(' ')[0]} sampai {tgl(b.prevTo)}</p>}
        </section>
      </div>

      <StokUtang products={products} batches={batches} edBulan={buyCfg(settings).edBulan} />
    </div>
  );
}

/** Satu baris per urusan, hanya yang ada isinya. Angka di kiri, yang paling mendesak disebut, satu tombol di kanan. */
function PerluDitindak({ laporan, opname, hapus, openPo, hariIniSales }: { laporan: number; opname: any; hapus: number; openPo: any[]; hariIniSales: any[] }) {
  const { go } = useApp();
  const { cat, low, ed, due } = usePerhatian();
  const [bukaEd, setBukaEd] = useState(false);
  const [bukaKode, setBukaKode] = useState(false);
  const kodeBaru = useKodeBaru();
  const habis = low.filter((p) => cat.stock(p.id) <= 0);
  const urut = [...habis, ...low.filter((p) => cat.stock(p.id) > 0)];
  const tanpa = hariIniSales.filter((s) => s.status !== 'void' && s.tanpaStruk).length, batal = hariIniSales.filter((s) => s.status === 'void').length;
  const draft = openPo.filter((x) => x.status === 'draft').length;
  const lewat = (d: string) => { const n = daysUntil(d); return n < 0 ? `lewat ${-n} hari` : n === 0 ? 'hari ini' : `${n} hari lagi`; };
  const rows = [
    due.length && { k: 'utang', n: due.length, warna: daysUntil(due[0].jatuhTempo) < 0 ? 'late' : 'soon', t: 'Utang harus dibayar', d: `${due[0].supplierNama}, ${rp(due[0].total - due[0].terbayar)}, ${lewat(due[0].jatuhTempo)}`, a: 'Bayar', on: () => go('utang') },
    kodeBaru.length && { k: 'kode', n: kodeBaru.length, warna: 'soon', t: 'Barang belum terdaftar', d: `${kodeBaru.length} kode dari kasir`, a: 'Lihat', on: () => setBukaKode(true) },
    laporan && { k: 'laporan', n: laporan, warna: 'late', t: 'Laporan pelanggan', d: 'Belum ditangani', a: 'Lihat', on: () => go('awas') },
    opname && { k: 'opname', n: 1, warna: 'soon', t: 'Stock opname menunggu disetujui', d: `${opname.cakupan}, dihitung ${opname.dikirimOleh}`, a: 'Periksa', on: () => go('opname') },
    hapus + tanpa + batal && { k: 'kasir', n: hapus + tanpa + batal, warna: 'soon', t: 'Cek kasir hari ini', d: [batal && `${batal} transaksi dibatalkan`, hapus && `${hapus} barang dihapus`, tanpa && `${tanpa} transaksi tanpa struk`].filter(Boolean).join(', '), a: 'Lihat', on: () => go('awas') },
    low.length && { k: 'stok', n: low.length, warna: habis.length ? 'late' : 'soon', t: habis.length === low.length ? 'Stok habis' : 'Stok hampir habis', d: urut.slice(0, 2).map((p) => p.nama).join(', ') + (low.length > 2 ? `, dan ${low.length - 2} lainnya` : ''), a: 'Pesan', on: () => go('pembelian/saran') },
    ed.length && { k: 'ed', n: ed.length, warna: ed[0].d < 0 ? 'late' : 'soon', t: ed[0].d < 0 ? 'Sudah atau segera kedaluwarsa' : 'Segera kedaluwarsa', d: `${ed[0].p.nama}, ${lewat(ed[0].b.ed)}`, a: bukaEd ? 'Tutup' : 'Lihat', on: () => setBukaEd((v) => !v) },
    openPo.length && { k: 'po', n: openPo.length, warna: '', t: 'Pesanan barang', d: [draft && `${draft} belum dikirim`, openPo.length - draft && `${openPo.length - draft} ditunggu datang`].filter(Boolean).join(', '), a: 'Lihat', on: () => go('pembelian/sp') },
  ].filter(Boolean) as { k: string; n: number; warna: string; t: string; d: string; a: string; on: () => void }[];
  return <section className="panel">
    <div className="panel-h"><h2>Perlu ditindak</h2></div>
    {rows.length ? <ul className="agenda tindak">{rows.map((r) => <React.Fragment key={r.k}>
      <li className={r.warna}><span className="when"><b>{num(r.n)}</b></span><span className="grow"><b>{r.t}</b><div className="muted small">{r.d}</div></span>
        <button className="ghost" aria-label={`${r.a}: ${r.t}`} aria-expanded={r.k === 'ed' ? bukaEd : undefined} onClick={r.on}>{r.a}</button></li>
      {r.k === 'ed' && bukaEd && <li className="isi"><div className="grow"><DaftarEd cat={cat} ed={ed} /></div></li>}
    </React.Fragment>)}</ul> : <p className="ok-line"><Icon name="cek" size={20} />Semua beres</p>}
    {bukaKode && <DaftarKodeBaru onClose={() => setBukaKode(false)} />}
  </section>;
}

/** Keadaan usaha yang jarang berubah, jadi paling bawah. */
function StokUtang({ products, batches, edBulan }: { products: any[]; batches: any[]; edBulan: number }) {
  const { go } = useApp();
  const { utang } = usePerhatian();
  const today = ymd(Date.now()), edLimit = addDays(Date.now(), edBulan * 30);
  const nilai = (bs: any[]) => bs.reduce((a, b) => a + b.qtyPcs * (b.hargaBeliPerPcs || 0), 0);
  const live = batches.filter((b) => b.ed >= today);
  const nilaiEd = nilai(live.filter((b) => b.ed <= edLimit)), nilaiLewat = nilai(batches.filter((b) => b.ed < today));
  const aktif = products.filter((x) => x.aktif), idAktif = new Set(aktif.map((x) => x.id));
  const stokAktif = live.filter((b) => idAktif.has(b.productId));
  const kosong = aktif.length - new Set(stokAktif.map((b) => b.productId)).size;
  const next = [...utang].sort((a, b) => (a.jatuhTempo < b.jatuhTempo ? -1 : 1))[0];
  return <section className="panel">
    <div className="panel-h"><h2>Stok dan utang</h2></div>
    <div className="health">
      <button onClick={() => go('produk')}><span>Jenis barang</span><b>{num(aktif.length)}</b><small>{kosong ? `${num(kosong)} sedang habis` : aktif.length ? 'semua ada stoknya' : 'belum ada barang'}</small></button>
      <button onClick={() => go('produk')}><span>Total stok</span><b>{num(stokAktif.reduce((a, b) => a + b.qtyPcs, 0))} pcs</b></button>
      <button onClick={() => go('produk')}><span>Nilai stok</span><b>{rp(nilai(live))}</b><small>{nilaiLewat ? `${rp(nilaiLewat)} sudah kedaluwarsa` : nilaiEd ? `${rp(nilaiEd)} segera kedaluwarsa` : 'dari harga beli'}</small></button>
      <button onClick={() => go('utang')}><span>Utang ke distributor</span><b>{rp(utang.reduce((a, x) => a + x.total - x.terbayar, 0))}</b><small>{next ? `terdekat ${tgl(next.jatuhTempo)}` : 'tidak ada utang'}</small></button>
    </div>
  </section>;
}

/** Langkah awal: supaya pemilik baru tahu harus mulai dari mana tanpa membaca panduan. Hilang sendiri setelah selesai. */
function LangkahAwal({ products, sales }: { products: number; sales: number }) {
  const { settings, go } = useApp();
  const laciDiisi = useLiveQuery(async () => (await db.cashMoves.where('jenis').equals('isi').count()) > 0, []);
  const nUsers = useLiveQuery(() => db.users.filter((u) => !u.isSuper).count(), []) || 0;
  const printer = usePrinter();
  const [hideSetup, setHideSetup] = useState(() => { try { return localStorage.getItem('apotek.setupHidden') === '1'; } catch { return false; } });
  const steps = [
    { done: !!(settings.namaApotek && settings.alamat), t: 'Isi nama dan alamat apotek', d: 'Tercetak di setiap struk', to: 'pengaturan' },
    { done: products > 0, t: 'Masukkan daftar barang', d: 'Nama, harga, dan stok', to: 'produk' },
    { done: !!laciDiisi, t: 'Isi uang laci', d: 'Cukup sekali, uang tunai di laci sekarang', to: 'laci' },
    { done: nUsers > 1, t: 'Buat akun karyawan', d: 'Satu orang satu PIN', to: 'akun' },
    { done: !!printer, t: 'Hubungkan printer struk', d: 'Bluetooth atau kabel USB', to: 'pengaturan' },
    { done: sales > 0, t: 'Coba jualan pertama', d: 'Pilih obat, lalu Bayar', to: 'kasir' },
  ];
  const nDone = steps.filter((x) => x.done).length;
  const iNext = Math.max(0, steps.findIndex((x) => !x.done));
  const closeSetup = () => { try { localStorage.setItem('apotek.setupHidden', '1'); } catch { /* abaikan */ } setHideSetup(true); };
  if (hideSetup || nDone >= steps.length) return null;
  return <section className="setup" aria-label="Langkah awal">
    <div className="setup-h"><span>Persiapan apotek, {nDone} dari {steps.length} selesai. Berikutnya: <b>{steps[iNext].t.toLowerCase()}</b></span>
      <button onClick={() => go(steps[iNext].to)}>Kerjakan</button></div>
    <details><summary>Lihat semua langkah</summary><button className="ghost" onClick={closeSetup}>Sembunyikan daftar ini</button><ol>{steps.map((x, i) => <li key={i} className={x.done ? 'done' : ''}><button onClick={() => go(x.to)}><span className="tick">{x.done ? <Icon name="cek" size={18} /> : i + 1}</span><span><b>{x.t}</b><small>{x.d}</small></span></button></li>)}</ol></details>
  </section>;
}
