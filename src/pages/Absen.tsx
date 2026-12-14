import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, actorOf, Badge, Empty, Waktu } from '../ui';
import { tgl } from '../lib/fmt';
import { rentang, batas } from '../lib/rentang';
import { kerjaSekarang, mulaiKerja, selesaiKerja, durasi } from '../lib/absen';

const pukul = (t: number) => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

/** Mulai dan selesai kerja, sekali ketuk. Pemilik tidak diabsen. Jualan tidak menunggu tombol ini. */
export function KerjaBar({ children, tahan }: { children?: React.ReactNode; tahan?: () => boolean }) {
  const { user, toast } = useApp();
  const s = useLiveQuery(async () => (await kerjaSekarang(user.id)) || null, [user.id]);
  if (user.isOwner) return children ? <div className="kerja">{children}</div> : null;
  if (s === undefined) return null;
  if (!s) return <div className="kerja belum"><button className="primary" onClick={async () => { await mulaiKerja(actorOf(user)); toast('Selamat bekerja'); }}>Mulai kerja</button>{children}</div>;
  return <div className="kerja"><span>Mulai kerja {pukul(s.mulaiAt)}</span><button onClick={async () => { if (tahan?.()) return; const r = await selesaiKerja(user.id); if (r) toast(`Selesai kerja, ${durasi(r.tutupAt - r.mulaiAt)}`); }}>Selesai kerja</button>{children}</div>;
}

/** Daftar absensi untuk pemilik. */
export function Absen() {
  const [w, setW] = useState(() => rentang('7'));
  const [siapa, setSiapa] = useState('');
  const [a, b] = batas(w);
  const all = useLiveQuery(() => db.shifts.where('mulaiAt').between(a, b).reverse().toArray(), [a, b]);
  const orang = Object.entries(Object.fromEntries((all || []).map((s) => [s.kasirId, s.kasirNama])));
  const rows = (all || []).filter((s) => !siapa || s.kasirId === siapa);
  return (
    <div className="page">
      <div className="page-h"><h1>Absensi</h1></div>
      <Waktu value={w} onChange={(x) => { setW(x); setSiapa(''); }}>{orang.length > 1 && <select value={siapa} onChange={(e) => setSiapa(e.target.value)} aria-label="Pilih karyawan"><option value="">Semua karyawan</option>{orang.map(([id, n]) => <option key={id} value={id}>{n as string}</option>)}</select>}</Waktu>
      {all && (!rows.length ? <Empty title="Belum ada yang mulai kerja" /> : <table><thead><tr><th className="ti">Nama</th><th className="nl">Tanggal</th><th>Mulai</th><th>Selesai</th><th className="mv">Durasi</th></tr></thead>
        <tbody>{rows.map((s) => <tr key={s.id}><td><b>{s.kasirNama}</b></td><td>{tgl(s.mulaiAt)}</td><td>{pukul(s.mulaiAt)}</td>
          <td>{s.status === 'buka' ? <Badge tone="blue">Masih kerja</Badge> : <>{pukul(s.tutupAt)}{s.otomatis && <> <Badge tone="amber">Ditutup otomatis</Badge></>}</>}</td>
          <td className="nw">{durasi((s.status === 'buka' ? Date.now() : s.tutupAt) - s.mulaiAt)}</td></tr>)}</tbody></table>)}
    </div>
  );
}
