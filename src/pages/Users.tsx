import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put } from '../db';
import { useApp, actorOf, Modal, Badge, More, TopButton, RowActions } from '../ui';
import { PERMS, APPROVABLE, canApprove, effectivePerms, permName } from '../lib/perms';
import { tgl } from '../lib/fmt';
import { cekPinBaru, cekUsername, cobaPin } from '../lib/masuk';
import { logActivity, logChange, changeCollector, todayYmd } from '../lib/core';

const bisaSetuju = (u: any, roles: any[]) => APPROVABLE.filter((p) => canApprove({ ...u, approveUntil: null, aktif: true }, p.kode, roles, todayYmd()));
const wewenang = (u: any, roles: any[]) => { const x = bisaSetuju(u, roles).map((p) => p.nama).join(', '); return x ? x + (u.approveUntil ? `, sampai ${tgl(u.approveUntil)}` : '') : '–'; };

export function Users() {
  const { user, toast, can, go } = useApp();
  const users = useLiveQuery(() => db.users.filter((u) => !u.isSuper).toArray(), []) || [];
  const roles = useLiveQuery(() => db.roles.toArray(), []) || [];
  const [ed, setEd] = useState<any>(null);
  const [handover, setHandover] = useState(false);
  const save = async () => {
    if (!ed.nama?.trim()) return toast('Isi nama', 'err');
    const { pinBaru, hapusPin, ...isi } = ed;
    const old = ed.id ? await db.users.get(ed.id) : null;
    let r: any;
    try { r = await put('users', { ...isi, username: await cekUsername(ed.username, ed.id), pin: pinBaru ? cekPinBaru(pinBaru) : hapusPin ? null : old?.pin || null }); } catch (e: any) { return toast(e.message, 'err'); }
    const a = actorOf(user);
    const L = (x: string[]) => (x || []).join(', ') || '–';
    const col = changeCollector(a);
    if (old) {
      await col.log('akun', r.id, r.nama, 'nama', old.nama, r.nama);
      await col.log('akun', r.id, r.nama, 'username', old.username, r.username);
      await col.log('akun', r.id, r.nama, 'peran', L(old.roles), L(r.roles));
      await col.log('akun', r.id, r.nama, 'izin tambahan', L((old.extraPerms || []).map(permName)), L((r.extraPerms || []).map(permName)));
      await col.log('akun', r.id, r.nama, 'izin dicabut', L((old.revokedPerms || []).map(permName)), L((r.revokedPerms || []).map(permName)));
      await col.log('akun', r.id, r.nama, 'boleh menyetujui', wewenang(old, roles), wewenang(r, roles));
      await col.log('akun', r.id, r.nama, 'aktif', old.aktif ? 'ya' : 'tidak', r.aktif ? 'ya' : 'tidak');
      if (old.pin !== r.pin) await col.log('akun', r.id, r.nama, 'PIN', '****', r.pin ? '**** (diganti)' : 'dihapus, dibuat lagi saat masuk');
    } else await col.log('akun', r.id, r.nama, 'dibuat', null, L(r.roles));
    await logActivity(a, old ? 'Ubah akun' : 'Tambah akun', r.nama, { perubahan: col.list, akunId: r.id });
    toast('Akun tersimpan'); setEd(null);
  };
  return (
    <div className="page">
      <div className="page-h"><h1>Karyawan &amp; izin</h1><div className="row">{user.isOwner && <More items={[{ label: 'Serahkan kepemilikan', onClick: () => setHandover(true) }]} />}<TopButton primary label="Tambah akun" short="Akun" icon="plus" onClick={() => setEd({ nama: '', username: '', roles: ['kasir'], extraPerms: [], revokedPerms: [], isOwner: false, aktif: true })} /></div></div>
      <div className="scroll"><table>
        <thead><tr><th>Nama</th><th className="nl">Peran</th><th className="nl">Izin khusus</th><th>Boleh menyetujui</th><th className="mv">Status</th><th></th></tr></thead>
        <tbody>{users.map((u) => <tr key={u.id}>
          <td>{u.nama}<div className="muted small">{u.username}{!u.pin && ', belum membuat PIN'}</div></td>
          <td>{u.isOwner ? <Badge tone="blue">Pemilik</Badge> : u.roles.map((r: string) => <Badge key={r}>{roles.find((x) => x.kode === r)?.nama || r}</Badge>)}</td>
          <td className="small">{u.extraPerms.map((p: string) => <div key={p}>+ {permName(p)}</div>)}{u.revokedPerms.map((p: string) => <div key={p} className="err">− {permName(p)}</div>)}</td>
          <td className="small">{u.isOwner ? 'Semua' : wewenang(u, roles)}</td>
          <td>{u.aktif ? <Badge tone="green">Aktif</Badge> : <Badge>Nonaktif</Badge>}</td>
          <td><RowActions title={u.nama} items={[...(!u.isOwner || user.isSuper || u.id === user.id ? [{ label: 'Ubah', onClick: () => setEd({ ...JSON.parse(JSON.stringify(u)), pin: undefined }) }] : []), ...(can('log.view') ? [{ label: 'Aktivitas', onClick: () => go('log/' + u.id) }] : [])]} /></td>
        </tr>)}</tbody>
      </table></div>
      <h3>Izin per peran</h3>
      <div className="scroll"><table className="small"><thead><tr><th>Izin</th>{roles.map((r) => <th key={r.id}>{r.nama}</th>)}<th>Pemilik</th></tr></thead>
        <tbody>{PERMS.map((p) => <tr key={p.kode}><td>{p.nama}</td>{roles.map((r) => <td key={r.id}>{r.perms.includes(p.kode) ? '✓' : ''}</td>)}<td>✓</td></tr>)}</tbody></table></div>
      {ed && <EditUser ed={ed} setEd={setEd} roles={roles} onSave={save} />}
      {handover && <Handover users={users.filter((u) => !u.isOwner && u.aktif)} onClose={() => setHandover(false)} />}
    </div>
  );
}

