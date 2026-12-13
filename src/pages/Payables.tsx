import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, actorOf, Modal, MoneyInput, Badge, Empty, Tabs, RowActions } from '../ui';
import { rp, tgl, daysUntil } from '../lib/fmt';
import { payPayable } from '../lib/core';

export function dueBadge(p: any) {
  if (p.status === 'lunas') return <Badge tone="green">Lunas</Badge>;
  const d = daysUntil(p.jatuhTempo);
  if (d < 0) return <Badge tone="red">Telat {-d} hari</Badge>;
  if (d <= 7) return <Badge tone="amber">{d === 0 ? 'Jatuh tempo hari ini' : `${d} hari lagi`}</Badge>;
  return <Badge tone="blue">{d} hari lagi</Badge>;
}

export function Payables() {
  const [show, setShow] = useState<'belum' | 'semua'>('belum');
  const [pay, setPay] = useState<any>(null);
  const [hist, setHist] = useState<any>(null);
  const all = useLiveQuery(() => db.purchases.where('metode').equals('tempo').toArray(), []) || [];
  const rows = all.filter((p) => show === 'semua' || p.status !== 'lunas').sort((a, b) => (a.jatuhTempo < b.jatuhTempo ? -1 : 1));
  const open = all.filter((p) => p.status !== 'lunas');
  const perPbf: Record<string, { nama: string; sisa: number; n: number; lewat: number }> = {};
  for (const p of open) {
    const x = (perPbf[p.supplierId] ||= { nama: p.supplierNama, sisa: 0, n: 0, lewat: 0 });
    x.sisa += p.total - p.terbayar; x.n++; if (daysUntil(p.jatuhTempo) < 0) x.lewat += p.total - p.terbayar;
  }
  const totalSisa = open.reduce((s, p) => s + p.total - p.terbayar, 0);
  return (
    <div className="page">
      <div className="page-h"><h1>Utang ke distributor</h1><Tabs items={[['belum', 'Belum lunas'], ['semua', 'Semua']]} value={show} onChange={setShow} /></div>
      <p className="page-sub info-src">Faktur tempo yang belum lunas. Bisa dibayar sekaligus atau dicicil.</p>
      <div className="cols">
        <div className="card"><span className="muted small">Total utang semua distributor</span><b className="big-num">{rp(totalSisa)}</b></div>
        {Object.entries(perPbf).map(([id, x]) => <div className="card" key={id}><span className="muted small">{x.nama}</span><b className="big-num">{rp(x.sisa)}</b><span className="small">{x.n} faktur belum lunas{x.lewat ? <> · <span className="err">{rp(x.lewat)} sudah telat</span></> : null}</span></div>)}
      </div>
      {!rows.length ? <Empty title="Tidak ada utang">Semua faktur tempo sudah lunas.</Empty> : <div className="scroll"><table>
        <thead><tr><th className="nl">Faktur</th><th className="ti">Distributor</th><th>Bayar paling lambat</th><th>Total</th><th className="mv">Sisa utang</th><th className="nl">Status</th><th></th></tr></thead>
        <tbody>{rows.map((p) => <tr key={p.id}><td>{p.noFaktur}<div className="muted small in-s">{tgl(p.tglFaktur)}</div></td><td>{p.supplierNama}</td><td>{tgl(p.jatuhTempo)}</td><td>{rp(p.total)}</td><td><b>{rp(p.total - p.terbayar)}</b></td><td>{dueBadge(p)}</td>
          <td><RowActions title={`${p.supplierNama}, ${p.noFaktur}`} items={[...(p.status !== 'lunas' ? [{ label: 'Bayar', onClick: () => setPay(p) }] : []), { label: 'Riwayat', onClick: () => setHist(p) }]} /></td></tr>)}</tbody>
      </table></div>}
      {pay && <PayDialog p={pay} onClose={() => setPay(null)} />}
      {hist && <History p={hist} onClose={() => setHist(null)} />}
    </div>
  );
}

function PayDialog({ p, onClose }: { p: any; onClose: () => void }) {
  const { user, toast } = useApp();
  const sisa = p.total - p.terbayar;
  const [n, setN] = useState(sisa);
  const [m, setM] = useState<'tunai' | 'transfer'>('transfer');
  const go = async () => {
    try { await payPayable(p.id, n, m, actorOf(user)); toast(n >= sisa ? 'Faktur sudah lunas' : 'Cicilan tercatat'); onClose(); } catch (e: any) { toast(e.message, 'err'); }
  };
  return (
    <Modal title={`Bayar faktur ${p.noFaktur}`} onClose={onClose}>
      <p>{p.supplierNama}, sisa utang <b>{rp(sisa)}</b>, bayar paling lambat {tgl(p.jatuhTempo)}</p>
      <label>Berapa yang dibayar sekarang? (boleh dicicil)<MoneyInput value={n} onChange={setN} autoFocus /></label>
      <div className="row wrap"><button onClick={() => setN(sisa)}>Lunasi semua</button><button onClick={() => setN(Math.round(sisa / 2))}>Setengahnya</button></div>
      <label>Dibayar dari<select value={m} onChange={(e) => setM(e.target.value as any)}><option value="transfer">Transfer bank</option><option value="tunai">Kas tunai</option></select></label>
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button><button className="primary" disabled={n <= 0 || n > sisa} onClick={go}>Simpan pembayaran</button></div>
    </Modal>
  );
}

function History({ p, onClose }: { p: any; onClose: () => void }) {
  const pays = useLiveQuery(() => db.payablePayments.where('purchaseId').equals(p.id).toArray(), [p.id]) || [];
  return (
    <Modal title={`Riwayat bayar ${p.noFaktur}`} onClose={onClose}>
      <p>Total {rp(p.total)}, sudah dibayar {rp(p.terbayar)}</p>
      {!pays.length ? <Empty title="Belum ada pembayaran" /> : <table><thead><tr><th>Tanggal</th><th className="mv">Jumlah</th><th className="nl">Dari</th><th>Oleh</th></tr></thead>
        <tbody>{pays.map((x) => <tr key={x.id}><td>{tgl(x.tanggal)}</td><td>{rp(x.jumlah)}</td><td>{x.metode === 'tunai' ? 'Kas tunai' : 'Transfer'}</td><td>{x.userNama}</td></tr>)}</tbody></table>}
      <h4>Isi faktur</h4>
      <table><tbody>{p.items.map((i: any, k: number) => <tr key={k}><td>{i.nama}</td><td>{i.qty} {i.unitNama}</td><td>{rp(i.harga)}</td><td>kedaluwarsa {tgl(i.ed)}</td></tr>)}</tbody></table>
    </Modal>
  );
}
