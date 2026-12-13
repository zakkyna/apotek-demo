import React, { useEffect, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Modal, useApp, actorOf, Hint } from '../ui';
import { receiptLines, printReceipt, printerState, onPrinter, browserPrint, connectBluetooth, connectUsb, support } from '../lib/printer';
import { db, put } from '../db';
import { logActivity } from '../lib/core';
import { addPaper, paperLeft, paperLow, reportUrl, checkCode } from '../lib/fraud';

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
  return <pre className="receipt">{lines.map((l, i) => (l.qr
    ? <span key={i} className="qr" role="img" aria-label="QR untuk lapor jika tidak sesuai struk" dangerouslySetInnerHTML={{ __html: qrSvg(l.qr) }} />
    : <span key={i} className={(l.b ? 'b ' : '') + (l.big ? 'big' : '')}>{l.t + '\n'}</span>))}</pre>;
}

export function ReceiptModal({ sale, reprint, onClose, auto }: { sale: any; reprint?: boolean; onClose: () => void; auto?: boolean }) {
  const { settings, toast, user, go } = useApp();
  const printer = usePrinter();
  const [msg, setMsg] = useState('');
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
      if (left !== null && left <= 0) toast('Kertas struk mungkin habis. Cek gulungan, lalu tekan Ganti gulungan di Pengaturan.', 'err');
      else if (paperLow(settings)) toast(`Struk terkirim. Sisa kertas sekitar ${left} struk lagi, siapkan gulungan baru.`, 'err');
      else toast('Struk terkirim ke printer');
    } catch (e: any) { setMsg(e.message); }
  };
  useEffect(() => { if (auto && printerState()) doPrint(); }, []);
  const connect = async (kind: 'bt' | 'usb') => {
    try { const n = kind === 'bt' ? await connectBluetooth() : await connectUsb(); setMsg(`Terhubung ke ${n}`); }
    catch (e: any) { setMsg(blockedMsg(e)); }
  };
  const viaBrowser = () => {
    const { lines } = receiptLines(sale, settings, reprint);
    const html = lines.map((l) => (l.qr ? `<img src="${qrDataUrl(l.qr)}" style="display:block;margin:4px auto;width:120px">` : l.b ? `<b>${esc(l.t)}</b>` : esc(l.t))).join('\n');
    if (!browserPrint(html)) setMsg('Dialog print diblokir di halaman ini. Buka aplikasi di Chrome/Edge biasa untuk mencetak.');
    else { printed.current = true; force((x) => x + 1); db.sales.get(sale.id).then((s) => s && put('sales', { ...s, cetakBrowser: true, tanpaStruk: false })); logActivity(actorOf(user), 'Cetak struk (browser)', sale.noStruk); }
  };
  /** Transaksi baru yang ditutup tanpa struk tercetak ditandai, supaya masuk laporan Perlu dicek. */
  const finish = async () => {
    if (!reprint && !printed.current) {
      const s = await db.sales.get(sale.id);
      if (s && !(s.cetak > 0) && !s.cetakBrowser && !s.tanpaStruk) {
        await put('sales', { ...s, tanpaStruk: true });
        await logActivity(actorOf(user), 'Transaksi tanpa struk', `${sale.noStruk} · struk ditunjukkan di layar`);
      }
    }
  };
  const close = async () => { await finish(); onClose(); };
  const tryReport = async () => {
    await finish(); onClose();
    const url = reportUrl(sale, { ...settings, fraud: { ...(settings.fraud || {}), linkLapor: '' } });
    go(url.slice(url.indexOf('#') + 1));
  };
  return (
    <Modal title={reprint ? 'Cetak ulang struk' : 'Pembayaran berhasil'} onClose={close}>
      {!reprint && !printer && !printed.current && <Hint show>Printer belum tersambung. Tunjukkan struk di layar ini supaya pelanggan bisa memfotonya atau scan QR-nya. Kalau ditutup tanpa dicetak, transaksi ini ditandai "tanpa struk".</Hint>}
      <ReceiptView sale={sale} settings={settings} reprint={reprint} />
      {msg && <p className="muted">{msg}</p>}
      <div className="row wrap">
        {printer ? <button className="primary" onClick={doPrint}>Cetak ke {printer.name}</button> : (
          <>
            {support.bluetooth && <button onClick={() => connect('bt')}>Hubungkan printer Bluetooth</button>}
            {support.usb && <button onClick={() => connect('usb')}>Hubungkan printer USB</button>}
          </>
        )}
        <button onClick={viaBrowser}>Print biasa</button>
        <button className="ghost" onClick={close}>Selesai</button>
      </div>
      {sale.status !== 'void' && <p className="small muted" style={{ marginTop: 10 }}>Demo: <button className="link" onClick={tryReport}>Coba halaman lapor (contoh)</button> seperti yang dibuka pelanggan dari QR struk {sale.noStruk}, kode cek {checkCode(sale)}.</p>}
    </Modal>
  );
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
export function blockedMsg(e: any) {
  const m = String(e?.message || e);
  if (/permission|policy|SecurityError|not allowed|disallowed/i.test(m + (e?.name || ''))) return 'Browser memblokir akses printer di halaman ini (misalnya di dalam frame demo). Buka aplikasi di Chrome/Edge langsung untuk menghubungkan printer.';
  if (/cancel|chosen|NotFoundError/i.test(m + (e?.name || ''))) return 'Tidak ada printer yang dipilih.';
  return m;
}
