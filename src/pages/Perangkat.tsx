import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useApp, actorOf, Badge, Modal } from '../ui';
import { jam } from '../lib/fmt';
import { daftarPerangkatAkun, gantiNamaPerangkat } from '../lib/perangkat';
import { APP_MODE } from '../platform/host';

/** Untuk pemilik dan superadmin: perangkat apa saja yang memakai aplikasi, dan siapa yang masuk di sana. */
export function Perangkat() {
  const { user } = useApp();
  const rows = useLiveQuery(() => daftarPerangkatAkun(actorOf(user)), [user.id]);
  const [ubah, setUbah] = useState<{ id: string; nama: string } | null>(null);
  return (
    <div className="page">
      <div className="page-h"><h1>Perangkat</h1></div>
      {rows && <div className="scroll"><table>
        <thead><tr><th className="ti">Perangkat</th><th className="nl">Akun</th><th>Kode di struk</th><th>Terakhir dipakai</th><th></th></tr></thead>
        <tbody>{rows.map((d) => <tr key={d.id}>
          <td><b>{d.nama}</b>{d.ini && <div className="muted small">Perangkat ini</div>}</td>
          <td className="pk-t">{d.akun.length ? <ul className="pk-a">{d.akun.map((a) => <li key={a.id}>{a.nama} {a.sedangMasuk ? <Badge tone="green">Sedang masuk</Badge> : <span className="muted small">masuk {jam(a.masukAt!)}</span>}</li>)}</ul> : <span className="muted">Belum ada</span>}</td>
          <td>{d.id}</td>
          <td className="nw">{jam(d.terakhirAt)}</td>
          <td><button className="ghost" aria-label={`Ubah nama ${d.nama}`} onClick={() => setUbah(d)}>Ubah</button></td>
        </tr>)}</tbody>
      </table></div>}
      {APP_MODE === 'demo' && <p className="muted small">Di demo ini hanya perangkat yang sedang dipakai yang terlihat.</p>}
      {ubah && <UbahNama d={ubah} onClose={() => setUbah(null)} />}
    </div>
  );
}

function UbahNama({ d, onClose }: { d: { id: string; nama: string }; onClose: () => void }) {
  const { user, toast } = useApp();
  const [nama, setNama] = useState(d.nama);
  const simpan = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await gantiNamaPerangkat(d.id, nama, actorOf(user)); toast('Nama tersimpan'); onClose(); } catch (x: any) { toast(x.message, 'err'); }
  };
  return (
    <Modal title="Ubah nama perangkat" onClose={onClose}>
      <form className="stack-f" onSubmit={simpan}>
        <label>Nama<input autoFocus autoComplete="off" maxLength={40} value={nama} onChange={(e) => setNama(e.target.value)} /></label>
        <p className="muted small">Kode di struk tetap {d.id}</p>
        <div className="row end"><button type="button" className="ghost" onClick={onClose}>Batal</button><button className="primary">Simpan</button></div>
      </form>
    </Modal>
  );
}
