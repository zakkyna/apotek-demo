import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, actorOf, useAsync, MoneyInput, Badge, Empty, Hint, Tabs, Period, More } from '../ui';
import { rp, tgl, ymd, addDays, jam } from '../lib/fmt';
import { ACC, ACCOUNTS, accName, balances, METODE, metodeNama, addExpense } from '../lib/core';
import { plFromBalances, saleProfit, saleDiscount, inRange, toCSV, download, salesCSV } from '../lib/report';

type Range = 'hari' | '7' | 'bulan' | 'semua' | 'atur';
function rangeOf(r: Range, custom: { from: string; to: string }) {
  const t = Date.now(); const to = ymd(t);
  if (r === 'hari') return { from: to, to };
  if (r === '7') return { from: addDays(t, -6), to };
  if (r === 'bulan') return { from: to.slice(0, 8) + '01', to };
  if (r === 'atur') return custom.from <= custom.to ? custom : { from: custom.to, to: custom.from };
  return { from: '0000-01-01', to };
}

export function Reports() {
  const { can, page, go } = useApp();
  const tab = (['jual', 'lr', 'neraca', 'jurnal', 'biaya'].includes(page.split('/')[1]) ? page.split('/')[1] : 'lr') as 'jual' | 'lr' | 'neraca' | 'jurnal' | 'biaya';
  const setTab = (k: string) => go('laporan/' + k);
  const [r, setR] = useState<Range>('bulan');
  const [custom, setCustom] = useState(() => ({ from: addDays(Date.now(), -29), to: ymd(Date.now()) }));
  const { from, to } = rangeOf(r, custom);
  const tabs: [string, string][] = [['lr', 'Laba rugi'], ['jual', 'Penjualan'], ['neraca', 'Harta & utang'], ['jurnal', 'Catatan pembukuan']];
  if (can('finance.entry')) tabs.push(['biaya', 'Catat biaya & modal']);
  return (
    <div className="page">
      <div className="page-h"><div><h1>Laporan uang</h1><p className="page-sub info-src">Dihitung otomatis dari kasir, barang masuk, hitung stok dan biaya. Tidak perlu rekap manual.</p></div></div>
      <Tabs items={tabs} value={tab} onChange={setTab} />
      {tab !== 'neraca' && tab !== 'biaya' && <div className="row wrap range-bar">
        <Period items={[['hari', 'Hari ini'], ['7', '7 hari'], ['bulan', 'Bulan ini'], ['semua', 'Semua'], ['atur', 'Pilih tanggal']]} value={r} onChange={setR} />
        {r !== 'atur' && <span className="per-t">{r === 'semua' ? 'Sejak awal' : from === to ? tgl(from) : `${tgl(from).replace(/ \d{4}$/, '')} sampai ${tgl(to)}`}</span>}
        {r === 'atur' && <div className="row dates"><label className="mini">Dari<input type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></label><label className="mini">Sampai<input type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></label></div>}
      </div>}
      {tab === 'jual' && <Sales from={from} to={to} />}
      {tab === 'lr' && <ProfitLoss from={from} to={to} all={r === 'semua'} />}
      {tab === 'neraca' && <Balance />}
      {tab === 'jurnal' && <Journal from={from} to={to} />}
      {tab === 'biaya' && <Expenses />}
    </div>
  );
}

