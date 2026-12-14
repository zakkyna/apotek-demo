import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, store } from '../db';
import { DEFAULT_ROLES } from '../lib/perms';
import { FOOTER_AWAL, JUMLAH_LANGKAH, hapusKaryawan, keLangkah, mulaiDariAwal, selesaiSetup, simpanApotek, simpanKaryawan, simpanLaci, simpanPemilik } from '../lib/setup';
import { Confirm, MoneyInput } from '../ui';
import { ReceiptView } from './Receipt';

const TANYA = ['Siapa pemiliknya?', 'Apa nama apoteknya?', 'Siapa yang bekerja di sini?', 'Berapa uang di laci sekarang?', 'Seperti ini struknya'];
const TUGAS: Record<string, string> = { kasir: 'Jualan saja', apoteker: 'Jualan, barang, dan stok' };
const KOSONG = { id: '', nama: '', pin: '', peran: 'kasir' };
/** Jualan pura-pura, hanya untuk melihat bentuk struk. Tidak disimpan. */
const CONTOH = { id: 'contoh', noStruk: 'CONTOH', createdAt: Date.now(), status: 'selesai', items: [{ nama: 'Paracetamol 500 mg', qty: 1, unitNama: 'strip', hargaSatuan: 5000, gross: 5000 }], subtotal: 5000, diskonPromo: 0, diskonMember: 0, diskonManual: 0, total: 5000, metodeBayar: 'tunai', dibayar: 10000, kembali: 5000 };

const Pin = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <label>PIN 4 angka<input className="su-pin" inputMode="numeric" autoComplete="off" maxLength={4} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>
);

/** Untuk demo: kosongkan semua dan kembali ke persiapan awal. */
export const ResetData = ({ onBatal }: { onBatal: () => void }) => (
  <Confirm danger title="Reset data?" text="Akun, barang, stok, dan semua jualan di perangkat ini dihapus dan tidak bisa dikembalikan." yesLabel="Hapus semua" onNo={onBatal}
    onYes={async () => { await mulaiDariAwal(); location.hash = ''; location.reload(); }} />
);

/** Pertama kali dibuka: pemilik menyiapkan apoteknya sendiri. Tiap langkah langsung tersimpan. */
export function Setup({ settings, onSelesai }: { settings: any; onSelesai: (id: string) => void }) {
  const users = useLiveQuery(() => db.users.filter((u) => !u.isSuper).toArray(), []);
  if (!users) return null;
  // Isian tiap langkah dimulai dari yang sudah tersimpan, jadi kembali ke langkah lama tidak mengosongkannya.
  return <Langkah key={settings?.setup?.langkah || 1} n={settings?.setup?.langkah || 1} s={settings || {}} users={users} onSelesai={onSelesai} />;
}

