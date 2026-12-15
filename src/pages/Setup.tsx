import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, store } from '../db';
import { DEFAULT_ROLES } from '../lib/perms';
import { FOOTER_AWAL, JUMLAH_LANGKAH, hapusKaryawan, keLangkah, mulaiDariAwal, pasangAuthenticator, selesaiSetup, simpanApotek, simpanKaryawan, simpanPemilik, simpanStruk, simpanSuper } from '../lib/setup';
import { alamatTotp } from '../lib/totp';
import { Confirm, Modal, useMobile } from '../ui';
import { bersama, kosongkanBersama } from '../sync/bersama';
import { ReceiptView, qrSvg } from './Receipt';

const TANYA = ['Apa nama apoteknya?', 'Buat akun superadmin', 'Pasang authenticator', 'Siapa pemiliknya?', 'Siapa karyawannya?', 'Seperti ini struknya', 'Bagikan username ini'];
const TUGAS: Record<string, string> = { kasir: 'Jualan saja', apoteker: 'Jualan, barang, dan stok' };
const KOSONG = { id: '', username: '', peran: 'kasir' };
/** Jualan pura-pura, hanya untuk melihat bentuk struk. Tidak disimpan. */
const CONTOH = { id: 'contoh', noStruk: 'CONTOH', createdAt: Date.now(), status: 'selesai', items: [{ nama: 'Paracetamol 500 mg', qty: 1, unitNama: 'strip', hargaSatuan: 5000, gross: 5000 }], subtotal: 5000, diskonPromo: 0, diskonMember: 0, diskonManual: 0, total: 5000, metodeBayar: 'tunai', dibayar: 10000, kembali: 5000 };

const Pin = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
  <label>{label}<input className="su-pin" type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} /></label>
);
const Username = ({ value, onChange, fokus, label = 'Username' }: { value: string; onChange: (v: string) => void; fokus?: boolean; label?: string }) => (
  <label>{label}<input autoFocus={fokus} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value.toLowerCase())} /></label>
);

/** Untuk demo: kosongkan semua dan kembali ke persiapan awal. Di demo bersama datanya milik semua orang, jadi perlu PIN pemilik atau superadmin. */
export function ResetData({ onBatal, user }: { onBatal: () => void; user?: any }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!bersama) return (
    <Confirm danger title="Reset data?" text="Akun, barang, stok, dan semua jualan di perangkat ini dihapus dan tidak bisa dikembalikan." yesLabel="Hapus semua" onNo={onBatal}
      onYes={async () => { await mulaiDariAwal(); location.hash = ''; location.reload(); }} />
  );
  const hapus = async () => {
    setBusy(true); setErr('');
    try { await kosongkanBersama(user?.id, pin); location.hash = ''; location.reload(); }
    catch (e: any) { setErr(e.status === 0 ? 'Perlu internet untuk mengosongkan data bersama.' : e.message); setPin(''); setBusy(false); }
  };
  return (
    <Modal title="Kosongkan data untuk semua?" onClose={onBatal}>
      <p>Akun, barang, stok, dan semua jualan dihapus untuk <b>semua orang</b> yang membuka link demo ini, dan tidak bisa dikembalikan.</p>
      <Pin label="Masukkan PIN kamu" value={pin} onChange={setPin} />
      {err && <p className="err">{err}</p>}
      <div className="row end"><button className="ghost" onClick={onBatal}>Batal</button><button className="danger" disabled={pin.length < 6 || busy} onClick={hapus}>Hapus untuk semua</button></div>
    </Modal>
  );
}

/** Pertama kali dibuka: superadmin menyiapkan apoteknya. Tiap langkah langsung tersimpan. */
export function Setup({ settings, onMasuk, onSelesai }: { settings: any; onMasuk: (id: string) => void; onSelesai: () => void }) {
  const users = useLiveQuery(() => db.users.toArray(), []);
  if (!users) return null;
  // Isian tiap langkah dimulai dari yang sudah tersimpan, jadi kembali ke langkah lama tidak mengosongkannya.
  return <Langkah key={settings?.setup?.langkah || 1} n={settings?.setup?.langkah || 1} s={settings || {}} users={users} onMasuk={onMasuk} onSelesai={onSelesai} />;
}

