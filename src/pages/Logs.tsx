import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { Empty, useApp, Tabs, Period } from '../ui';
import { tgl, jam, ymd, rp, startOfDay, DAY } from '../lib/fmt';

const fmtV = (v: any) => (v === null || v === undefined || v === '' ? '–' : /^\d+(\.\d+)?$/.test(String(v)) && Number(v) >= 1000 ? Number(v).toLocaleString('id-ID') : String(v));

const FIELD: Record<string, string> = { hargaJual: 'Harga jual', isiPcs: 'Isi (pcs)', barcode: 'Barcode', nama: 'Nama', sku: 'Kode barang', golongan: 'Golongan', minStok: 'Batas stok minimum', aktif: 'Masih dijual', dibuat: 'Ditambahkan', dihapus: 'Dihapus', persen: 'Diskon (%)', diskonPersen: 'Diskon (%)', peran: 'Peran', PIN: 'PIN', komponen: 'Obat bahan', biayaRacik: 'Ongkos racik', nilai: 'Besar promo', mulai: 'Mulai', selesai: 'Sampai', bolehGabungMember: 'Boleh digabung diskon member', butuhIzin: 'Perlu persetujuan', tipe: 'Jenis member', 'diskon %': 'Diskon (%)' };

export function Changes() {
  const all = useLiveQuery(() => db.changeLogs.orderBy('createdAt').reverse().toArray(), []) || [];
  const [ent, setEnt] = useState('');
  const [q, setQ] = useState('');
  const ents = [...new Set(all.map((c) => c.entitas))];
  const rows = all.filter((c) => (!ent || c.entitas === ent) && (!q || (c.label + c.field).toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="page">
      <div className="page-h"><h1>Perubahan harga &amp; data</h1></div>
      <div className="row wrap"><select value={ent} onChange={(e) => setEnt(e.target.value)}><option value="">Semua jenis</option>{ents.map((e) => <option key={e}>{e}</option>)}</select><input className="search grow" placeholder="Cari nama barang" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {!rows.length ? <Empty title="Belum ada perubahan">Perubahan harga atau data barang akan muncul di sini.</Empty> : <div className="scroll"><table>
        <thead><tr><th className="nl">Waktu</th><th className="hm">Jenis</th><th className="ti">Barang / data</th><th className="nl">Yang diubah</th><th>Sebelumnya</th><th className="mv">Menjadi</th><th>Oleh</th></tr></thead>
        <tbody>{rows.slice(0, 300).map((c) => <tr key={c.id}><td>{jam(c.createdAt)}</td><td>{c.entitas}</td><td>{c.label}</td><td>{FIELD[c.field] || c.field}</td><td className="muted">{fmtV(c.nilaiLama)}</td><td><b>{fmtV(c.nilaiBaru)}</b></td><td>{c.userNama}</td></tr>)}</tbody>
      </table></div>}
    </div>
  );
}

const PRICE_FIELDS = new Set(['hargaJual', 'hargaBeli', 'nilai', 'biayaRacik', 'jumlah']);
const isMoneyField = (f?: string) => !!f && PRICE_FIELDS.has(f) && f !== 'jumlah';
const fmtC = (c: any, v: any) => (v === null || v === undefined || v === '' ? '–' : isMoneyField(c.field) && !isNaN(Number(v)) ? rp(Number(v)) : fmtV(v));
FIELD.hargaBeli = 'Harga beli';
FIELD.jumlah = 'Jumlah';

/** Daftar "sebelum → sesudah" yang tersimpan bersama satu baris aktivitas. */
export function ChangeList({ list }: { list?: any[] }) {
  if (!list?.length) return null;
  return <ul className="chg">{list.map((c, i) => <li key={i}><span className="chg-l">{c.field ? `${c.label} · ${FIELD[c.field] || c.field}` : c.label}</span> <s>{fmtC(c, c.lama)}</s> <b>{fmtC(c, c.baru)}</b></li>)}</ul>;
}

const RANGES = [['hari', 'Hari ini'], ['7', '7 hari'], ['bulan', 'Bulan ini'], ['semua', 'Semua']] as const;
function rangeFrom(r: string) {
  const t0 = startOfDay(Date.now());
  if (r === 'hari') return t0;
  if (r === '7') return t0 - 6 * DAY;
  if (r === 'bulan') { const d = new Date(t0); d.setDate(1); return d.getTime(); }
  return 0;
}
/** Aktivitas yang biasanya dilihat pemilik saat memeriksa satu akun. */
const KEY_ACTS = ['Masuk', 'Penjualan', 'Hapus barang di belanjaan', 'Cek harga', 'Void transaksi', 'Retur penjualan', 'Transaksi tanpa struk', 'Ubah harga jual', 'Persetujuan'];

/** Nama aktivitas yang tersimpan ditulis ulang dengan kata sehari-hari saat ditampilkan. */
const AKSI: Record<string, string> = { 'Void transaksi': 'Batalkan transaksi', 'Retur penjualan': 'Barang dikembalikan', 'Stock opname': 'Hitung stok', 'Input faktur PBF': 'Terima barang', 'Input faktur PBF (nomor ganda)': 'Terima barang (faktur ganda)', 'Bayar utang PBF': 'Bayar utang distributor', 'Void produksi racikan': 'Batalkan racikan', 'Produksi racikan': 'Buat racikan', 'Rencana retur ke PBF': 'Kembalikan ke distributor', 'Cocokkan QRIS/EDC': 'Cocokkan dengan bank', 'Cetak struk (browser)': 'Cetak struk', 'Hitung kilat laporan pelanggan': 'Hitung stok dari laporan' };
const aksiTeks = (a: string) => AKSI[a] || a;

export function Activity() {
  const { page } = useApp();
  const preUser = page?.split('/')[1] || '';
  const all = useLiveQuery(() => db.activityLogs.orderBy('createdAt').reverse().toArray(), []) || [];
  const users = useLiveQuery(() => db.users.toArray(), []) || [];
  const [tab, setTab] = useState(preUser ? 'semua' : 'akun');
  const [u, setU] = useState(preUser);
  const [d, setD] = useState('');
  const [aksi, setAksi] = useState('');
  const [q, setQ] = useState('');
  const [range, setRange] = useState('7');
  useEffect(() => { if (preUser) { setU(preUser); setTab('semua'); } }, [preUser]);
  const acts = [...new Set(all.map((a) => a.aksi))].sort();
  const rows = all.filter((a) => (!u || a.userId === u) && (!d || ymd(a.createdAt) === d) && (!aksi || a.aksi === aksi) && (!q || (a.aksi + ' ' + a.detail + ' ' + JSON.stringify(a.perubahan || '')).toLowerCase().includes(q.toLowerCase())));
  const from = rangeFrom(range);
  const inRange = all.filter((a) => a.createdAt >= from);
  const who = users.find((x) => x.id === u);
  return (
    <div className="page">
      <div className="page-h"><h1>Aktivitas karyawan</h1></div>
      <Tabs items={[['akun', 'Per akun'], ['semua', 'Semua catatan']]} value={tab} onChange={setTab} />
      {tab === 'akun' ? <>
        <div className="range-bar"><Period items={RANGES} value={range} onChange={setRange} /></div>
        <div className="acc-grid">{users.map((x) => {
          const mine = inRange.filter((a) => a.userId === x.id);
          const cnt = (n: string) => mine.filter((a) => a.aksi === n).length;
          const last = all.find((a) => a.userId === x.id);
          return <section key={x.id} className="card acc">
            <div className="row"><b className="grow">{x.nama}</b><span className="muted small">{mine.length} catatan</span></div>
            <p className="muted small">{last ? `Terakhir: ${aksiTeks(last.aksi)}, ${jam(last.createdAt)}` : 'Belum ada aktivitas'}</p>
            <dl className="acc-kv">{KEY_ACTS.map((k) => { const n = cnt(k); return n ? <React.Fragment key={k}><dt>{aksiTeks(k)}</dt><dd>{n}</dd></React.Fragment> : null; })}</dl>
            {!KEY_ACTS.some((k) => cnt(k)) && <p className="muted small">Belum ada aktivitas.</p>}
            <button className="ghost" onClick={() => { setU(x.id); setD(''); setAksi(''); setQ(''); setTab('semua'); }}>Lihat semua catatan {x.nama.split(' ')[0]}</button>
          </section>;
        })}</div>
      </> : <>
        <div className="row wrap filters">
          <select value={u} onChange={(e) => setU(e.target.value)}><option value="">Semua akun</option>{users.map((x) => <option key={x.id} value={x.id}>{x.nama}</option>)}</select>
          <select value={aksi} onChange={(e) => setAksi(e.target.value)}><option value="">Semua aktivitas</option>{acts.map((x) => <option key={x} value={x}>{aksiTeks(x)}</option>)}</select>
          <input type="date" value={d} onChange={(e) => setD(e.target.value)} />
          <input className="search grow" placeholder="Cari nama barang, nomor struk, alasan" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {who && <p>{who.nama} <button className="link" onClick={() => setU('')}>Tampilkan semua akun</button></p>}
        {!rows.length ? <Empty title="Tidak ada aktivitas" /> : <div className="scroll"><table className="log-tbl">
          <thead><tr><th className="nl">Waktu</th><th className="nl">Akun</th><th className="ti">Aktivitas</th><th className="nl">Keterangan</th><th>Perangkat</th></tr></thead>
          <tbody>{rows.slice(0, 300).map((a) => <tr key={a.id}><td>{jam(a.createdAt)}</td><td>{a.userNama}{a.disetujuiNama ? <div className="muted small">disetujui {a.disetujuiNama}</div> : null}</td><td>{aksiTeks(a.aksi)}</td><td className="small">{a.detail}<ChangeList list={a.perubahan} /></td><td className="muted small">{a.deviceId || '–'}</td></tr>)}</tbody>
        </table></div>}
        {rows.length > 300 && <p className="muted small">Menampilkan 300 terbaru.</p>}
      </>}
    </div>
  );
}