function Sales({ from, to }: { from: string; to: string }) {
  const sales = useLiveQuery(() => db.sales.toArray(), []) || [];
  const rows = sales.filter((s) => { const d = ymd(s.createdAt); return d >= from && d <= to; });
  const ok = rows.filter((s) => s.status !== 'void');
  const total = ok.reduce((s, x) => s + x.total, 0);
  const modal = ok.reduce((s, x) => s + x.modal, 0);
  const per = METODE.map((m) => ({ ...m, n: ok.filter((s) => s.metodeBayar === m.kode).length, t: ok.filter((s) => s.metodeBayar === m.kode).reduce((a, s) => a + s.total, 0) }));
  const top: Record<string, { nama: string; t: number }> = {};
  for (const s of ok) for (const i of s.items) { (top[i.productId] ||= { nama: i.nama, t: 0 }).t += i.netTotal; }
  const kasir: Record<string, { n: number; t: number }> = {};
  for (const s of ok) { const k = (kasir[s.kasirNama] ||= { n: 0, t: 0 }); k.n++; k.t += s.total; }
  return (
    <>
      <div className="cols">
        <div className="card"><span className="muted small">Uang masuk dari jualan</span><b className="big-num">{rp(total)}</b><span className="small">{ok.length} transaksi</span></div>
        <div className="card"><span className="muted small">Perkiraan untung</span><b className="big-num">{rp(total - modal)}</b><span className="small">modal barangnya {rp(modal)}</span></div>
        <div className="card"><span className="muted small">Dibatalkan</span><b className="big-num">{rows.length - ok.length}</b><span className="small">transaksi</span></div>
      </div>
      <h3>Menurut cara bayar</h3>
      <p className="muted small info-src">QRIS dan EDC bisa dicocokkan dengan mutasi rekening memakai nomor dari struk mesin.</p>
      <table><thead><tr><th>Cara bayar</th><th>Transaksi</th><th className="mv">Total</th></tr></thead><tbody>{per.map((m) => <tr key={m.kode}><td>{m.nama}</td><td>{m.n}</td><td>{rp(m.t)}</td></tr>)}</tbody></table>
      <div className="cols">
        <div><h3>Paling laku</h3><table><tbody>{Object.values(top).sort((a, b) => b.t - a.t).slice(0, 8).map((x) => <tr key={x.nama}><td>{x.nama}</td><td>{rp(x.t)}</td></tr>)}</tbody></table></div>
        <div><h3>Per kasir</h3><table><tbody>{Object.entries(kasir).map(([n, k]) => <tr key={n}><td>{n}</td><td>{k.n} transaksi</td><td>{rp(k.t)}</td></tr>)}</tbody></table></div>
      </div>
    </>
  );
}

