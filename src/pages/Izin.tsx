import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put } from '../db';
import { useApp, actorOf } from '../ui';
import { todayYmd } from '../lib/core';
import { canApprove } from '../lib/perms';
import { decideRequest, masihBerlaku } from '../lib/izin';
import { jam } from '../lib/fmt';

/** Permintaan izin muncul di atas halaman mana pun untuk yang berwenang, dan kabar disetujui untuk yang meminta. */
export function IzinBar() {
  const { user, roles, toast, go, page } = useApp();
  const op = useLiveQuery(() => db.stockOpnames.filter((o) => o.status === 'menunggu').first(), []);
  const [semua, setSemua] = useState(false);
  const [biaya, setBiaya] = useState<Record<string, boolean>>({});
  const reqs = useLiveQuery(() => db.requests.where('status').anyOf('menunggu', 'disetujui').toArray(), []) || [];
  const hidup = reqs.filter(masihBerlaku).sort((a, b) => a.createdAt - b.createdAt);
  const masuk = hidup.filter((r) => r.status === 'menunggu' && r.dariId !== user.id && canApprove(user, r.perm, roles, todayYmd()));
  const jadi = hidup.filter((r) => r.status === 'disetujui' && r.dariId === user.id && (!r.dipakaiAt || r.data) && !r.ditutup);
  const periksa = op && !page.startsWith('opname') && canApprove(user, 'stock.adjust', roles, todayYmd()) && (user.isOwner || op.dikirimOlehId !== user.id);
  if (!masuk.length && !jadi.length && !periksa) return null;
  const putus = async (id: string, ya: boolean) => { try { await decideRequest(id, ya, actorOf(user), !!biaya[id]); toast(ya ? 'Disetujui' : 'Ditolak'); } catch (e: any) { toast(e.message, 'err'); } };
  return (
    <div className="izin" role="region" aria-label="Permintaan izin">
      {(semua ? masuk : masuk.slice(0, 1)).map((r) => <div key={r.id} className="izin-i">
        <p><b>{r.dariNama} minta izin</b> <small>{jam(r.createdAt)}</small><br />{r.alasan}</p>
        {user.isOwner && r.data?.laci?.jenis === 'ambil' && <label className="check"><input type="checkbox" checked={!!biaya[r.id]} onChange={(e) => setBiaya({ ...biaya, [r.id]: e.target.checked })} /> Biaya toko</label>}
        <div className="row"><button onClick={() => putus(r.id, false)}>Tolak</button><button className="primary" onClick={() => putus(r.id, true)}>Setujui</button></div>
      </div>)}
      {masuk.length > 1 && <button className="link" onClick={() => setSemua(!semua)}>{semua ? 'Tampilkan satu saja' : `${masuk.length - 1} permintaan lagi`}</button>}
      {periksa && <div className="izin-i"><p><b>Hasil stock opname menunggu disetujui</b><br />{op.cakupan}, dihitung {op.dikirimOleh}</p><button className="primary" onClick={() => go('opname')}>Periksa</button></div>}
      {jadi.map((r) => <div key={r.id} className="izin-i ok"><p><b>Disetujui {r.olehNama}</b><br />{r.alasan}<br />{r.data ? 'Sudah tercatat.' : r.kunci?.startsWith('diskon|') ? 'Buka kasir, diskonnya langsung dipakai.' : 'Ulangi langkahnya untuk melanjutkan.'}</p><button className="ghost" onClick={() => put('requests', { ...r, ditutup: true })}>Tutup</button></div>)}
    </div>
  );
}
