import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put } from '../db';
import { useApp, actorOf, Badge, Empty, Hint, Modal, MoneyInput, Confirm } from '../ui';
import { rp, ymd, jam, tgl, startOfDay, DAY, parseYmd } from '../lib/fmt';
import { METODE, saveOpname, stockOf, logActivity } from '../lib/core';
import { stockSignals } from '../lib/signals';
import { cfg, scoreReport, watchRows, KATEGORI, expectedCash, claimsThisMonth, decideReport } from '../lib/fraud';

export function Watch() {
  const [tab, setTab] = useState<'lapor' | 'cek' | 'stok' | 'kas' | 'cocok'>('lapor');
  const baru = useLiveQuery(() => db.reports.where('status').equals('baru').count(), []) || 0;
  const tabs: [string, string][] = [['lapor', `Laporan pelanggan${baru ? ` (${baru} baru)` : ''}`], ['cek', 'Perlu dicek'], ['stok', 'Stok & pembelian'], ['kas', 'Kas laci'], ['cocok', 'Cocokkan QRIS/EDC']];
  return (
    <div className="page">
      <div className="page-h"><h1>Pengawasan kasir &amp; stok</h1><div className="tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'act' : ''} onClick={() => setTab(k as any)}>{l}</button>)}</div></div>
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
  const reports = useLiveQuery(() => db.reports.orderBy('createdAt').reverse().toArray(), []) || [];
  const sales = useLiveQuery(() => db.sales.toArray(), []) || [];
  if (!reports.length) return <Empty title="Belum ada laporan pelanggan">Laporan dari QR di struk akan muncul di sini. Hanya pemilik yang bisa melihatnya.</Empty>;
  return (
    <>
      <Hint>Laporan hanya terlihat oleh pemilik. Kasir tidak bisa melihat atau menghapusnya. Skor di bawah hanya membantu; keputusan tetap di tangan pemilik.</Hint>
      {reports.map((r) => <ReportCard key={r.id} r={r} sales={sales} reports={reports} c={c} />)}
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
    await decideReport(r, aksi, actorOf(user), extra); setDlg(''); toast('Keputusan tersimpan');
  };
  return (
    <section className="card stack-f report">
      <div className="row wrap" style={{ justifyContent: 'space-between' }}>
        <b>{KATEGORI[r.kategori] || r.kategori}</b><Badge tone={tone}>{st}</Badge>
      </div>
      <p className="small muted">Struk {r.noStruk} · kasir <b>{r.kasirNama}</b> · struk {orig ? jam(orig.createdAt) : '-'} · dilaporkan {jam(r.createdAt)}</p>
      {r.kategori === 'lebih'
        ? <p>Pelanggan menerima <b>{r.qty} {r.unitNama} {r.nama}</b> yang tidak tertulis di struk{r.ed ? `, ED di kemasan ${tgl(r.ed)}` : ''}.</p>
        : <p>Total di struk <b>{rp(r.strukTotal)}</b>, pelanggan bilang membayar <b>{rp(r.bayar)}</b>. Selisih <b>{rp(r.bayar - r.strukTotal)}</b>. Struk dibayar {orig ? METODE.find((m) => m.kode === orig.metodeBayar)?.nama : '-'}.</p>}
      <div className="photos">{r.fotoStruk && <img src={r.fotoStruk} alt="Foto struk dari pelanggan" />}{r.fotoBarang && <img src={r.fotoBarang} alt="Foto barang dari pelanggan" />}{!r.fotoStruk && !r.fotoBarang && <span className="small muted">Tanpa foto (data contoh)</span>}</div>
      {sc && <div className="score">
        <b>{sc.cocok} dari {sc.dari} tanda cocok</b>
        <ul>{sc.signs.map((s, i) => <li key={i} className={s.ok === null ? 'na' : s.ok ? 'yes' : 'no'}>{s.t}</li>)}</ul>
        {!sc.follow && <p className="small">Tidak ada transaksi susulan. Hitung stok {r.nama} sekarang: kalau stok fisik kurang {r.qtyPcs} pcs dari sistem, laporan ini kemungkinan benar.</p>}
      </div>}
      {r.kategori === 'bayar_lebih' && <p className="small">Kasir {r.kasirNama} punya {sameKasir.length} laporan bayar lebih dari {waBeda} nomor WhatsApp berbeda. Banyak nomor berbeda untuk satu kasir lebih patut dicek daripada satu nomor yang sering melapor.</p>}
      <p className="small">WhatsApp {r.wa}: {waCount} laporan bulan ini{c.batasLaporWA !== null && waCount >= c.batasLaporWA ? <> <Badge tone="red">Sering melapor</Badge></> : ''}{c.batasLaporWA === null ? ' (batas "sering melapor" belum diatur)' : ''}</p>
      {r.status === 'baru' ? <div className="row wrap">
        {r.kategori === 'lebih' && <button className="primary" disabled={c.voucherNilai === null} onClick={() => setDlg('voucher')}>{c.voucherNilai === null ? 'Beri voucher (atur nilainya di Pengaturan)' : `Beri voucher ${rp(c.voucherNilai)}`}</button>}
        {r.kategori === 'lebih' && <button onClick={() => setDlg('hitung')}>Hitung stok {r.nama.split(' ')[0]} sekarang</button>}
        {r.kategori === 'bayar_lebih' && <button className="primary" onClick={() => setDlg('kembali')}>Kembalikan selisih</button>}
        <button className="ghost" onClick={() => setDlg('tolak')}>Tolak</button>
      </div> : <p className="small muted">Diputuskan {r.diputuskanOleh} {r.diputuskanAt ? jam(r.diputuskanAt) : ''}{r.voucherKode ? ` · voucher ${r.voucherKode} senilai ${rp(r.voucherNilai)}` : ''}{r.jumlahKembali ? ` · dikembalikan ${rp(r.jumlahKembali)}` : ''}{r.catatan ? ` · ${r.catatan}` : ''}</p>}
      {dlg === 'voucher' && <Confirm title="Beri voucher?" text={`Voucher ${rp(c.voucherNilai)} untuk WhatsApp ${r.wa}. Kode voucher dibuat otomatis; kirim kodenya ke pelanggan.`} onNo={() => setDlg('')} onYes={() => decide('voucher', { nilai: c.voucherNilai })} yesLabel="Beri voucher" />}
      {dlg === 'tolak' && <Confirm title="Tolak laporan?" text="Tulis alasannya supaya tercatat." needReason onNo={() => setDlg('')} onYes={(a) => decide('tolak', { catatan: a })} yesLabel="Tolak laporan" />}
      {dlg === 'kembali' && <ReturnDiff r={r} onClose={() => setDlg('')} onOk={(n) => decide('kembali', { nilai: n })} />}
      {dlg === 'hitung' && <QuickCount r={r} onClose={() => setDlg('')} />}
    </section>
  );
}

function ReturnDiff({ r, onOk, onClose }: { r: any; onOk: (n: number) => void; onClose: () => void }) {
  const [n, setN] = useState(r.bayar - r.strukTotal);
  return (
    <Modal title="Kembalikan selisih" onClose={onClose}>
      <p>Uang yang dikembalikan ke pelanggan (WhatsApp {r.wa}). Tidak ada voucher bonus untuk laporan jenis ini.</p>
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
      <p>Hitung jumlah {r.nama} di rak dan gudang sekarang, dalam pcs.</p>
      <label>Jumlah fisik (pcs)<input inputMode="numeric" autoFocus value={f ?? ''} onChange={(e) => setF(e.target.value === '' ? null : Number(e.target.value.replace(/\D/g, '')) || 0)} /></label>
      {sel !== null && <p className={sel === -r.qtyPcs ? 'warn' : ''}>Menurut sistem {sistem} pcs. Selisih {sel > 0 ? '+' : ''}{sel} pcs. Pelanggan melaporkan {r.qtyPcs} pcs lebih.{sel === -r.qtyPcs ? ' Selisihnya sama dengan laporan.' : ''}</p>}
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button>
        <button className="primary" disabled={f === null} onClick={async () => { await saveOpname([{ productId: r.productId, nama: r.nama, fisikPcs: f! }], `Hitung kilat untuk laporan struk ${r.noStruk}`, actorOf(user)); await logActivity(actorOf(user), 'Hitung kilat laporan pelanggan', `${r.noStruk} · selisih ${sel}`); toast('Hasil hitung disimpan ke Hitung stok'); onClose(); }}>Simpan ke Hitung stok</button></div>
    </Modal>
  );
}

type Range = 'hari' | '7' | 'bulan';
function range(r: Range) {
  const t0 = startOfDay(Date.now()), end = t0 + DAY;
  if (r === 'hari') return [t0, end];
  if (r === '7') return [t0 - 6 * DAY, end];
  return [parseYmd(ymd(t0).slice(0, 8) + '01'), end];
}
const pct = (x: number) => `${Math.round(x * 100)}%`;

function WatchList() {
  const { settings } = useApp();
  const c = cfg(settings);
  const [r, setR] = useState<Range>('7');
  const [from, to] = range(r);
  const data = useLiveQuery(async () => ({
    sales: await db.sales.where('createdAt').between(from, to).toArray(),
    logs: await db.activityLogs.where('createdAt').between(from, to).toArray(),
    shifts: await db.shifts.toArray(), reports: await db.reports.toArray(), promos: await db.promos.toArray(), users: await db.users.toArray(),
  }), [from, to]);
  const rows = data ? watchRows(from, to, data, c) : [];
  return (
    <>
      <div className="tabs">{([['hari', 'Hari ini'], ['7', '7 hari'], ['bulan', 'Bulan ini']] as const).map(([k, l]) => <button key={k} className={r === k ? 'act' : ''} onClick={() => setR(k)}>{l}</button>)}</div>
      <Hint>Angka ini bukan bukti, hanya petunjuk kasir mana yang perlu diperhatikan. Batasnya belum ditentukan, jadi semua angka ditampilkan apa adanya untuk dibandingkan antar kasir.</Hint>
      {!rows.length ? <Empty title="Belum ada transaksi di rentang ini" /> : <div className="tbl-wrap"><table>
        <thead><tr><th>Kasir</th><th>Transaksi</th><th>Porsi jualan promo</th><th>Susulan kecil</th><th>Isi semua promo</th><th>Hapus atau kurangi barang</th><th>Void</th><th>Tanpa struk</th><th>Selisih tutup kas</th><th>Laporan pelanggan</th></tr></thead>
        <tbody>{rows.map((x) => <tr key={x.kasirId}>
          <td><b>{x.nama}</b></td><td>{x.transaksi}</td>
          <td>{pct(x.porsiPromo)}{x.porsiLain !== null && <small className="muted"> (kasir lain {pct(x.porsiLain)})</small>}</td>
          <td>{x.susulan === null ? <small className="muted">atur batas menit di Pengaturan</small> : x.susulan}</td>
          <td>{x.allPromo}</td><td>{x.hapus}</td><td>{x.void}</td><td>{x.tanpaStruk}</td>
          <td>{x.shiftTutup ? <>{x.selisihKas === 0 ? 'cocok' : rp(x.selisihKas)}<small className="muted"> ({x.shiftSelisih} dari {x.shiftTutup} shift selisih)</small></> : <small className="muted">belum ada shift ditutup</small>}</td>
          <td>{x.laporan}{x.laporan > 0 && <small className="muted"> dari {x.waBeda} nomor</small>}</td>
        </tr>)}</tbody></table></div>}
      <dl className="explain small">
        <dt>Porsi jualan promo</dt><dd>Berapa persen transaksi kasir ini yang berisi barang promo khusus produk, dibanding rata-rata kasir lain. Jauh lebih tinggi patut dicek.</dd>
        <dt>Susulan kecil</dt><dd>Transaksi tunai tanpa member berisi satu macam barang, dibuat kasir yang sama tidak lama setelah transaksi sebelumnya{c.menitSusulan !== null ? ` (dalam ${c.menitSusulan} menit)` : ''}.</dd>
        <dt>Isi semua promo</dt><dd>Keranjang yang semua barangnya barang promo khusus produk.</dd>
        <dt>Tanpa struk</dt><dd>Transaksi yang ditutup tanpa struk tercetak, misalnya karena kertas habis.</dd>
      </dl>
    </>
  );
}

function Shifts() {
  const shifts = useLiveQuery(() => db.shifts.orderBy('mulaiAt').reverse().toArray(), []) || [];
  const exp = useLiveQuery(async () => Object.fromEntries(await Promise.all(shifts.filter((s) => s.status === 'buka').map(async (s) => [s.id, await expectedCash(s)]))), [shifts]) || {};
  if (!shifts.length) return <Empty title="Belum ada shift">Kasir membuka shift di halaman Kasir dengan menghitung uang di laci.</Empty>;
  return (
    <>
      <Hint>Kasir menutup shift dengan menghitung uang tanpa melihat angka sistem. Uang seharusnya = modal awal + jualan tunai kasir itu di jam shift − retur tunai yang ia layani.</Hint>
      <table><thead><tr><th>Kasir</th><th>Mulai</th><th>Tutup</th><th>Modal awal</th><th>Dihitung kasir</th><th>Seharusnya</th><th>Selisih</th></tr></thead>
        <tbody>{shifts.map((s) => <tr key={s.id}>
          <td><b>{s.kasirNama}</b></td><td>{jam(s.mulaiAt)}</td><td>{s.status === 'tutup' ? jam(s.tutupAt) : <Badge tone="blue">Masih buka</Badge>}</td>
          <td>{rp(s.modalAwal)}</td><td>{s.status === 'tutup' ? rp(s.hitung) : '-'}</td>
          <td>{s.status === 'tutup' ? rp(s.seharusnya) : exp[s.id] !== undefined ? <>{rp(exp[s.id])} <small className="muted">sejauh ini</small></> : '…'}</td>
          <td>{s.status === 'tutup' ? (s.selisih === 0 ? <Badge tone="green">Cocok</Badge> : <Badge tone={s.selisih < 0 ? 'red' : 'amber'}>{s.selisih > 0 ? '+' : ''}{rp(s.selisih)}</Badge>) : '-'}</td>
        </tr>)}</tbody></table>
    </>
  );
}

function Reconcile() {
  const { user, toast } = useApp();
  const [d, setD] = useState(ymd(Date.now()));
  const [val, setVal] = useState<Record<string, number>>({});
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
    setVal({}); toast('Hasil pencocokan tersimpan');
  };
  return (
    <>
      <Hint>Isi total dari mutasi rekening atau laporan mesin EDC untuk tanggal yang sama. Selisih berarti ada transaksi yang tidak tercatat atau salah cara bayar.</Hint>
      <label style={{ maxWidth: 240 }}>Tanggal<input type="date" value={d} onChange={(e) => { setD(e.target.value); setVal({}); }} /></label>
      <table><thead><tr><th>Cara bayar</th><th>Menurut sistem</th><th>Dari bank atau EDC</th><th>Selisih</th></tr></thead>
        <tbody>{ms.map((m) => {
          const tot = sys(m.kode).reduce((a, s) => a + s.total, 0);
          const v = val[m.kode] ?? saved(m.kode)?.bank;
          return <tr key={m.kode}><td><b>{m.nama}</b></td><td>{rp(tot)} <small className="muted">{sys(m.kode).length} transaksi</small></td>
            <td><MoneyInput value={v || 0} onChange={(n) => setVal({ ...val, [m.kode]: n })} placeholder="0" aria-label={`Total ${m.nama} dari bank`} /></td>
            <td>{v === undefined ? '-' : v - tot === 0 ? <Badge tone="green">Cocok</Badge> : <Badge tone="red">{v - tot > 0 ? '+' : ''}{rp(v - tot)}</Badge>}</td></tr>;
        })}</tbody></table>
      <div className="row end"><button className="primary" disabled={!Object.keys(val).length} onClick={save}>Simpan pencocokan</button></div>
      {hist.length > 0 && <><h3>Riwayat pencocokan</h3>
        <table><thead><tr><th>Tanggal</th><th>Cara bayar</th><th>Sistem</th><th>Bank atau EDC</th><th>Selisih</th></tr></thead>
          <tbody>{hist.map((h) => <tr key={h.id}><td>{tgl(h.tanggal)}</td><td>{METODE.find((m) => m.kode === h.metode)?.nama}</td><td>{rp(h.sistem)}</td><td>{rp(h.bank)}</td><td>{h.selisih === 0 ? 'cocok' : rp(h.selisih)}</td></tr>)}</tbody></table></>}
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
      <Hint>Tanda di bawah dihitung dari hitung stok dan faktur distributor. Setiap tanda menyebut alasannya. Tanda bukan tuduhan: harga distributor memang bisa naik, dan selisih bisa karena salah hitung. Pakai untuk memilih apa yang perlu dicek dulu.</Hint>
      {grp.map(([k, l]) => { const xs = sig.filter((x) => x.jenis === k); return (
        <section key={k} className="card">
          <h3>{l}</h3>
          {!xs.length ? <p className="ok-line">Tidak ada.</p> : <div className="list">{xs.map((x) => <div key={x.kunci} className={'list-i sig ' + x.tone}><b>{x.judul}</b><p className="small">{x.alasan}</p></div>)}</div>}
        </section>); })}
    </>
  );
}