function Langkah({ n, s, users, onMasuk, onSelesai }: { n: number; s: any; users: any[]; onMasuk: (id: string) => void; onSelesai: () => void }) {
  const hp = useMobile();
  const sa = users.find((u) => u.isSuper);
  const pemilik = users.find((u) => u.isOwner && !u.isSuper);
  const karyawan = users.filter((u) => !u.isOwner);
  const aktor = { id: sa?.id, nama: sa?.nama };
  const [akun, setAkun] = useState({ username: sa?.username || 'superadmin', pin: '', ulang: '' });
  const [kode, setKode] = useState('');
  const [apotek, setApotek] = useState({ namaApotek: s.namaApotek || '', alamat: s.alamat || '', telepon: s.telepon || '' });
  const [own, setOwn] = useState(pemilik?.username || '');
  const [k, setK] = useState(KOSONG);
  const [struk, setStruk] = useState({ lebarKertas: s.lebarKertas || 58, footerStruk: s.footerStruk ?? FOOTER_AWAL });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const jalan = async (f: () => Promise<any>) => {
    if (busy) return; setBusy(true); setErr('');
    try { await f(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const diisi = n === 5 && !!k.username.trim();
  const lanjut = () => jalan(async () => {
    if (n === 1) await simpanApotek(apotek);
    if (n === 2) { const u = await simpanSuper(akun); store.set('sessionUser', u.id); onMasuk(u.id); }
    if (n === 3) { try { await pasangAuthenticator(kode); } catch (e) { setKode(''); throw e; } }
    if (n === 4) await simpanPemilik(own, aktor);
    if (n === 5) { if (diisi) { await simpanKaryawan({ ...k, id: k.id || null }, aktor); setK(KOSONG); } else await keLangkah(6); }
    if (n === 6) await simpanStruk(struk);
    if (n === 7) { await selesaiSetup(aktor); onSelesai(); }
  });
  const peranNama = (u: any) => (u.isOwner ? 'Pemilik' : DEFAULT_ROLES.find((r) => r.kode === u.roles?.[0])?.nama || '');
  const alamat = sa?.totp ? alamatTotp(sa.totp, sa.username, s.namaApotek) : '';

  return (
    <div className="login setup-l">
      <header className="sign">
        <div className="sign-t"><span>Langkah {n} dari {JUMLAH_LANGKAH}</span><span className="su-dots" aria-hidden="true">{TANYA.map((_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</span></div>
        <h1>{(n === 1 ? apotek.namaApotek.trim() : s.namaApotek) || 'Apotek baru'}</h1>
        <h2>{TANYA[n - 1]}</h2>
      </header>
      <div className="su-b">
        <form className="etiket su-f" onSubmit={(e) => { e.preventDefault(); lanjut(); }}>
          {n === 1 && <>
            <label>Nama apotek<input autoFocus value={apotek.namaApotek} autoComplete="off" onChange={(e) => setApotek({ ...apotek, namaApotek: e.target.value })} /></label>
            <label>Alamat<input value={apotek.alamat} autoComplete="off" placeholder="boleh kosong" onChange={(e) => setApotek({ ...apotek, alamat: e.target.value })} /></label>
            <label>Telepon<input type="tel" value={apotek.telepon} autoComplete="off" placeholder="boleh kosong" onChange={(e) => setApotek({ ...apotek, telepon: e.target.value })} /></label>
          </>}
          {n === 2 && <>
            <Username fokus value={akun.username} onChange={(username) => setAkun({ ...akun, username })} />
            <div className="su-2p"><Pin label="PIN 6 angka" value={akun.pin} onChange={(pin) => setAkun({ ...akun, pin })} /><Pin label="Ulangi PIN" value={akun.ulang} onChange={(ulang) => setAkun({ ...akun, ulang })} /></div>
          </>}
          {n === 3 && alamat && <>
            <p className="su-h">Scan dengan Google Authenticator atau sejenisnya.</p>
            <div className="su-qr" role="img" aria-label="QR authenticator" dangerouslySetInnerHTML={{ __html: qrSvg(alamat) }} />
            {hp && <a className="btn su-app" href={alamat}>Pasang di HP ini</a>}
            <details className="su-man"><summary>Tidak bisa scan?</summary><p>Ketik kunci ini di aplikasinya:</p><code>{sa.totp.replace(/(.{4})/g, '$1 ').trim()}</code></details>
            <label>6 angka yang muncul di aplikasi<input className="su-pin" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={kode} onChange={(e) => setKode(e.target.value.replace(/\D/g, '').slice(0, 6))} /></label>
          </>}
          {n === 4 && <Username fokus label="Username pemilik" value={own} onChange={setOwn} />}
          {n === 5 && <>
            <Username label="Username karyawan" value={k.username} onChange={(username) => setK({ ...k, username })} />
            <div className="su-2" role="group" aria-label="Tugasnya">{[...DEFAULT_ROLES].reverse().map((r) => <button type="button" key={r.kode} aria-pressed={k.peran === r.kode} className={k.peran === r.kode ? 'act' : ''} onClick={() => setK({ ...k, peran: r.kode })}><b>{r.nama}</b><small>{TUGAS[r.kode]}</small></button>)}</div>
          </>}
          {n === 6 && <>
            <div className="su-2" role="group" aria-label="Lebar kertas">{[[58, 'Kertas kecil'], [80, 'Kertas besar']].map(([mm, t]) => <button type="button" key={mm} aria-pressed={struk.lebarKertas === mm} className={struk.lebarKertas === mm ? 'act' : ''} onClick={() => setStruk({ ...struk, lebarKertas: mm as number })}><b>{t}</b><small>{mm} mm</small></button>)}</div>
            <label>Tulisan paling bawah<input value={struk.footerStruk} autoComplete="off" onChange={(e) => setStruk({ ...struk, footerStruk: e.target.value })} /></label>
          </>}
          {n === 7 && <>
            <ul className="su-bagi">{[pemilik, ...karyawan].filter(Boolean).map((u) => <li key={u.id}><b>{u.username}</b><span>{peranNama(u)}</span></li>)}</ul>
            <p className="su-h">PIN dibuat sendiri saat pertama masuk.</p>
          </>}
          {err && <p className="err" role="alert">{err}</p>}
          <button className="primary su-ok" disabled={busy}>{n === 7 ? 'Selesai' : n !== 5 ? 'Lanjut' : diisi ? (k.id ? 'Simpan perubahan' : 'Tambah karyawan') : karyawan.length ? 'Sudah semua, lanjut' : 'Belum ada karyawan'}</button>
          <div className="su-k">
            {/* Setelah authenticator aktif tidak bisa mundur ke sana lagi: langkah itu terbuka tanpa masuk. */}
            {n !== 1 && n !== 4 && !diisi && <button type="button" className="ghost" onClick={() => jalan(() => keLangkah(n - 1))}>Kembali</button>}
            {diisi && <button type="button" className="ghost" onClick={() => { setK(KOSONG); setErr(''); }}>Batal</button>}
            {k.id && <button type="button" className="ghost danger-t" onClick={() => jalan(async () => { await hapusKaryawan(k.id, aktor); setK(KOSONG); })}>Hapus</button>}
          </div>
        </form>
        {n === 6 && <div className="su-struk"><ReceiptView sale={{ ...CONTOH, kasirNama: karyawan[0]?.nama || pemilik?.nama || '' }} settings={{ ...s, ...struk }} /></div>}
        {n === 5 && karyawan.length > 0 && <div className="cabinet su-org">{karyawan.map((u) => (
          <button key={u.id} className="drawer" aria-label={`Ubah ${u.username}`} onClick={() => { setErr(''); setK({ id: u.id, username: u.username, peran: u.roles[0] }); }}>
            <span className="etiket"><b>{u.username}</b><small>{peranNama(u)}</small></span><i className="knob" aria-hidden="true" />
          </button>))}</div>}
      </div>
      <div className="rest" aria-hidden="true" />
    </div>
  );
}