function ProfitLoss({ from, to, all }: { from: string; to: string; all?: boolean }) {
  const { settings } = useApp();
  const jl = useLiveQuery(() => db.journalEntries.count(), []);
  const p = plFromBalances(useAsync(() => balances(to, from), [from, to, jl]) || {});
  const sales = useLiveQuery(() => db.sales.toArray(), []) || [];
  const [q, setQ] = useState('');
  const [st, setSt] = useState('semua');
  const [mb, setMb] = useState('semua');
  const [n, setN] = useState(30);
  const rows = sales.filter((s) => inRange(s.createdAt, from, to)).sort((a, b) => b.createdAt - a.createdAt);
  const ok = rows.filter((s) => s.status !== 'void');
  const shown = rows.filter((s) => (st === 'semua' || (st === 'void' ? s.status === 'void' : st === 'retur' ? s.items.some((i: any) => i.returnedQty) : s.status !== 'void'))
    && (mb === 'semua' || s.metodeBayar === mb)
    && (!q || [s.noStruk, s.memberNama || 'Umum', s.kasirNama].join(' ').toLowerCase().includes(q.toLowerCase())));
  const period = all ? 'semua periode' : from === to ? tgl(from) : `${tgl(from)} sampai ${tgl(to)}`;
  const L = ({ l, v, b: bold, ind }: any) => <tr className={bold ? 'hl' : ''}><td style={{ paddingLeft: ind ? 24 : undefined }}>{l}</td><td className="amt">{rp(v)}</td></tr>;
  const plCSV = () => download(`laba-rugi-${from}-${to}.csv`, toCSV([
    ['Laporan laba rugi', settings.namaApotek || 'Apotek'], ['Periode', period], [],
    ['Jualan (sebelum diskon)', p.pendapatan], ['Barang dikembalikan pelanggan', -p.retur], ['Diskon', -p.diskon], ['Penjualan bersih', p.bersih],
    ['Modal barang yang terjual', -p.hpp], ['Laba kotor', p.kotor], ['Selisih hitung stok', -p.selisih], ['Biaya operasional', -p.beban], ['Laba bersih', p.laba]]));
  const cards: [string, number, string, string][] = [
    ['Penjualan bersih', p.bersih, 'setelah diskon dan barang kembali', ''],
    ['Laba kotor', p.kotor, p.bersih ? `margin ${Math.round((p.kotor / p.bersih) * 100)}%` : 'penjualan dikurangi modal barang', 'up'],
    ['Laba bersih', p.laba, 'setelah biaya dan selisih stok', p.laba < 0 ? 'neg' : 'up'],
    ['Modal barang terjual', p.hpp, 'harga beli dari faktur PBF', ''],
    ['Total diskon', p.diskon, 'promo, member, potongan kasir', ''],
    ['Biaya operasional', p.beban, 'listrik, gaji, sewa, dll.', ''],
    ['Barang dikembalikan', p.retur, 'retur dari pelanggan', ''],
    ['Selisih hitung stok', p.selisih, p.selisih > 0 ? 'stok kurang saat dihitung' : p.selisih < 0 ? 'stok lebih saat dihitung' : 'tidak ada selisih', p.selisih > 0 ? 'neg' : ''],
  ];
  return (
    <div className="print-area">
      <div className="row wrap pl-head"><p className="grow muted small print-only-show">Laporan laba rugi {settings.namaApotek || 'Apotek'}, {period}</p>
        <div className="row wrap no-print"><More title="Simpan laporan" items={[
          { label: 'Cetak / PDF', title: 'Simpan sebagai PDF lewat jendela cetak', onClick: () => setTimeout(() => window.print(), 100) },
          { label: 'Unduh CSV', onClick: plCSV },
          { label: 'Unduh transaksi (CSV)', onClick: () => download(`transaksi-${from}-${to}.csv`, salesCSV(rows)) }]} /></div></div>
      <div className="kpis kpis-8">{cards.map(([l, v, sub, tone]) => <div key={l} className="kpi"><span>{l}</span><b className={tone}>{rp(v)}</b><small>{sub}</small></div>)}</div>
      <section className="panel">
        <div className="panel-h"><h2>Rincian laba rugi</h2></div>
        <p className="muted small info-src">Dibaca dari atas ke bawah: uang dari jualan, dikurangi modal barang, lalu dikurangi biaya lain. Angka paling bawah adalah laba (atau rugi kalau minus).</p>
        <table className="fin"><tbody>
          <L l="Jualan" v={p.pendapatan} /><L l="Barang dikembalikan pelanggan" v={-p.retur} ind /><L l="Diskon (promo, member, potongan kasir)" v={-p.diskon} ind />
          <L l="Penjualan bersih" v={p.bersih} b />
          <L l="Modal barang yang terjual" v={-p.hpp} ind />
          <L l="Laba kotor" v={p.kotor} b />
          <L l="Selisih hitung stok" v={-p.selisih} ind /><L l="Biaya operasional (listrik, gaji, dll.)" v={-p.beban} ind />
          <L l={p.laba < 0 ? 'Rugi bersih' : 'Laba bersih'} v={p.laba} b />
        </tbody></table>
      </section>
      <section className="panel">
        <div className="panel-h"><h2>Riwayat transaksi <span className="muted">({ok.length})</span></h2></div>
        <div className="row wrap filters no-print">
          <input className="grow" placeholder="Cari no. struk, pelanggan, atau kasir" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={st} onChange={(e) => setSt(e.target.value)} aria-label="Status"><option value="semua">Semua status</option><option value="ok">Selesai</option><option value="retur">Ada retur</option><option value="void">Dibatalkan</option></select>
          <select value={mb} onChange={(e) => setMb(e.target.value)} aria-label="Cara bayar"><option value="semua">Semua cara bayar</option>{METODE.map((m) => <option key={m.kode} value={m.kode}>{m.nama}</option>)}</select>
        </div>
        {!shown.length ? <p className="muted">Tidak ada transaksi yang cocok. Coba ubah tanggal atau saringan di atas.</p> : <div className="scroll"><table className="tx-tbl">
          <thead><tr><th>No. struk</th><th className="nl">Waktu</th><th className="nl">Pelanggan</th><th className="nl">Cara bayar</th><th>Kasir</th><th>Barang</th><th className="amt">Diskon</th><th className="amt mv">Total</th><th className="amt">Laba</th><th className="nl">Status</th></tr></thead>
          <tbody>{shown.slice(0, n).map((s) => { const lb = saleProfit(s); const ret = s.items.some((i: any) => i.returnedQty); return (
            <tr key={s.id} className={s.status === 'void' ? 'void' : ''}><td>{s.noStruk}</td><td>{tgl(s.createdAt)}, {jam(s.createdAt).split(', ').pop()}</td><td>{s.memberNama || 'Umum'}</td><td>{metodeNama(s.metodeBayar)}</td><td>{s.kasirNama}</td>
              <td>{s.items.reduce((a: number, i: any) => a + i.qty, 0)}</td><td className="amt">{saleDiscount(s) ? rp(saleDiscount(s)) : '–'}</td><td className="amt">{rp(s.total)}</td><td className={'amt ' + (lb < 0 ? 'neg' : 'up')}>{s.status === 'void' ? '–' : rp(lb)}</td>
              <td>{s.status === 'void' ? <Badge tone="red">Dibatalkan</Badge> : ret ? <Badge tone="amber">Ada retur</Badge> : <Badge tone="green">Selesai</Badge>}</td></tr>); })}</tbody>
        </table></div>}
        {shown.length > n && <button className="ghost no-print" onClick={() => setN(n + 50)}>Tampilkan {Math.min(50, shown.length - n)} lagi</button>}
        <p className="muted small">Laba per transaksi = total bayar dikurangi modal barang (harga beli dari faktur PBF). Barang yang diretur ikut dikurangi.</p>
      </section>
    </div>
  );
}