function Langkah({ n, s, users, onSelesai }: { n: number; s: any; users: any[]; onSelesai: (id: string) => void }) {
  const pemilik = users.find((u) => u.isOwner);
  const karyawan = users.filter((u) => !u.isOwner);
  const aktor = { id: pemilik?.id, nama: pemilik?.nama };
  const [akun, setAkun] = useState({ nama: pemilik?.nama || '', pin: pemilik?.pin || '' });
  const [apotek, setApotek] = useState({ namaApotek: s.namaApotek || '', alamat: s.alamat || '', telepon: s.telepon || '' });
  const [k, setK] = useState(KOSONG);
  const [uang, setUang] = useState<number>(s.setup?.laci || 0);
  const [struk, setStruk] = useState({ lebarKertas: s.lebarKertas || 58, footerStruk: s.footerStruk ?? FOOTER_AWAL });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const jalan = async (f: () => Promise<any>) => {
    if (busy) return; setBusy(true); setErr('');
    try { await f(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const diisi = !!(k.nama.trim() || k.pin);
  const tambah = async () => { await simpanKaryawan({ ...k, id: k.id || null }, aktor); setK(KOSONG); };
  const lanjut = () => jalan(async () => {
    if (n === 1) { const u = await simpanPemilik(akun); store.set('sessionUser', u.id); }
    if (n === 2) await simpanApotek(apotek);
    if (n === 3) { if (diisi) await tambah(); else await keLangkah(4); }
    if (n === 4) { if (!uang) throw new Error('Isi jumlahnya, atau pilih Laci kosong'); await simpanLaci(uang); }
    if (n === 5) { await selesaiSetup(struk, aktor); onSelesai(pemilik.id); }
  });
  const peranNama = (u: any) => DEFAULT_ROLES.find((r) => r.kode === u.roles?.[0])?.nama || '';

  return (
    <div className="login setup-l">
      <header className="sign">
        <div className="sign-t"><span>Langkah {n} dari {JUMLAH_LANGKAH}</span><span className="su-dots" aria-hidden="true">{TANYA.map((_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</span></div>
        <h1>{(n === 2 ? apotek.namaApotek.trim() : s.namaApotek) || 'Apotek Anda'}</h1>
        <h2>{TANYA[n - 1]}</h2>
      </header>
      <div className="su-b">
        <form className="etiket su-f" onSubmit={(e) => { e.preventDefault(); lanjut(); }}>
          {n === 1 && <>
            <label>Nama Anda<input autoFocus value={akun.nama} autoComplete="off" onChange={(e) => setAkun({ ...akun, nama: e.target.value })} /></label>
            <Pin value={akun.pin} onChange={(pin) => setAkun({ ...akun, pin })} />
            <p className="muted su-h">PIN dipakai setiap kali masuk. Jangan sampai lupa.</p>
          </>}
          {n === 2 && <>
            <label>Nama apotek<input autoFocus value={apotek.namaApotek} autoComplete="off" onChange={(e) => setApotek({ ...apotek, namaApotek: e.target.value })} /></label>
            <label>Alamat<input value={apotek.alamat} autoComplete="off" placeholder="boleh kosong" onChange={(e) => setApotek({ ...apotek, alamat: e.target.value })} /></label>
            <label>Telepon<input type="tel" value={apotek.telepon} autoComplete="off" placeholder="boleh kosong" onChange={(e) => setApotek({ ...apotek, telepon: e.target.value })} /></label>
          </>}
          {n === 3 && <>
            <label>Nama karyawan<input value={k.nama} autoComplete="off" onChange={(e) => setK({ ...k, nama: e.target.value })} /></label>
            <Pin value={k.pin} onChange={(pin) => setK({ ...k, pin })} />
            <div className="su-2" role="group" aria-label="Tugasnya">{[...DEFAULT_ROLES].reverse().map((r) => <button type="button" key={r.kode} aria-pressed={k.peran === r.kode} className={k.peran === r.kode ? 'act' : ''} onClick={() => setK({ ...k, peran: r.kode })}><b>{r.nama}</b><small>{TUGAS[r.kode]}</small></button>)}</div>
          </>}
          {n === 4 && <>
            <label>Uang tunai di laci<MoneyInput autoFocus className="su-uang" placeholder="Rp" value={uang} onChange={setUang} /></label>
            <div className="su-2"><button type="button" onClick={() => jalan(() => simpanLaci(0))}>Laci kosong</button><button type="button" onClick={() => jalan(() => simpanLaci(null))}>Isi nanti</button></div>
          </>}
          {n === 5 && <>
            <div className="su-2" role="group" aria-label="Lebar kertas">{[[58, 'Kertas kecil'], [80, 'Kertas besar']].map(([mm, t]) => <button type="button" key={mm} aria-pressed={struk.lebarKertas === mm} className={struk.lebarKertas === mm ? 'act' : ''} onClick={() => setStruk({ ...struk, lebarKertas: mm as number })}><b>{t}</b><small>{mm} mm</small></button>)}</div>
            <label>Tulisan paling bawah<input value={struk.footerStruk} autoComplete="off" onChange={(e) => setStruk({ ...struk, footerStruk: e.target.value })} /></label>
          </>}
          {err && <p className="err" role="alert">{err}</p>}
          <button className="primary su-ok" disabled={busy}>{n === 5 ? 'Selesai' : n !== 3 ? 'Lanjut' : diisi ? (k.id ? 'Simpan perubahan' : 'Tambah karyawan') : karyawan.length ? 'Sudah semua, lanjut' : 'Saya kerja sendiri'}</button>
          <div className="su-k">
            {n > 1 && !diisi && <button type="button" className="ghost" onClick={() => jalan(() => keLangkah(n - 1))}>Kembali</button>}
            {diisi && <button type="button" className="ghost" onClick={() => { setK(KOSONG); setErr(''); }}>Batal</button>}
            {k.id && <button type="button" className="ghost danger-t" onClick={() => jalan(async () => { await hapusKaryawan(k.id, aktor); setK(KOSONG); })}>Hapus</button>}
          </div>
        </form>
        {n === 5 && <div className="su-struk"><ReceiptView sale={{ ...CONTOH, kasirNama: pemilik?.nama || '' }} settings={{ ...s, ...struk }} /></div>}
        {n === 3 && karyawan.length > 0 && <div className="cabinet su-org">{karyawan.map((u) => (
          <button key={u.id} className="drawer" aria-label={`Ubah ${u.nama}`} onClick={() => { setErr(''); setK({ id: u.id, nama: u.nama, pin: u.pin, peran: u.roles[0] }); }}>
            <span className="etiket"><b>{u.nama}</b><small>{peranNama(u)}</small></span><i className="knob" aria-hidden="true" />
          </button>))}</div>}
      </div>
      <div className="rest" aria-hidden="true" />
    </div>
  );
}
