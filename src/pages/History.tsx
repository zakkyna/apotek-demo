import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, actorOf, Modal, Badge, Confirm, Empty, RowActions, Waktu } from '../ui';
import { ScanBox } from '../scanner';
import { rp, jam } from '../lib/fmt';
import { rentang, batas } from '../lib/rentang';
import { voidSale, returnSale, metodeNama } from '../lib/core';
import { ReceiptModal } from './Receipt';

/** Kasir hanya melihat transaksinya sendiri hari ini. Transaksi lain dibuka dengan nomor struk lengkap dari pembeli. */
export function History() {
  const { approve, toast, user, can } = useApp();
  const penuh = user.isOwner || can('report.view') || can('fraud.view');
  const [w, setW] = useState(() => rentang('hari'));
  const [s, setS] = useState('');
  const [a, b] = batas(penuh ? w : rentang('hari'));
  const no = s.trim().toLowerCase();
  const sales = useLiveQuery(async () => {
    if (penuh) return db.sales.where('createdAt').between(a, b).reverse().toArray();
    if (no) return db.sales.filter((x) => x.noStruk.toLowerCase() === no).toArray();
    return (await db.sales.where('createdAt').between(a, b).reverse().toArray()).filter((x) => x.kasirId === user.id);
  }, [a, b, penuh, penuh ? '' : no]) || [];
  const [view, setView] = useState<any>(null);
  const [voiding, setVoiding] = useState<any>(null);
  const [ret, setRet] = useState<any>(null);
  const list = !penuh ? sales : sales.filter((x) => !s || x.noStruk.toLowerCase().includes(s.toLowerCase()) || (x.memberNama || '').toLowerCase().includes(s.toLowerCase()));
  const totalDay = list.filter((x) => x.status === 'selesai').reduce((a, x) => a + x.total, 0);

  return (
    <div className="page">
      <div className="page-h"><h1>Riwayat jualan</h1></div>
      {penuh && <Waktu value={w} onChange={setW} />}
      <ScanBox noScan label="Cari transaksi" placeholder={penuh ? 'Cari nomor struk atau nama member' : 'Transaksi lama: ketik nomor struk lengkap'} value={s} onChange={setS} />
      {(penuh || !no) && <p className="page-sub">{penuh ? '' : 'Jualan Anda hari ini: '}{list.length} transaksi, {rp(totalDay)}</p>}
      {!list.length && <Empty title={no ? 'Tidak ditemukan' : 'Belum ada jualan'} />}
      <div className="scroll">
        <table className="stack">
          <thead><tr><th>Jam</th><th className="nl">No. struk</th><th>Kasir</th><th className="nl">Bayar pakai</th><th className="mv">Total</th><th className="nl">Status</th><th></th></tr></thead>
          <tbody>
            {list.slice(0, 300).map((x) => (
              <tr key={x.id} className={x.status === 'void' ? 'void' : ''}>
                <td>{jam(x.createdAt)}</td><td>{x.noStruk}</td><td>{x.kasirNama}</td><td>{metodeNama(x.metodeBayar)}</td><td>{rp(x.total)}</td>
                <td>{x.status === 'void' ? <Badge tone="red">Dibatalkan</Badge> : x.items.some((i: any) => i.returnedQty) ? <Badge tone="amber">Ada barang kembali</Badge> : <Badge tone="green">Selesai</Badge>}</td>
                <td><RowActions title={x.noStruk} items={[
                  { label: 'Lihat struk', onClick: () => setView(x) },
                  ...(x.status === 'selesai' ? [
                    { label: 'Batalkan transaksi', danger: true, onClick: async () => { const a = await approve('sale.void', `Batalkan transaksi ${x.noStruk}, ${rp(x.total)}`, `void|${x.id}`); if (a) setVoiding({ sale: x, by: a }); } },
                    { label: 'Barang dikembalikan', onClick: async () => { const a = await approve('sale.return', `Barang dikembalikan dari ${x.noStruk}, ${rp(x.total)}`, `retur|${x.id}`); if (a) setRet({ sale: x, by: a }); } },
                  ] : []),
                ]} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > 300 && <p className="muted small">Menampilkan 300 terbaru.</p>}
      {view && <ReceiptModal sale={view} reprint onClose={() => setView(null)} />}
      {voiding && <Confirm title={`Batalkan ${voiding.sale.noStruk}?`} text={`${rp(voiding.sale.total)} dibatalkan dan barangnya kembali ke stok.`} danger needReason yesLabel="Ya, batalkan transaksi"
        onNo={() => setVoiding(null)} onYes={async (r) => { try { await voidSale(voiding.sale.id, r, actorOf(voiding.by)); toast('Transaksi dibatalkan'); } catch (e: any) { toast(e.message, 'err'); } setVoiding(null); }} />}
      {ret && <ReturnDialog sale={ret.sale} by={ret.by} onClose={() => setRet(null)} />}
    </div>
  );
}

function ReturnDialog({ sale, by, onClose }: any) {
  const { toast } = useApp();
  const [q, setQ] = useState<number[]>(sale.items.map(() => 0));
  const [r, setR] = useState('');
  const amt = sale.items.reduce((s: number, i: any, idx: number) => s + Math.round((i.netTotal * q[idx]) / i.qty), 0);
  return (
    <Modal title={`Barang kembali dari ${sale.noStruk}`} onClose={onClose}>
      <table><thead><tr><th>Barang</th><th>Dibeli</th><th>Dikembalikan</th></tr></thead>
        <tbody>{sale.items.map((i: any, idx: number) => {
          const max = i.qty - i.returnedQty;
          return <tr key={idx}><td>{i.nama}<br /><small className="muted">{i.unitNama}, {rp(i.netTotal)}</small></td><td>{i.qty}{i.returnedQty ? ` (sudah kembali ${i.returnedQty})` : ''}</td>
            <td><input type="number" min={0} max={max} value={q[idx]} disabled={!max} onChange={(e) => setQ(q.map((v, j) => (j === idx ? Math.max(0, Math.min(max, Number(e.target.value) || 0)) : v)))} /></td></tr>;
        })}</tbody></table>
      <label>Alasan<input value={r} onChange={(e) => setR(e.target.value)} /></label>
      <p className="change">Kembalikan uang {rp(amt)}</p>
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button>
        <button className="primary" disabled={!amt || !r.trim()} onClick={async () => { try { await returnSale(sale.id, q.map((qty, idx) => ({ idx, qty })), r.trim(), actorOf(by)); toast('Barang kembali tersimpan'); onClose(); } catch (e: any) { toast(e.message, 'err'); } }}>Simpan</button></div>
    </Modal>
  );
}
