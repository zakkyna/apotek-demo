import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useApp, actorOf, Modal, Badge, Confirm, Empty, Hint, RowActions } from '../ui';
import { rp, jam, ymd, parseYmd, DAY } from '../lib/fmt';
import { voidSale, returnSale, metodeNama } from '../lib/core';
import { ReceiptModal } from './Receipt';

export function History() {
  const { approve, toast } = useApp();
  const [day, setDay] = useState(ymd(Date.now()));
  const [s, setS] = useState('');
  const t0 = parseYmd(day);
  const sales = useLiveQuery(() => db.sales.where('createdAt').between(t0, t0 + DAY).reverse().toArray(), [t0]) || [];
  const [view, setView] = useState<any>(null);
  const [voiding, setVoiding] = useState<any>(null);
  const [ret, setRet] = useState<any>(null);
  const list = sales.filter((x) => !s || x.noStruk.toLowerCase().includes(s.toLowerCase()) || (x.memberNama || '').toLowerCase().includes(s.toLowerCase()));
  const totalDay = list.filter((x) => x.status === 'selesai').reduce((a, x) => a + x.total, 0);

  return (
    <div className="page">
      <div className="page-h"><h1>Riwayat jualan</h1>
        <div className="row"><input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Tanggal" /><input placeholder="Cari nomor struk atau nama member" value={s} onChange={(e) => setS(e.target.value)} /></div>
      </div>
      <p className="page-sub">{list.length} transaksi, total uang masuk {rp(totalDay)} (yang dibatalkan tidak dihitung)</p>
      <Hint>Salah input? Tekan <b>Batalkan</b> untuk transaksi hari ini. Kalau pelanggan mengembalikan barang, tekan <b>Retur</b>. Keduanya perlu persetujuan orang yang berhak.</Hint>
      {!list.length && <Empty title="Belum ada jualan di tanggal ini">Pilih tanggal lain di atas, atau mulai jualan di menu Kasir.</Empty>}
      <div className="scroll">
        <table className="stack">
          <thead><tr><th>Jam</th><th className="nl">No. struk</th><th>Kasir</th><th className="nl">Bayar pakai</th><th className="mv">Total</th><th className="nl">Status</th><th></th></tr></thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.id} className={x.status === 'void' ? 'void' : ''}>
                <td>{jam(x.createdAt)}</td><td>{x.noStruk}</td><td>{x.kasirNama}</td><td>{metodeNama(x.metodeBayar)}</td><td>{rp(x.total)}</td>
                <td>{x.status === 'void' ? <Badge tone="red">Dibatalkan</Badge> : x.items.some((i: any) => i.returnedQty) ? <Badge tone="amber">Ada barang kembali</Badge> : <Badge tone="green">Selesai</Badge>}</td>
                <td><RowActions title={x.noStruk} items={[
                  { label: 'Lihat struk', onClick: () => setView(x) },
                  ...(x.status === 'selesai' ? [
                    { label: 'Batalkan', danger: true, onClick: async () => { const a = await approve('sale.void', `Batalkan transaksi ${x.noStruk}`); if (a) setVoiding({ sale: x, by: a }); } },
                    { label: 'Retur', onClick: async () => { const a = await approve('sale.return', `Retur barang dari ${x.noStruk}`); if (a) setRet({ sale: x, by: a }); } },
                  ] : []),
                ]} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {view && <ReceiptModal sale={view} reprint onClose={() => setView(null)} />}
      {voiding && <Confirm title={`Batalkan ${voiding.sale.noStruk}?`} text={`Seluruh transaksi ${rp(voiding.sale.total)} dibatalkan, stok barang kembali, dan catatan uangnya ikut dikoreksi. Disetujui oleh ${voiding.by.nama}.`} danger needReason yesLabel="Ya, batalkan transaksi"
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
          return <tr key={idx}><td>{i.nama}<br /><small className="muted">{i.unitNama} · {rp(i.netTotal)}</small></td><td>{i.qty}{i.returnedQty ? ` (sudah kembali ${i.returnedQty})` : ''}</td>
            <td><input type="number" min={0} max={max} value={q[idx]} disabled={!max} onChange={(e) => setQ(q.map((v, j) => (j === idx ? Math.max(0, Math.min(max, Number(e.target.value) || 0)) : v)))} /></td></tr>;
        })}</tbody></table>
      <label>Alasan dikembalikan (wajib)<input value={r} onChange={(e) => setR(e.target.value)} /></label>
      <p className="change">Uang dikembalikan tunai {rp(amt)}</p>
      <p className="muted small">Disetujui oleh {by.nama}. Stok barang otomatis bertambah lagi.</p>
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button>
        <button className="primary" disabled={!amt || !r.trim()} onClick={async () => { try { await returnSale(sale.id, q.map((qty, idx) => ({ idx, qty })), r.trim(), actorOf(by)); toast('Barang kembali tersimpan'); onClose(); } catch (e: any) { toast(e.message, 'err'); } }}>Simpan barang kembali</button></div>
    </Modal>
  );
}
