import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deviceCode } from '../db';
import { logActivity } from '../lib/core';
import { buatPin, cariAkun, cekPinBaru, cobaKode, cobaPin, rapi } from '../lib/masuk';
import { APP_MODE } from '../platform/host';
import { ResetData } from './Setup';
import { bersama } from '../sync/bersama';

type Tahap = 'nama' | 'pin' | 'baru' | 'ulang' | 'kode';
const JUDUL: Record<Tahap, string> = { nama: 'Masuk', pin: 'Masukkan PIN', baru: 'Buat PIN baru', ulang: 'Ketik sekali lagi', kode: 'Kode authenticator' };
const KET: Record<Exclude<Tahap, 'nama'>, string> = { pin: 'Akun', baru: '6 angka untuk akun', ulang: 'PIN yang sama untuk akun', kode: '6 angka untuk akun' };

/** Username dulu, lalu PIN. Daftar akun sengaja tidak ditampilkan. Yang belum punya PIN langsung membuatnya di sini. */
export function Login({ onLogin, online }: { onLogin: (id: string) => void; online: boolean }) {
  const settings: any = useLiveQuery(() => db.settings.get('main'), []);
  const [tahap, setTahap] = useState<Tahap>('nama');
  const [username, setUsername] = useState('');
  const [angka, setAngka] = useState('');
  const [baru, setBaru] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState(false);

  const pindah = (t: Tahap, e = '') => { setTahap(t); setAngka(''); setErr(e); };
  const masuk = async (u: any) => {
    await logActivity({ id: u.id, nama: u.nama }, 'Masuk', `Perangkat ${deviceCode()} · ${online ? 'online' : 'offline'}`);
    onLogin(u.id);
  };
  const lanjutNama = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rapi(username)) return setErr('Isi username');
    const u = await cariAkun(username);
    if (settings?.setup && !u?.isSuper) return setErr('Apotek ini belum selesai disiapkan');
    pindah(u && !u.pin ? 'baru' : 'pin');
  };
  const isi = async (p: string) => {
    if (busy) return;
    setAngka(p); setErr('');
    if (p.length < 6) return;
    setBusy(true);
    try {
      if (tahap === 'pin') { const u = await cobaPin(username, p); if (u.totpAktif) pindah('kode'); else await masuk(u); }
      if (tahap === 'kode') await masuk(await cobaKode(username, p));
      if (tahap === 'baru') { cekPinBaru(p); setBaru(p); pindah('ulang'); }
      if (tahap === 'ulang') { if (p !== baru) pindah('baru', 'Tidak sama. Buat lagi.'); else await masuk(await buatPin((await cariAkun(username))!.id, p)); }
    } catch (x: any) { setAngka(''); setErr(x.message); } finally { setBusy(false); }
  };

  return (
    <div className={'login' + (tahap === 'nama' ? '' : ' pin-on')}>
      <header className="sign">
        <div className="sign-t"><span>Kasir dan catatan stok</span>{!online && <span className="net off">Tidak ada internet</span>}</div>
        <h1>{settings?.namaApotek || 'Apotek'}</h1>
        {tahap === 'nama' && <h2>{JUDUL.nama}</h2>}
      </header>
      {tahap === 'nama' ? (
        <div className="su-b"><form className="etiket su-f" onSubmit={lanjutNama}>
          <label>Username<input autoFocus autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={username} onChange={(e) => { setUsername(e.target.value); setErr(''); }} /></label>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="primary su-ok">Lanjut</button>
        </form></div>
      ) : (
        <div className="pin-view">
          <form className="etiket pin-who" onSubmit={(e) => e.preventDefault()}>
            <h2>{JUDUL[tahap]}</h2>
            <p>{KET[tahap]} <b>{rapi(username)}</b></p>
            <div className="pin-slots">
              {[0, 1, 2, 3, 4, 5].map((i) => <i key={i} className={angka.length > i ? 'on' : ''} />)}
              <input key={tahap} className="pin" type="password" inputMode="none" autoComplete="off" autoFocus maxLength={6} value={angka} aria-label={JUDUL[tahap]}
                onChange={(e) => isi(e.target.value.replace(/\D/g, '').slice(0, 6))} />
            </div>
            {err && <p className="err" role="alert">{err}</p>}
          </form>
          <div className="keypad">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} onClick={() => isi((angka + d).slice(0, 6))}>{d}</button>)}
            <button className="ghost" onClick={() => { setBaru(''); pindah('nama'); }}>Ganti akun</button>
            <button onClick={() => isi((angka + '0').slice(0, 6))}>0</button>
            <button className="ghost" onClick={() => setAngka(angka.slice(0, -1))}>Hapus</button>
          </div>
        </div>
      )}
      <div className="rest" aria-hidden="true" />
      {tahap === 'nama' && APP_MODE === 'demo' && !bersama && <div className="tek-b"><button className="ghost" onClick={() => setReset(true)}>Reset data</button></div>}
      {reset && <ResetData onBatal={() => setReset(false)} />}
    </div>
  );
}
