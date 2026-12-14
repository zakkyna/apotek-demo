import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deviceCode } from '../db';
import { logActivity } from '../lib/core';
import { demoPin } from '../ui';
import { APP_MODE } from '../platform/host';
import { ResetData } from './Setup';

/** "Rina (Owner)" cukup ditulis "Rina": perannya sudah tercetak di bawah nama. */
const shortName = (u: any) => u.nama.replace(/\s*\(.*\)\s*$/, '');

export function Login({ onLogin, onTeknisi, online }: { onLogin: (id: string) => void; onTeknisi: () => void; online: boolean }) {
  const users = useLiveQuery(() => db.users.filter((u) => u.aktif && !u.isSuper).toArray(), []) || [];
  const roles = useLiveQuery(() => db.roles.toArray(), []) || [];
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const [sel, setSel] = useState<any>(null);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [reset, setReset] = useState(false);

  const tryPin = async (p: string) => {
    if (p.length < 4) return;
    if (p === sel.pin) {
      await logActivity({ id: sel.id, nama: sel.nama }, 'Masuk', `Perangkat ${deviceCode()} · ${online ? 'online' : 'offline'}`);
      onLogin(sel.id);
    } else { setErr('PIN salah, coba lagi'); setPin(''); }
  };
  const press = (d: string) => { const p = (pin + d).slice(0, 4); setPin(p); setErr(''); tryPin(p); };
  const roleText = (u: any) => (u.isOwner ? 'Pemilik' : (u.roles || []).map((r: string) => roles.find((x) => x.kode === r)?.nama || r).join(' + '));

  // Petunjuk PIN hanya untuk akun contoh yang PIN-nya belum diganti.
  const contoh = demoPin(sel);

  return (
    <div className={'login' + (sel ? ' pin-on' : '')}>
      <header className="sign">
        <div className="sign-t"><span>Kasir dan catatan stok</span>{!online && <span className="net off">Tidak ada internet</span>}</div>
        <h1>{settings?.namaApotek || 'Apotek'}</h1>
        <h2>{sel ? 'Masukkan PIN' : 'Siapa Anda?'}</h2>
      </header>
      {!sel ? (
        <div className="cabinet">
          {users.map((u) => (
            <button key={u.id} className="drawer" onClick={() => { setSel(u); setPin(''); setErr(''); }}>
              <span className="etiket"><b>{shortName(u)}</b><small>{roleText(u)}</small></span><i className="knob" aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : (
        <div className="pin-view">
          <form className="etiket pin-who" onSubmit={(e) => { e.preventDefault(); tryPin(pin); }}>
            <b>{shortName(sel)}</b><small>{roleText(sel)}</small>
            <div className="pin-slots">
              {[0, 1, 2, 3].map((i) => <i key={i} className={pin.length > i ? 'on' : ''} />)}
              <input className="pin" type="password" inputMode="none" autoComplete="off" autoFocus maxLength={4} value={pin} aria-label={`PIN ${sel.nama}`}
                onChange={(e) => { const p = e.target.value.replace(/\D/g, '').slice(0, 4); setPin(p); setErr(''); tryPin(p); }} />
            </div>
            {err ? <p className="err" role="alert">{err}</p> : contoh && <small>PIN akun contoh: {contoh}</small>}
          </form>
          <div className="keypad">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} onClick={() => press(d)}>{d}</button>)}
            <button className="ghost" onClick={() => setSel(null)}>Ganti orang</button>
            <button onClick={() => press('0')}>0</button>
            <button className="ghost" onClick={() => setPin(pin.slice(0, -1))}>Hapus</button>
          </div>
        </div>
      )}
      <div className="rest" aria-hidden="true" />
      {!sel && <div className="tek-b">{APP_MODE === 'demo' && <button className="ghost" onClick={() => setReset(true)}>Reset data</button>}<button className="ghost" onClick={onTeknisi}>Teknisi</button></div>}
      {reset && <ResetData onBatal={() => setReset(false)} />}
    </div>
  );
}
