import React, { useEffect, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Modal, useApp, actorOf } from '../ui';
import { rp } from '../lib/fmt';
import { receiptLines, printReceipt, printerState, onPrinter, browserPrint, connectBluetooth, connectUsb, support } from '../lib/printer';
import { db, put } from '../db';
import { logActivity } from '../lib/core';
import { addPaper, paperLeft, paperLow, reportUrl } from '../lib/fraud';

export function qrSvg(text: string) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}
export function qrDataUrl(text: string) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  return q.createDataURL(3, 2);
}

export function usePrinter() {
  const [p, setP] = useState(printerState());
  useEffect(() => { const off = onPrinter(() => setP(printerState())); return () => { off(); }; }, []);
  return p;
}

export function ReceiptView({ sale, settings, reprint }: { sale: any; settings: any; reprint?: boolean }) {
  const { lines } = receiptLines(sale, settings, reprint);
  return <pre className={'receipt' + (settings?.lebarKertas === 80 ? ' w80' : '')}>{lines.map((l, i) => (l.qr
    ? <span key={i} className="qr" role="img" aria-label="QR untuk lapor jika tidak sesuai struk" dangerouslySetInnerHTML={{ __html: qrSvg(l.qr) }} />
    : <span key={i} className={(l.b ? 'b ' : '') + (l.big ? 'big' : '')}>{l.t + '\n'}</span>))}</pre>;
}

export function ReceiptModal({ sale, reprint, onClose, auto }: { sale: any; reprint?: boolean; onClose: () => void; auto?: boolean }) {
  const { settings, toast, user, go, approve } = useApp();
  const printer = usePrinter();
  const [msg, setMsg] = useState('');
  const [hub, setHub] = useState(false);
  const printed = useRef(false);
  const [, force] = useState(0);
  const doPrint = async () => {
    try {
      await printReceipt(sale, settings, reprint);
      printed.current = true; force((x) => x + 1);
      addPaper();
      const s = await db.sales.get(sale.id);
      await put('sales', { ...s, cetak: (s.cetak || 0) + 1, tanpaStruk: false });
      await logActivity(actorOf(user), reprint ? 'Cetak ulang struk' : 'Cetak struk', `${sale.noStruk} · ${printerState()?.name}`);
      const left = paperLeft(settings);
      if (left !== null && left <= 0) toast('Kertas struk mungkin habis', 'err');
      else if (paperLow(settings)) toast(`Kertas tinggal sekitar ${left} struk`, 'err');
      else toast('Struk dicetak');
    } catch (e: any) { setMsg(e.message); }
  };
  useEffect(() => { if (auto && printerState()) doPrint(); }, []);
  const connect = async (kind: 'bt' | 'usb') => {
    try { const n = kind === 'bt' ? await connectBluetooth() : await connectUsb(); setMsg(`Terhubung ke ${n}`); setHub(false); }
    catch (e: any) { setMsg(blockedMsg(e)); }
  };
  const viaBrowser = () => {
    const { lines } = receiptLines(sale, settings, reprint);
    const html = lines.map((l) => (l.qr ? `<img src="${qrDataUrl(l.qr)}" style="display:block;margin:4px auto;width:120px">` : l.b ? `<b>${esc(l.t)}</b>` : esc(l.t))).join('\n');
    if (!browserPrint(html)) setMsg('Tidak bisa mencetak di sini. Buka aplikasi di Chrome.');
    else { printed.current = true; force((x) => x + 1); db.sales.get(sale.id).then((s) => s && put('sales', { ...s, cetakBrowser: true, tanpaStruk: false })); logActivity(actorOf(user), 'Cetak struk (browser)', sale.noStruk); }
  };
  /** Transaksi baru yang ditutup tanpa struk tercetak ditandai, supaya masuk laporan Perlu dicek. */
  const finish = async () => {
    if (!reprint && !printed.current) {
      const s = await db.sales.get(sale.id);
      if (s?.strukWajib && !(s.cetak > 0) && !s.cetakBrowser && !s.tanpaStruk) {
        const a = await approve('sale.discount', `Tidak memberi struk untuk ${sale.noStruk}, diskon ${rp((sale.diskonPromo || 0) + (sale.diskonMember || 0) + (sale.diskonManual || 0))}`, `struk|${sale.id}`);
        if (!a) return false;
        await put('sales', { ...s, tanpaStruk: true, tanpaStrukOleh: a.nama });
        await logActivity(actorOf(user), 'Transaksi tanpa struk', `${sale.noStruk} · ada diskon`, a.id !== user.id ? { disetujuiId: a.id, disetujuiNama: a.nama } : {});
        return true;
      }
      if (s && !(s.cetak > 0) && !s.cetakBrowser && !s.tanpaStruk) {
        await put('sales', { ...s, tanpaStruk: true });
        await logActivity(actorOf(user), 'Transaksi tanpa struk', `${sale.noStruk} · struk ditunjukkan di layar`);
      }
    }
    return true;
  };
  const close = async () => { if (await finish()) onClose(); };
  const wajib = !reprint && !!sale.strukWajib && !printed.current;
  const tryReport = async () => {
    if (!(await finish())) return;
    onClose();
    const url = reportUrl(sale, { ...settings, fraud: { ...(settings.fraud || {}), linkLapor: '' } });
    go(url.slice(url.indexOf('#') + 1));
  };
  return (
    <Modal title={reprint ? 'Cetak ulang struk' : 'Pembayaran berhasil'} onClose={close}>
      {!reprint && sale.metodeBayar === 'tunai' && sale.kembali > 0 && <div className="etiket total-box"><span>Kembalian</span><b>{rp(sale.kembali)}</b></div>}
      <ReceiptView sale={sale} settings={settings} reprint={reprint} />
      {wajib && <p className="warn">Ada diskon, struknya harus diberikan ke pembeli</p>}
      {msg && <p className="muted">{msg}</p>}
      {hub && <div className="row wrap">
        {support.bluetooth && <button onClick={() => connect('bt')}>Bluetooth</button>}
        {support.usb && <button onClick={() => connect('usb')}>Kabel USB</button>}
      </div>}
      <p className="small r-links">
        {!printer && !hub && (support.bluetooth || support.usb) && <button className="link" onClick={() => setHub(true)}>Hubungkan printer</button>}
        {sale.status !== 'void' && <button className="link" onClick={tryReport}>Contoh halaman lapor</button>}
      </p>
      <div className="row end">
        {wajib && <button className="ghost" onClick={close}>Tanpa struk</button>}
        <button className={reprint || wajib ? 'primary' : ''} onClick={printer ? doPrint : viaBrowser}>{wajib ? 'Cetak struk' : printed.current ? 'Cetak lagi' : 'Cetak'}</button>
        {!wajib && <button className={reprint ? 'ghost' : 'primary'} onClick={close}>{reprint ? 'Tutup' : 'Selesai'}</button>}
      </div>
    </Modal>
  );
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
export function blockedMsg(e: any) {
  const m = String(e?.message || e);
  if (/permission|policy|SecurityError|not allowed|disallowed/i.test(m + (e?.name || ''))) return 'Printer tidak bisa dihubungkan di sini. Buka aplikasi di Chrome.';
  if (/cancel|chosen|NotFoundError/i.test(m + (e?.name || ''))) return 'Tidak ada printer yang dipilih.';
  return m;
}