function EditUser({ ed, setEd, roles, onSave }: any) {
  const { user } = useApp();
  const boleh = new Set(bisaSetuju(ed, roles).map((p) => p.kode));
  const toggleSetuju = (k: string) => setEd({ ...ed, approvePerms: boleh.has(k) ? [...boleh].filter((x) => x !== k) : [...boleh, k] });
  const base = effectivePerms({ ...ed, extraPerms: [], revokedPerms: [] }, roles);
  const eff = effectivePerms(ed, roles);
  const toggle = (k: string) => {
    if (base.has(k)) setEd({ ...ed, revokedPerms: eff.has(k) ? [...ed.revokedPerms, k] : ed.revokedPerms.filter((x: string) => x !== k) });
    else setEd({ ...ed, extraPerms: eff.has(k) ? ed.extraPerms.filter((x: string) => x !== k) : [...ed.extraPerms, k] });
  };
  const toggleRole = (k: string, on: boolean) => {
    const rs = on ? [...ed.roles, k] : ed.roles.filter((x: string) => x !== k);
    setEd({ ...ed, roles: rs, extraPerms: [], revokedPerms: [] });
  };
  return (
    <Modal title={ed.id ? `Ubah akun ${ed.nama}` : 'Tambah akun'} onClose={() => setEd(null)} wide>
      <div className="form-grid">
        <label>Nama<input value={ed.nama} onChange={(e) => setEd({ ...ed, nama: e.target.value })} autoFocus /></label>
        <label>Username<input value={ed.username} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setEd({ ...ed, username: e.target.value.toLowerCase() })} /></label>
        {ed.id && <label>PIN baru (6 angka)<input value={ed.pinBaru || ''} inputMode="numeric" autoComplete="off" maxLength={6} placeholder="kosongkan kalau tidak diganti" disabled={!!ed.hapusPin} onChange={(e) => setEd({ ...ed, pinBaru: e.target.value.replace(/\D/g, '') })} /></label>}
      </div>
      {ed.id ? ed.id !== user.id && <label className="check"><input type="checkbox" checked={!!ed.hapusPin} onChange={(e) => setEd({ ...ed, hapusPin: e.target.checked, pinBaru: '' })} /> Lupa PIN: buat sendiri saat masuk berikutnya</label>
        : <p className="muted small">PIN dibuat sendiri saat pertama masuk.</p>}
      {!ed.isOwner && <><div className="row wrap"><b>Peran:</b>{roles.map((r: any) => <label key={r.id} className="check"><input type="checkbox" checked={ed.roles.includes(r.kode)} onChange={(e) => toggleRole(r.kode, e.target.checked)} /> {r.nama}</label>)}</div>
      <p className="muted small">Centang yang boleh dilakukan.</p>
      <div className="perm-grid">{PERMS.map((p) => {
        const on = eff.has(p.kode), changed = on !== base.has(p.kode);
        return <label key={p.kode} className={'check' + (changed ? ' changed' : '')}><input type="checkbox" checked={on} onChange={() => toggle(p.kode)} /> {p.nama}{changed && <Badge tone={on ? 'blue' : 'red'}>{on ? 'tambahan' : 'dicabut'}</Badge>}</label>;
      })}</div>
      {user.isOwner && <fieldset className="wen"><legend>Boleh menyetujui permintaan karyawan lain</legend>
        <div className="perm-grid">{APPROVABLE.map((p) => <label key={p.kode} className="check"><input type="checkbox" checked={boleh.has(p.kode)} onChange={() => toggleSetuju(p.kode)} /> {p.nama}</label>)}</div>
        {boleh.size > 0 && <label>Sampai tanggal<input type="date" value={ed.approveUntil || ''} onChange={(e) => setEd({ ...ed, approvePerms: [...boleh], approveUntil: e.target.value || null })} /><small className="muted">Kosong berarti seterusnya</small></label>}
      </fieldset>}
      <label className="check"><input type="checkbox" checked={ed.aktif} onChange={(e) => setEd({ ...ed, aktif: e.target.checked })} /> Akun aktif</label></>}
      <div className="row end"><button className="ghost" onClick={() => setEd(null)}>Batal</button><button className="primary" onClick={onSave}>Simpan</button></div>
    </Modal>
  );
}

