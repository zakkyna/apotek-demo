import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, actorOf, Modal, Badge, Empty, RowActions, Waktu } from '../ui';
import { rp, jam, tgl, ymd, addDays } from '../lib/fmt';
import { rentang, batas } from '../lib/rentang';
import { statusLaci, isiLaci, gerakLaci, hitungLaci, mintaHitung, batalMinta, tandaiBiaya, hasilHitung, NAMA_GERAK, type StatusLaci, type GerakLaci } from '../lib/laci';

/** Keadaan laci yang ikut berubah begitu ada jualan, hitungan, atau permintaan hitung. */
export function useLaci(): StatusLaci | undefined {
  const [tik, setTik] = useState(0);
  useEffect(() => { const i = setInterval(() => setTik((x) => x + 1), 60000); return () => clearInterval(i); }, []);
  return useLiveQuery(() => statusLaci(), [tik]);
}
/** Angka yang seharusnya hanya untuk pemilik dan pengawas. Yang menghitung baru melihat hasilnya setelah mengisi. */
const bolehAngka = (user: any, can: (p: string) => boolean) => user.isOwner || can('fraud.view');
const kapan = (t: number) => { const d = ymd(t), j = new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); return `${d === ymd(Date.now()) ? 'hari ini' : d === addDays(Date.now(), -1) ? 'kemarin' : tgl(t)} ${j}`; };
export const teksTerakhir = (m: any) => (m ? `${m.jenis === 'isi' ? 'Diisi' : 'Dihitung'} ${kapan(m.createdAt)}${m.jenis === 'hitung' ? `, ${hasilHitung(m.selisih).replace(/^./, (c) => c.toLowerCase())}` : ''}` : '');
const Hasil = ({ n }: { n: number }) => <Badge tone={n === 0 ? 'green' : n < 0 ? 'red' : 'amber'}>{hasilHitung(n)}</Badge>;

/** Kosong berarti belum diisi; 0 berarti lacinya memang kosong. */
function CashInput({ value, onChange }: { value: number | null; onChange: (n: number | null) => void }) {
  return <input className="uang-in" inputMode="numeric" autoFocus placeholder="Rp" value={value === null ? '' : value.toLocaleString('id-ID')} onChange={(e) => { const t = e.target.value.replace(/\D/g, '').slice(0, 11); onChange(t === '' ? null : Number(t)); }} />;
}

/** Pengingat laci: satu kartu tegas, muncul hanya bila ada yang harus dilakukan. */
export function LaciIngat() {
  const { user, can, toast } = useApp();
  const s = useLaci();
  const [buka, setBuka] = useState<'isi' | 'mendadak' | null>(null);
  const isi = s && (() => {
    if (s.ingat === 'isi') return user.isOwner ? { b: 'Isi uang laci', t: 'Cukup sekali. Setelah ini dihitung sendiri dari jualan tunai.', a: 'Isi sekarang', k: 'isi' as const } : null;
    if (!can('sale.create')) return null;
    if (s.ingat === 'minta') return user.isOwner ? { b: 'Menunggu laci dihitung', t: `Diminta ${kapan(s.minta.createdAt)}`, a: 'Batalkan', k: 'batal' as const } : { b: `${s.minta.userNama} minta uang laci dihitung sekarang`, t: 'Hitung semua uang tunai di laci, lalu ketik jumlahnya.', a: 'Hitung sekarang', k: 'mendadak' as const };
    if (s.ingat === 'kemarin') return { b: 'Uang laci kemarin belum dihitung', t: 'Hitung dulu supaya selisihnya ketahuan.', a: 'Hitung sekarang', k: 'mendadak' as const };
    return null;
  })();
  return <>
    {isi && <section className="laci-ingat" role="alert"><div><b>{isi.b}</b><span>{isi.t}</span></div>
      <button onClick={async () => { if (isi.k === 'batal') { await batalMinta(s!.minta.id, actorOf(user)); toast('Permintaan dibatalkan'); } else setBuka(isi.k); }}>{isi.a}</button></section>}
    {buka === 'isi' && <IsiLaci onClose={() => setBuka(null)} />}
    {buka === 'mendadak' && <HitungLaci tujuan="mendadak" onClose={() => setBuka(null)} />}
  </>;
}

