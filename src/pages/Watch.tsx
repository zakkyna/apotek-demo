import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put } from '../db';
import { useApp, actorOf, Badge, Empty, Modal, MoneyInput, Confirm, Tabs, Waktu } from '../ui';
import { rentang, batas, dalam } from '../lib/rentang';
import { rp, ymd, jam, tgl, DAY, parseYmd } from '../lib/fmt';
import { METODE, saveOpname, stockOf, logActivity } from '../lib/core';
import { stockSignals } from '../lib/signals';
import { cfg, scoreReport, watchRows, KATEGORI, expectedCash, claimsThisMonth, decideReport, diskonKasir } from '../lib/fraud';

export function Watch() {
  const [tab, setTab] = useState<'lapor' | 'cek' | 'stok' | 'kas' | 'cocok'>('lapor');
  const baru = useLiveQuery(() => db.reports.where('status').equals('baru').count(), []) || 0;
  const tabs: [string, string][] = [['lapor', `Laporan pelanggan${baru ? ` (${baru} baru)` : ''}`], ['cek', 'Kasir'], ['stok', 'Stok & pembelian'], ['kas', 'Uang laci'], ['cocok', 'Cocokkan dengan bank']];
  return (
    <div className="page">
      <div className="page-h"><h1>Pengawasan</h1><Tabs items={tabs} value={tab} onChange={setTab} /></div>
      {tab === 'lapor' && <Reports />}
      {tab === 'cek' && <WatchList />}
      {tab === 'stok' && <StockSignals />}
      {tab === 'kas' && <Shifts />}
      {tab === 'cocok' && <Reconcile />}
    </div>
  );
}

const STATUS: Record<string, [string, any]> = { baru: ['Baru', 'amber'], voucher: ['Voucher diberikan', 'green'], dikembalikan: ['Selisih dikembalikan', 'green'], ditolak: ['Ditolak', 'gray'] };

function Reports() {
  const { settings } = useApp();
  const c = cfg(settings);
  const [w, setW] = useState(() => rentang('30'));
  const semua = useLiveQuery(() => db.reports.orderBy('createdAt').reverse().toArray(), []) || [];
  const reports = semua.filter((r) => dalam(r.createdAt, w));
  const sales = useLiveQuery(() => db.sales.toArray(), []) || [];
  return (
    <>
      <Waktu value={w} onChange={setW} />
      {!reports.length && <Empty title="Belum ada laporan pelanggan" />}
      {reports.map((r) => <ReportCard key={r.id} r={r} sales={sales} reports={semua} c={c} />)}
    </>
  );
}