function Handover({ users, onClose }: { users: any[]; onClose: () => void }) {
  const { user, toast, logout } = useApp();
  const [to, setTo] = useState(users[0]?.id || '');
  const [pin, setPin] = useState('');
  const go = async () => {
    const me: any = user.isSuper ? await db.users.filter((u) => u.isOwner && !u.isSuper).first() : await db.users.get(user.id);
    if (!user.isSuper) try { await cobaPin(me.username, pin); } catch (e: any) { return toast(e.message, 'err'); }
    const target = await db.users.get(to);
    await db.transaction('rw', db.tables, async () => {
      await put('users', { ...me, isOwner: false, roles: ['apoteker'] });
      await put('users', { ...target, isOwner: true, roles: [], extraPerms: [], revokedPerms: [] });
      const c = await logChange(actorOf(user), 'akun', target.id, target.nama, 'owner', me.nama, target.nama);
      await logActivity(actorOf(user), 'Serahkan kepemilikan', `${me.nama} → ${target.nama}`, { perubahan: c ? [c] : [] });
    });
    toast(`Pemilik sekarang ${target.nama}`);
    if (user.isSuper) onClose(); else logout();
  };
  return (
    <Modal title="Serahkan kepemilikan" onClose={onClose}>
      <p>{user.isSuper ? 'Akun pemilik sekarang' : 'Akun Anda'} akan menjadi Apoteker.</p>
      <label>Pemilik baru<select value={to} onChange={(e) => setTo(e.target.value)}>{users.map((u) => <option key={u.id} value={u.id}>{u.nama}</option>)}</select></label>
      {!user.isSuper && <label>PIN pemilik sekarang<input type="password" inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value)} /></label>}
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button><button className="danger" disabled={!to || (!user.isSuper && pin.length < 6)} onClick={go}>Serahkan</button></div>
    </Modal>
  );
}