function IsiLaci({ onClose }: { onClose: () => void }) {
  const { user, toast } = useApp();
  const [n, setN] = useState<number | null>(null);
  const save = async (e: React.FormEvent) => { e.preventDefault(); if (n === null) return; try { await isiLaci(n, actorOf(user)); toast('Uang laci tersimpan'); onClose(); } catch (er: any) { toast(er.message, 'err'); } };
  return <Modal title="Isi uang laci" onClose={onClose}><form className="stack-f" onSubmit={save}>
    <label>Uang tunai di laci sekarang<CashInput value={n} onChange={setN} /></label>
    <div className="row end"><button type="button" className="ghost" onClick={onClose}>Nanti</button><button className="primary" disabled={n === null}>Simpan</button></div>
  </form></Modal>;
}

/** Ketik total uang, lalu langsung terlihat pas, kurang, atau lebih. Salah ketik bisa dihitung ulang. onSelesai = dihitung untuk mengakhiri kerja. */
export function HitungLaci({ tujuan, onClose, onSelesai }: { tujuan: 'tutup' | 'mendadak'; onClose: () => void; onSelesai?: () => void }) {
  const { user, toast } = useApp();
  const [n, setN] = useState<number | null>(null);
  const [hasil, setHasil] = useState<any>(null);
  const [ulang, setUlang] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (n === null || busy) return; setBusy(true);
    try { setHasil(await hitungLaci(n, tujuan, actorOf(user), ulang)); } catch (er: any) { toast(er.message, 'err'); }
    setBusy(false);
  };
  // Uangnya pas: keluar sendiri setelah hasilnya sempat terbaca. Ada selisih: ditunggu, siapa tahu salah hitung.
  useEffect(() => { if (!onSelesai || !hasil || hasil.selisih) return; const i = setTimeout(onSelesai, 2500); return () => clearTimeout(i); }, [hasil]);
  const judul = onSelesai ? 'Akhiri kerja' : 'Hitung uang laci';
  if (hasil) return <Modal title={judul} onClose={onClose}>
    <div className={'laci-hasil ' + (hasil.selisih === 0 ? 'pas' : hasil.selisih < 0 ? 'kurang' : 'lebih')} role="status"><b>{hasilHitung(hasil.selisih)}</b><span>Uang di laci {rp(hasil.jumlah)}</span></div>
    <div className="row end">{hasil.selisih !== 0 && <button onClick={() => { setUlang(hasil.id); setHasil(null); setN(null); }}>Hitung ulang</button>}<button className="primary" autoFocus onClick={onSelesai || onClose}>{onSelesai ? 'Keluar' : 'Selesai'}</button></div>
  </Modal>;
  return <Modal title={judul} onClose={onClose}><form className="stack-f" onSubmit={save}>
    <label>{onSelesai ? 'Hitung dulu semua uang tunai di laci' : 'Total uang tunai di laci'}<CashInput value={n} onChange={setN} /></label>
    <div className="row end"><button type="button" className="ghost" onClick={onClose}>Batal</button><button className="primary" disabled={n === null || busy}>Cocokkan</button></div>
  </form></Modal>;
}

function GerakForm({ jenis, onClose }: { jenis: 'tambah' | 'ambil'; onClose: () => void }) {
  const { user, can, approve, toast } = useApp();
  const [n, setN] = useState<number | null>(null);
  const [catatan, setCatatan] = useState('');
  const [biaya, setBiaya] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!n) return;
    const g: GerakLaci = { jenis, jumlah: n, catatan: catatan.trim(), biaya };
    const teks = `${NAMA_GERAK[jenis]} ${rp(n)}${g.catatan ? `. ${g.catatan}` : ''}`;
    const a = await approve('cash.move', teks, `laci|${jenis}|${n}|${g.catatan}`, { laci: g });
    if (!a) return;
    try {
      if (!a.tercatat) await gerakLaci(g, actorOf(user), a.id !== user.id ? actorOf(a) : null);
      toast(`${NAMA_GERAK[jenis]} ${rp(n)} tercatat`); onClose();
    } catch (er: any) { toast(er.message, 'err'); }
  };
  return <Modal title={NAMA_GERAK[jenis]} onClose={onClose}><form className="stack-f" onSubmit={save}>
    <label>Jumlah<CashInput value={n} onChange={setN} /></label>
    <label>Catatan (boleh kosong)<input value={catatan} maxLength={80} placeholder={jenis === 'ambil' ? 'mis. beli plastik' : 'mis. uang receh'} onChange={(e) => setCatatan(e.target.value)} /></label>
    {jenis === 'ambil' && user.isOwner && <label className="check"><input type="checkbox" checked={biaya} onChange={(e) => setBiaya(e.target.checked)} /> Ini biaya toko <small className="muted">(mengurangi untung)</small></label>}
    <div className="row end"><button type="button" className="ghost" onClick={onClose}>Batal</button><button className="primary" disabled={!n}>{can('cash.move') ? 'Simpan' : 'Minta izin'}</button></div>
  </form></Modal>;
}

