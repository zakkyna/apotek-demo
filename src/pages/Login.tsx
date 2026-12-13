import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deviceCode } from '../db';
import { logActivity } from '../lib/core';
import { Cross } from '../ui';

export function Login({ onLogin, online }: { onLogin: (id: string) => void; online: boolean }) {
  const users = useLiveQuery(() => db.users.filter((u) => u.aktif).toArray(), []) || [];
  const roles = useLiveQuery(() => db.roles.toArray(), []) || [];
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const [sel, setSel] = useState<any>(null);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');

  const tryPin = async (p: string) => {
    if (p.length < 4) return;
    if (p === sel.pin) {
      await logActivity({ id: sel.id, nama: sel.nama }, 'Masuk', `Perangkat ${deviceCode()} · ${online ? 'online' : 'offline'}`);
      onLogin(sel.id);
    } else { setErr('PIN salah, coba lagi'); setPin(''); }
  };
  const press = (d: string) => { const p = (pin + d).slice(0, 4); setPin(p); setErr(''); tryPin(p); };
  const roleText = (u: any) => (u.isOwner ? 'Pemilik' : (u.roles || []).map((r: string) => roles.find((x) => x.kode === r)?.nama || r).join(' + '));

  return (
    <div className="login">
      <div className="login-card">
        <div className="brand big"><span className="logo"><Cross /></span><div><b>{settings?.namaApotek || 'Apotek'}</b><small>Kasir dan catatan apotek</small></div></div>
        <p className={'net ' + (online ? 'on' : 'off')}>{online ? 'Terhubung ke internet' : 'Tidak ada internet, tetap bisa jualan'}</p>
        {!sel ? (
          <>
            <h2>Siapa yang bertugas sekarang?</h2>
            <div className="users">
              {users.map((u) => (
                <button key={u.id} className="user" onClick={() => { setSel(u); setPin(''); setErr(''); }}>
                  <span className="av">{u.nama[0]}</span><b>{u.nama}</b><small>{roleText(u)}</small>
                </button>
              ))}
            </div>
            <p className="demo-pins">PIN untuk mencoba: <b>Rina</b> (pemilik) 9999, <b>Dimas</b> (apoteker) 2222, <b>Sari</b> (kasir) 1111, <b>Andi</b> (kasir + apoteker) 3333</p>
          </>
        ) : (
          <>
            <h2>Masukkan PIN {sel.nama}</h2>
            <form onSubmit={(e) => { e.preventDefault(); tryPin(pin); }}>
              <input className="pin" type="password" inputMode="numeric" autoFocus maxLength={4} value={pin} aria-label="PIN"
                onChange={(e) => { const p = e.target.value.replace(/\D/g, '').slice(0, 4); setPin(p); setErr(''); tryPin(p); }} />
            </form>
            {err && <p className="err">{err}</p>}
            <div className="keypad">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} onClick={() => press(d)}>{d}</button>)}
              <button className="ghost" onClick={() => setSel(null)}>Kembali</button>
              <button onClick={() => press('0')}>0</button>
              <button className="ghost" onClick={() => setPin(pin.slice(0, -1))}>Hapus</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