function ReportCard({ r, sales, reports, c }: any) {
  const { user, toast } = useApp();
  const [dlg, setDlg] = useState<'' | 'voucher' | 'kembali' | 'tolak' | 'hitung'>('');
  const waCount = useLiveQuery(() => claimsThisMonth(r.wa), [r.wa]) || 0;
  const orig = sales.find((s: any) => s.id === r.saleId);
  const sc = r.kategori === 'lebih' ? scoreReport(r, orig, sales, c) : null;
  const sameKasir = reports.filter((x: any) => x.kasirId === r.kasirId && x.kategori === r.kategori);
  const waBeda = new Set(sameKasir.map((x: any) => x.wa)).size;
  const [st, tone] = STATUS[r.status] || [r.status, 'gray'];
  const decide = async (aksi: 'voucher' | 'kembali' | 'tolak', extra: any) => {
    await decideReport(r, aksi, actorOf(user), extra); setDlg(''); toast('Tersimpan');
  };
  return (
    <section className="card stack-f report">
      <div className="row wrap" style={{ justifyContent: 'space-between' }}>
        <b>{KATEGORI[r.kategori] || r.kategori}</b><Badge tone={tone}>{st}</Badge>
      </div>
      <p className="small muted">Kasir <b>{r.kasirNama}</b>, {orig ? jam(orig.createdAt) : '-'}<br />{r.noStruk}</p>
      {r.kategori === 'lebih'
        ? <p>Pelanggan menerima <b>{r.qty} {r.unitNama} {r.nama}</b> yang tidak tertulis di struk{r.ed ? `, kedaluwarsa ${tgl(r.ed)}` : ''}.</p>
        : <p>Total di struk <b>{rp(r.strukTotal)}</b>, pelanggan bilang membayar <b>{rp(r.bayar)}</b>. Selisih <b>{rp(r.bayar - r.strukTotal)}</b>. Struk dibayar {orig ? METODE.find((m) => m.kode === orig.metodeBayar)?.nama : '-'}.</p>}
      <div className="photos">{r.fotoStruk && <img src={r.fotoStruk} alt="Foto struk dari pelanggan" />}{r.fotoBarang && <img src={r.fotoBarang} alt="Foto barang dari pelanggan" />}{!r.fotoStruk && !r.fotoBarang && <span className="small muted">Tanpa foto</span>}</div>
      {sc && <div className="score">
        <b>{sc.cocok} dari {sc.dari} tanda cocok</b>
        <ul>{sc.signs.map((s, i) => <li key={i} className={s.ok === null ? 'na' : s.ok ? 'yes' : 'no'}>{s.t}</li>)}</ul>
        {!sc.follow && <p className="small">Coba hitung stok {r.nama}. Kalau kurang {r.qtyPcs} pcs, laporan ini kemungkinan benar.</p>}
      </div>}
      {r.kategori === 'bayar_lebih' && <p className="small">{r.kasirNama}: {sameKasir.length} laporan serupa dari {waBeda} nomor berbeda</p>}
      <p className="small">WhatsApp {r.wa}: {waCount} laporan bulan ini{c.batasLaporWA !== null && waCount >= c.batasLaporWA ? <> <Badge tone="red">Sering melapor</Badge></> : ''}</p>
      {r.status === 'baru' ? <div className="row wrap">
        {r.kategori === 'lebih' && <button className="primary" disabled={c.voucherNilai === null} onClick={() => setDlg('voucher')}>{c.voucherNilai === null ? 'Voucher belum diatur' : `Beri voucher ${rp(c.voucherNilai)}`}</button>}
        {r.kategori === 'lebih' && <button onClick={() => setDlg('hitung')}>Hitung stok {r.nama.split(' ')[0]} sekarang</button>}
        {r.kategori === 'bayar_lebih' && <button className="primary" onClick={() => setDlg('kembali')}>Kembalikan selisih</button>}
        <button className="ghost" onClick={() => setDlg('tolak')}>Tolak</button>
      </div> : <p className="small muted">Diputuskan {r.diputuskanOleh} {r.diputuskanAt ? jam(r.diputuskanAt) : ''}{r.voucherKode ? ` · voucher ${r.voucherKode} senilai ${rp(r.voucherNilai)}` : ''}{r.jumlahKembali ? ` · dikembalikan ${rp(r.jumlahKembali)}` : ''}{r.catatan ? ` · ${r.catatan}` : ''}</p>}
      {dlg === 'voucher' && <Confirm title="Beri voucher?" text={`${rp(c.voucherNilai)} untuk WhatsApp ${r.wa}. Kodenya muncul setelah ini.`} onNo={() => setDlg('')} onYes={() => decide('voucher', { nilai: c.voucherNilai })} yesLabel="Beri voucher" />}
      {dlg === 'tolak' && <Confirm title="Tolak laporan?" text="Kenapa ditolak?" needReason onNo={() => setDlg('')} onYes={(a) => decide('tolak', { catatan: a })} yesLabel="Tolak laporan" />}
      {dlg === 'kembali' && <ReturnDiff r={r} onClose={() => setDlg('')} onOk={(n) => decide('kembali', { nilai: n })} />}
      {dlg === 'hitung' && <QuickCount r={r} onClose={() => setDlg('')} />}
    </section>
  );
}

