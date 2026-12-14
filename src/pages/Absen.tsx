import React, { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, actorOf, Badge, Empty, Modal, Waktu } from '../ui';
import { tgl } from '../lib/fmt';
import { rentang, batas } from '../lib/rentang';
import { mulaiKerja, durasi } from '../lib/absen';
import { HitungLaci, useLaci } from './Laci';
import { rekanDiLaci } from '../lib/laci';

const pukul = (t: number) => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

/** Muncul selama karyawan belum mulai kerja hari itu. Sengaja tidak bisa ditutup: satu-satunya jalan adalah Mulai kerja. */
export function MulaiKerja() {
  const { user, toast } = useApp();
  const t = new Date();
  return <div className="overlay"><div className="modal mulai-k" role="dialog" aria-modal="true" aria-label="Mulai kerja"><div className="modal-b">
    <b>{user.nama}</b>
    <p>{t.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' })}, pukul {pukul(t.getTime())}</p>
    <button className="primary" autoFocus onClick={async () => { await mulaiKerja(actorOf(user)); toast('Selamat bekerja'); }}>Mulai kerja</button>
  </div></div></div>;
}

/** Pojok kanan atas: lama kerja yang sedang berjalan dan tombol untuk mengakhirinya. */
export function JamKerja({ mulai, onAkhiri }: { mulai: number; onAkhiri: () => void }) {
  const [, setTik] = useState(0);
  useEffect(() => { const i = setInterval(() => setTik((x) => x + 1), 15000); return () => clearInterval(i); }, []);
  return <div className="jam-k"><span>{durasi(Date.now() - mulai)}<small>Mulai {pukul(mulai)}</small></span><button onClick={onAkhiri}>Akhiri kerja</button></div>;
}

/** Laci dihitung sekali, oleh pemegangnya yang terakhir pulang. Yang lain cukup memastikan. Setelah itu langsung keluar. */
export function AkhiriKerja({ mulai, onClose, onSelesai }: { mulai: number; onClose: () => void; onSelesai: () => void }) {
  const { user, can } = useApp();
  const laci = useLaci();
  const [rekan, setRekan] = useState<string[] | null>(null); // dibaca sekali, supaya layarnya tidak berganti di tengah menghitung
  useEffect(() => { rekanDiLaci(user.id).then(setRekan); }, []);
  const sudah = useRef(false);
  const selesai = () => { if (sudah.current) return; sudah.current = true; onSelesai(); };
  if (!laci || !rekan) return null;
  const pegang = can('sale.create') && laci.siap;
  if (pegang && !rekan.length) return <HitungLaci tujuan="tutup" onClose={onClose} onSelesai={selesai} />;
  return <Modal title="Akhiri kerja" onClose={onClose}>
    <p>Hari ini bekerja {durasi(Date.now() - mulai)}.{pegang && <> Uang laci tidak perlu dihitung, <b>{rekan.join(', ')}</b> masih bekerja.</>}</p>
    <div className="row end"><button className="ghost" onClick={onClose}>Batal</button><button className="primary" autoFocus onClick={selesai}>Akhiri dan keluar</button></div>
  </Modal>;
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
          <td>{s.status === 'buka' ? <Badge tone="blue">Masih kerja</Badge> : <>{pukul(s.tutupAt)}{s.otomatis && <> <Badge tone="amber">Tidak diakhiri</Badge></>}</>}</td>
          <td className="nw">{durasi((s.status === 'buka' ? Date.now() : s.tutupAt) - s.mulaiAt)}</td></tr>)}</tbody></table>)}
    </div>
  );
}