export function Laci() {
  const { user, can, toast } = useApp();
  const s = useLaci();
  const angka = bolehAngka(user, can);
  const [w, setW] = useState(() => rentang('7'));
  const [a, b] = batas(angka ? w : rentang('hari'));
  const semua = useLiveQuery(() => db.cashMoves.where('createdAt').between(a, b).reverse().toArray(), [a, b]);
  const rows = (semua || []).filter((m) => m.jenis !== 'minta' && (angka || m.userId === user.id));
  const [buka, setBuka] = useState<'tambah' | 'ambil' | 'hitung' | null>(null);
  if (!s) return <p className="pad">Sebentar…</p>;
  const jual = can('sale.create');
  const minta = async () => { try { await mintaHitung(actorOf(user)); toast('Permintaan muncul di layar kasir'); } catch (e: any) { toast(e.message, 'err'); } };
  const biaya = async (m: any) => { try { await tandaiBiaya(m.id, !m.biaya, actorOf(user)); toast(m.biaya ? 'Bukan biaya toko' : 'Dicatat sebagai biaya toko'); } catch (e: any) { toast(e.message, 'err'); } };
  return (
    <div className="page">
      <div className="page-h"><h1>Uang laci</h1></div>
      <LaciIngat />
      {!s.siap && !user.isOwner && <Empty title="Belum dibuka">Pemilik belum mengisi uang laci.</Empty>}
      {s.siap && <>
        {angka && <section className="etiket laci-e"><span>Uang di laci seharusnya</span><b>{rp(s.seharusnya)}</b><small>{teksTerakhir(s.terakhir)}</small></section>}
        {jual && <div className="laci-a">
          <button onClick={() => setBuka('tambah')}>Tambah uang</button>
          <button onClick={() => setBuka('ambil')}>Ambil uang</button>
          {user.isOwner && <button onClick={() => setBuka('hitung')}>Hitung uang laci</button>}
          {user.isOwner && <button disabled={!!s.minta} onClick={minta}>{s.minta ? 'Menunggu dihitung' : 'Minta hitung sekarang'}</button>}
        </div>}
        <h3>{angka ? 'Riwayat' : 'Catatan saya hari ini'}</h3>
        {angka && <Waktu value={w} onChange={setW} />}
        {semua && (!rows.length ? <Empty title="Belum ada" /> : <table><thead><tr><th className="nl">Waktu</th><th className="ti">Kejadian</th><th className="nl">Catatan</th><th>Oleh</th><th>Hasil</th><th className="mv">Jumlah</th>{user.isOwner && <th></th>}</tr></thead>
          <tbody>{rows.map((m) => <tr key={m.id} className={m.diulang ? 'void' : ''}>
            <td>{jam(m.createdAt)}</td>
            <td><b>{m.jenis === 'hitung' && m.tujuan === 'tutup' ? 'Akhiri kerja' : NAMA_GERAK[m.jenis]}</b>{m.biaya && <> <Badge tone="blue">Biaya toko</Badge></>}{m.diulang && <> <Badge>Dihitung ulang</Badge></>}</td>
            <td>{m.catatan}{m.jenis === 'hitung' && angka && m.kasir?.length > 0 && <span className="muted">Pemegang laci: {m.kasir.join(', ')}</span>}</td>
            <td>{m.userNama}{m.disetujuiNama && <small className="muted">, disetujui {m.disetujuiNama}</small>}</td>
            <td>{m.jenis === 'hitung' && !m.diulang ? <Hasil n={m.selisih} /> : null}</td>
            <td className="nw">{m.jenis === 'ambil' ? '−' : m.jenis === 'tambah' ? '+' : ''}{rp(m.jumlah)}</td>
            {user.isOwner && <td>{m.jenis === 'ambil' && <RowActions title={`Ambil uang ${rp(m.jumlah)}`} items={[{ label: m.biaya ? 'Bukan biaya toko' : 'Jadikan biaya toko', onClick: () => biaya(m) }]} />}</td>}
          </tr>)}</tbody></table>)}
      </>}
      {(buka === 'tambah' || buka === 'ambil') && <GerakForm jenis={buka} onClose={() => setBuka(null)} />}
      {buka === 'hitung' && <HitungLaci tujuan="mendadak" onClose={() => setBuka(null)} />}
    </div>
  );
}