function Balance() {
  const jl = useLiveQuery(() => db.journalEntries.count(), []);
  const b = useAsync(() => balances(), [jl]) || {};
  const g = (k: string) => b[k] || 0;
  const laba = -ACCOUNTS.filter((a) => ['pendapatan', 'kontra', 'beban'].includes(a.tipe)).reduce((s, a) => s + g(a.kode), 0);
  const aset = [ACC.KAS, ACC.BANK, ACC.PERSEDIAAN].map((k) => ({ k, v: g(k) }));
  const kew = [{ k: ACC.UTANG, v: -g(ACC.UTANG) }];
  const mod = [{ k: ACC.MODAL, v: -g(ACC.MODAL) }, { k: 'laba', v: laba - g(ACC.LABA_DITAHAN) }];
  const ta = aset.reduce((s, x) => s + x.v, 0), tk = kew.reduce((s, x) => s + x.v, 0), tm = mod.reduce((s, x) => s + x.v, 0);
  const seimbang = Math.round(ta) === Math.round(tk + tm);
  return (
    <>
      <Hint>Gambaran isi apotek per {tgl(ymd(Date.now()))}: apa yang dimiliki di kiri, dan dari mana asalnya (utang atau modal pemilik) di kanan. Kedua total harus sama.</Hint>
      <p>{seimbang ? <Badge tone="green">Kedua sisi sama, catatan rapi</Badge> : <Badge tone="red">Kedua sisi belum sama, perlu dicek</Badge>}</p>
      <div className="cols">
        <table className="fin"><tbody>
          <tr className="hl"><td>Yang dimiliki apotek</td><td></td></tr>
          {aset.map((x) => <tr key={x.k}><td>{accName(x.k)}</td><td className="amt">{rp(x.v)}</td></tr>)}
          <tr className="hl"><td>Total yang dimiliki</td><td className="amt">{rp(ta)}</td></tr>
        </tbody></table>
        <table className="fin"><tbody>
          <tr className="hl"><td>Utang</td><td></td></tr>
          {kew.map((x) => <tr key={x.k}><td>{accName(x.k)}</td><td className="amt">{rp(x.v)}</td></tr>)}
          <tr className="hl"><td>Milik pemilik</td><td></td></tr>
          {mod.map((x) => <tr key={x.k}><td>{x.k === 'laba' ? 'Untung yang belum diambil' : accName(x.k)}</td><td className="amt">{rp(x.v)}</td></tr>)}
          <tr className="hl"><td>Total utang + milik pemilik</td><td className="amt">{rp(tk + tm)}</td></tr>
        </tbody></table>
      </div>
      <p className="muted small">Semua angka dihitung otomatis dari setiap jualan, barang kembali, pembatalan, barang masuk, bayar utang, racikan, hitung stok, biaya dan modal. Tidak perlu diisi manual.</p>
    </>
  );
}