function ReturnDiff({ r, onOk, onClose }: { r: any; onOk: (n: number) => void; onClose: () => void }) {
  const [n, setN] = useState(r.bayar - r.strukTotal);
  return (
    <Modal title="Kembalikan selisih" onClose={onClose}>
      <p>WhatsApp {r.wa}</p>
      <label>Jumlah (Rp)<MoneyInput value={n} onChange={setN} /></label>
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button><button className="primary" disabled={!n} onClick={() => onOk(n)}>Simpan</button></div>
    </Modal>
  );
}

/** Opname kilat satu produk untuk menguji laporan "barang lebih". */
function QuickCount({ r, onClose }: { r: any; onClose: () => void }) {
  const { user, toast } = useApp();
  const sistem = useLiveQuery(() => stockOf(r.productId, true), [r.productId]);
  const [f, setF] = useState<number | null>(null);
  const sel = f === null || sistem === undefined ? null : f - sistem;
  return (
    <Modal title={`Hitung stok ${r.nama}`} onClose={onClose}>
      <label>Jumlah di rak dan gudang (pcs)<input inputMode="numeric" autoFocus value={f ?? ''} onChange={(e) => setF(e.target.value === '' ? null : Number(e.target.value.replace(/\D/g, '')) || 0)} /></label>
      {sel !== null && <p className={sel === -r.qtyPcs ? 'warn' : ''}>Selisih {sel > 0 ? '+' : ''}{sel} pcs.{sel === -r.qtyPcs ? ' Sama dengan laporan pelanggan.' : ''}</p>}
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button>
        <button className="primary" disabled={f === null} onClick={async () => { await saveOpname([{ productId: r.productId, nama: r.nama, fisikPcs: f! }], `Hitung kilat untuk laporan struk ${r.noStruk}`, actorOf(user)); await logActivity(actorOf(user), 'Hitung kilat laporan pelanggan', `${r.noStruk} · selisih ${sel}`); toast('Hitungan tersimpan'); onClose(); }}>Simpan</button></div>
    </Modal>
  );
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function WatchList() {
  const { settings } = useApp();
  const c = cfg(settings);
  const [w, setW] = useState(() => rentang('7'));
  const [from, to] = batas(w);
  const data = useLiveQuery(async () => ({
    sales: await db.sales.where('createdAt').between(from, to).toArray(),
    logs: await db.activityLogs.where('createdAt').between(from, to).toArray(),
    shifts: await db.shifts.toArray(), reports: await db.reports.toArray(), promos: await db.promos.toArray(), users: await db.users.toArray(),
  }), [from, to]);
  const rows = data ? watchRows(from, to, data, c) : [];
  return (
    <>
      <Waktu value={w} onChange={setW} />
      <p className="muted small">Petunjuk saja, bukan bukti kecurangan.</p>
      {!rows.length ? <Empty title="Belum ada transaksi" /> : <div className="tbl-wrap"><table className="kvt">
        <thead><tr><th>Kasir</th><th>Transaksi</th><th>Diskon diberikan</th><th>Diskon tanpa struk</th><th>Member yang sama berulang</th><th>Transaksi berisi promo</th><th>Transaksi kecil menyusul</th><th>Belanjaan promo semua</th><th>Barang dihapus</th><th>Transaksi dibatalkan</th><th>Tanpa struk</th><th>Selisih uang laci</th><th>Laporan pelanggan</th></tr></thead>
        <tbody>{rows.map((x) => { const d = diskonKasir(data!.sales, x.kasirId); return <tr key={x.kasirId}>
          <td><b>{x.nama}</b></td><td>{x.transaksi}</td>
          <td>{rp(d.nilai)}<small className="muted"> ({d.n} transaksi{d.manual ? `, ${d.manual} dengan izin` : ''})</small></td>
          <td className={d.tanpaStruk ? 'neg' : ''}>{d.tanpaStruk}</td>
          <td>{d.ulang ? <span className="neg">{d.ulang.nama} {d.ulang.n} kali sehari</span> : 'tidak ada'}</td>
          <td>{pct(x.porsiPromo)}{x.porsiLain !== null && <small className="muted"> (kasir lain {pct(x.porsiLain)})</small>}</td>
          <td>{x.susulan === null ? <small className="muted">belum diatur</small> : x.susulan}</td>
          <td>{x.allPromo}</td><td>{x.hapus}</td><td>{x.void}</td><td>{x.tanpaStruk}</td>
          <td>{x.shiftTutup ? <>{x.selisihKas === 0 ? 'cocok' : rp(x.selisihKas)}<small className="muted"> ({x.shiftSelisih} dari {x.shiftTutup} shift selisih)</small></> : <small className="muted">belum ada</small>}</td>
          <td>{x.laporan}{x.laporan > 0 && <small className="muted"> dari {x.waBeda} nomor</small>}</td>
        </tr>; })}</tbody></table></div>}
    </>
  );
}

function Shifts() {
  const [w, setW] = useState(() => rentang('30'));
  const [a, b] = batas(w);
  const shifts = useLiveQuery(() => db.shifts.where('mulaiAt').between(a, b).reverse().toArray(), [a, b]) || [];
  const exp = useLiveQuery(async () => Object.fromEntries(await Promise.all(shifts.filter((s) => s.status === 'buka').map(async (s) => [s.id, await expectedCash(s)]))), [shifts]) || {};
  if (!shifts.length) return <><Waktu value={w} onChange={setW} /><Empty title="Belum ada shift" /></>;
  return (
    <>
      <Waktu value={w} onChange={setW} />
      <table><thead><tr><th>Kasir</th><th>Mulai</th><th>Tutup</th><th>Uang awal</th><th>Dihitung kasir</th><th>Seharusnya</th><th className="mv">Selisih</th></tr></thead>
        <tbody>{shifts.map((s) => <tr key={s.id}>
          <td><b>{s.kasirNama}</b></td><td>{jam(s.mulaiAt)}</td><td>{s.status === 'tutup' ? jam(s.tutupAt) : <Badge tone="blue">Masih buka</Badge>}</td>
          <td>{s.modalAwal === null ? <Badge tone="amber">Belum diisi</Badge> : <>{rp(s.modalAwal)}{s.modalAwalAt && <small className="muted"> diisi {jam(s.modalAwalAt).split(', ').pop()}</small>}</>}</td><td>{s.status === 'tutup' ? rp(s.hitung) : '-'}</td>
          <td>{s.status === 'tutup' ? rp(s.seharusnya) : s.modalAwal === null ? '-' : exp[s.id] !== undefined ? <>{rp(exp[s.id])} <small className="muted">sejauh ini</small></> : '…'}</td>
          <td>{s.status === 'tutup' ? (s.selisih === 0 ? <Badge tone="green">Cocok</Badge> : <Badge tone={s.selisih < 0 ? 'red' : 'amber'}>{s.selisih > 0 ? '+' : ''}{rp(s.selisih)}</Badge>) : '-'}</td>
        </tr>)}</tbody></table>
    </>
  );
}

function Reconcile() {
  const { user, toast } = useApp();
  const [d, setD] = useState(ymd(Date.now()));
  const [val, setVal] = useState<Record<string, number>>({});
  const [w, setW] = useState(() => rentang('30'));
  const t0 = parseYmd(d);
  const sales = useLiveQuery(() => db.sales.where('createdAt').between(t0, t0 + DAY).toArray(), [t0]) || [];
  const hist = useLiveQuery(() => db.reconciliations.orderBy('tanggal').reverse().toArray(), []) || [];
  const ms = METODE.filter((m) => m.kode !== 'tunai');
  const sys = (k: string) => sales.filter((s) => s.status === 'selesai' && s.metodeBayar === k);
  const saved = (k: string) => hist.find((h) => h.tanggal === d && h.metode === k);
  const save = async () => {
    for (const m of ms) {
      if (val[m.kode] === undefined) continue;
      const total = sys(m.kode).reduce((a, s) => a + s.total, 0);
      const old = saved(m.kode);
      await put('reconciliations', { ...(old || {}), tanggal: d, metode: m.kode, sistem: total, bank: val[m.kode], selisih: val[m.kode] - total, oleh: user.nama });
    }
    await logActivity(actorOf(user), 'Cocokkan QRIS/EDC', d);
    setVal({}); toast('Tersimpan');
  };
  return (
    <>
      <label style={{ maxWidth: 240 }}>Tanggal<input type="date" value={d} onChange={(e) => { setD(e.target.value); setVal({}); }} /></label>
      <table><thead><tr><th>Cara bayar</th><th className="mv">Di kasir</th><th>Di bank</th><th>Selisih</th></tr></thead>
        <tbody>{ms.map((m) => {
          const tot = sys(m.kode).reduce((a, s) => a + s.total, 0);
          const v = val[m.kode] ?? saved(m.kode)?.bank;
          return <tr key={m.kode}><td><b>{m.nama}</b></td><td>{rp(tot)} <small className="muted">{sys(m.kode).length} transaksi</small></td>
            <td><MoneyInput value={v || 0} onChange={(n) => setVal({ ...val, [m.kode]: n })} placeholder="0" aria-label={`Total ${m.nama} dari bank`} /></td>
            <td>{v === undefined ? '-' : v - tot === 0 ? <Badge tone="green">Cocok</Badge> : <Badge tone="red">{v - tot > 0 ? '+' : ''}{rp(v - tot)}</Badge>}</td></tr>;
        })}</tbody></table>
      <div className="row end"><button className="primary" disabled={!Object.keys(val).length} onClick={save}>Simpan</button></div>
      {hist.length > 0 && <><h3>Riwayat</h3><Waktu value={w} onChange={setW} />
        <table><thead><tr><th>Tanggal</th><th className="nl">Cara bayar</th><th>Di kasir</th><th>Di bank</th><th className="mv">Selisih</th></tr></thead>
          <tbody>{hist.filter((h) => dalam(h.tanggal, w)).map((h) => <tr key={h.id}><td>{tgl(h.tanggal)}</td><td>{METODE.find((m) => m.kode === h.metode)?.nama}</td><td>{rp(h.sistem)}</td><td>{rp(h.bank)}</td><td>{h.selisih === 0 ? 'cocok' : rp(h.selisih)}</td></tr>)}</tbody></table></>}
    </>
  );
}

function StockSignals() {
  const opnames = useLiveQuery(() => db.stockOpnames.toArray(), []) || [];
  const purchases = useLiveQuery(() => db.purchases.toArray(), []) || [];
  const batches = useLiveQuery(() => db.stockBatches.toArray(), []) || [];
  const cost: Record<string, number> = {};
  for (const b of [...batches].sort((a, b) => a.createdAt - b.createdAt)) cost[b.productId] = b.hargaBeliPerPcs;
  const sig = stockSignals({ opnames, purchases, batchesCost: cost }, Date.now());
  const grp: [string, string][] = [['ganda', 'Nomor faktur ganda'], ['opname', 'Kurang saat hitung stok'], ['harga', 'Harga beli naik']];
  return (
    <>
      {grp.map(([k, l]) => { const xs = sig.filter((x) => x.jenis === k); return (
        <section key={k} className="card">
          <h3>{l}</h3>
          {!xs.length ? <p className="ok-line">Tidak ada.</p> : <div className="list">{xs.map((x) => <div key={x.kunci} className={'list-i sig ' + x.tone}><b>{x.judul}</b><p className="small">{x.alasan}</p></div>)}</div>}
        </section>); })}
    </>
  );
}