function Journal({ from, to }: { from: string; to: string }) {
  const es = useLiveQuery(() => db.journalEntries.where('tanggal').between(from, to, true, true).reverse().sortBy('createdAt'), [from, to]) || [];
  const [n, setN] = useState(50);
  if (!es.length) return <Empty title="Belum ada catatan di periode ini" />;
  return (
    <div className="list">
      <p className="muted small info-src">Catatan pembukuan (jurnal) dibuat otomatis untuk akuntan. Kolom kiri uang masuk ke pos itu, kolom kanan uang keluar dari pos itu.</p>
      {es.slice(0, n).map((e) => (
        <div key={e.id} className="list-i">
          <div className="row"><b className="grow">{e.keterangan}</b><span className="muted small">{jam(e.createdAt)}</span></div>
          <table className="small"><tbody>{e.lines.map((l: any, i: number) => <tr key={i}><td style={{ paddingLeft: l.kredit ? 24 : 0 }}>{accName(l.akun)}</td><td className="amt">{l.debit ? rp(l.debit) : ''}</td><td className="amt">{l.kredit ? rp(l.kredit) : ''}</td></tr>)}</tbody></table>
        </div>
      ))}
      {es.length > n && <button className="ghost" onClick={() => setN(n + 50)}>Tampilkan lagi</button>}
    </div>
  );
}

function Expenses() {
  const { user, toast } = useApp();
  const xs = useLiveQuery(() => db.expenses.orderBy('tanggal').reverse().toArray(), []) || [];
  const [f, setF] = useState({ jenis: 'beban' as 'beban' | 'modal', kategori: 'Listrik', jumlah: 0, keterangan: '' });
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.jumlah <= 0) return toast('Isi jumlah', 'err');
    try { await addExpense({ ...f, kategori: f.jenis === 'modal' ? 'Modal' : f.kategori }, actorOf(user)); toast('Sudah dicatat'); setF({ ...f, jumlah: 0, keterangan: '' }); } catch (er: any) { toast(er.message, 'err'); }
  };
  return (
    <>
      <Hint>Boleh dilewati. Mencatat biaya (listrik, gaji, sewa) dan modal dari pemilik membuat laporan untung rugi lebih lengkap. Jual beli tetap jalan tanpa ini.</Hint>
      <form className="form-grid" onSubmit={go}>
        <label>Ini uang apa?<select value={f.jenis} onChange={(e) => setF({ ...f, jenis: e.target.value as any })}><option value="beban">Biaya, uang keluar dari laci</option><option value="modal">Modal dari pemilik, uang masuk ke laci</option></select></label>
        {f.jenis === 'beban' && <label>Untuk apa?<select value={f.kategori} onChange={(e) => setF({ ...f, kategori: e.target.value })}>{['Listrik', 'Air', 'Sewa', 'Gaji', 'Internet', 'Perlengkapan', 'Lainnya'].map((k) => <option key={k}>{k}</option>)}</select></label>}
        <label>Jumlah<MoneyInput value={f.jumlah} onChange={(n) => setF({ ...f, jumlah: n })} /></label>
        <label>Keterangan<input value={f.keterangan} onChange={(e) => setF({ ...f, keterangan: e.target.value })} /></label>
        <div className="row end"><button className="primary">Simpan</button></div>
      </form>
      <table><thead><tr><th className="nl">Tanggal</th><th className="ti">Untuk</th><th className="nl">Keterangan</th><th className="mv">Jumlah</th><th>Dicatat oleh</th></tr></thead>
        <tbody>{xs.map((x) => <tr key={x.id}><td>{tgl(x.tanggal)}</td><td>{x.jenis === 'modal' ? 'Modal' : x.kategori}</td><td>{x.keterangan}</td><td>{rp(x.jumlah)}</td><td>{x.userNama}</td></tr>)}</tbody></table>
    </>
  );
}
