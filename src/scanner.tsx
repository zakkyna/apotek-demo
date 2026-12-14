import React, { useEffect, useRef, useState } from 'react';
import { BarcodeFormat, BinaryBitmap, DecodeHintType, HybridBinarizer, MultiFormatReader, RGBLuminanceSource } from '@zxing/library';
import { Modal, Icon } from './ui';
import { normCode } from './lib/scan';

type Reader = (v: HTMLVideoElement) => Promise<string | null>;
const FORMAT = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code', 'data_matrix'];

/** Pembaca bawaan browser bila ada (Chrome Android dan Mac); selain itu pembaca bawaan aplikasi, supaya iPhone juga bisa. */
async function makeReader(): Promise<Reader> {
  const BD = (window as any).BarcodeDetector;
  if (BD) {
    try {
      const ada: string[] = await BD.getSupportedFormats();
      const formats = FORMAT.filter((f) => ada.includes(f));
      if (formats.includes('ean_13') && formats.includes('qr_code')) { const d = new BD({ formats }); return async (v) => (await d.detect(v))[0]?.rawValue || null; }
    } catch { /* pakai pembaca bawaan aplikasi */ }
  }
  const r = new MultiFormatReader();
  r.setHints(new Map<DecodeHintType, any>([[DecodeHintType.TRY_HARDER, true], [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF, BarcodeFormat.QR_CODE, BarcodeFormat.DATA_MATRIX]]]));
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!;
  return async (v) => {
    const s = Math.min(1, 800 / v.videoWidth), w = Math.round(v.videoWidth * s), h = Math.round(v.videoHeight * s);
    if (!w || !h) return null;
    c.width = w; c.height = h; g.drawImage(v, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data, abu = new Uint8ClampedArray(w * h);
    for (let i = 0; i < abu.length; i++) abu[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
    try { return r.decodeWithState(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(abu, w, h)))).getText(); } catch { return null; } finally { r.reset(); }
  };
}

export function CameraScan({ onCode, onClose }: { onCode: (c: string) => void; onClose: () => void }) {
  const v = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  const [manual, setManual] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null, stop = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Kamera tidak bisa dipakai di sini. Ketik angka barcodenya.');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        v.current!.srcObject = stream; await v.current!.play();
        const read = await makeReader();
        const loop = async () => {
          if (stop) return;
          let c: string | null = null;
          try { if (v.current) c = await read(v.current); } catch { /* gambar belum siap */ }
          if (stop) return;
          if (c) { stop = true; try { navigator.vibrate?.(60); } catch { /* tidak ada getar */ } onCode(c); return; }
          setTimeout(loop, 120);
        };
        loop();
      } catch (e: any) { if (!stop) setErr(/Permission|NotAllowed|policy/i.test(String(e?.name) + e?.message) ? 'Kamera belum diizinkan. Ketik angka barcodenya.' : /NotFound|Requested device/i.test(String(e?.name) + e?.message) ? 'Tidak ada kamera di perangkat ini. Ketik angka barcodenya.' : e.message); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <Modal title="Scan barcode" onClose={onClose}>
      {!err && <div className="cam-w"><video ref={v} className="cam" muted playsInline /></div>}
      {err && <p className="warn">{err}</p>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (manual.trim()) onCode(manual.trim()); }}>
        <input className="grow" placeholder="Atau ketik angkanya" aria-label="Angka barcode" value={manual} onChange={(e) => setManual(e.target.value)} /><button className="primary">Pakai</button>
      </form>
    </Modal>
  );
}

type ScanProps = {
  value: string; onChange: (v: string) => void;
  /** Dipanggil setelah kotak terisi: hasil kamera, atau Enter dari alat scan dan keyboard. */
  onCode?: (code: string) => void;
  placeholder?: string; label: string; autoFocus?: boolean; big?: boolean; inputMode?: 'numeric' | 'tel' | 'text'; disabled?: boolean;
  /** Ketikan alat scan tetap masuk ke kotak ini walau sedang tidak ada kotak yang aktif. */
  grab?: boolean; noScan?: boolean; inputRef?: React.RefObject<HTMLInputElement>;
};
/** Satu kotak untuk ketik, alat scan, dan kamera. Hasil scan selalu mengisi kotak ini, dan ada tombol hapusnya. */
export function ScanBox({ value, onChange, onCode, placeholder, label, autoFocus, big, inputMode, disabled, grab, noScan, inputRef }: ScanProps) {
  const own = useRef<HTMLInputElement>(null);
  const ref = inputRef || own;
  const [cam, setCam] = useState(false);
  useEffect(() => {
    if (!grab) return;
    const k = (e: KeyboardEvent) => {
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.overlay')) return;
      const a = document.activeElement as HTMLElement | null;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
      ref.current?.focus(); ref.current?.select();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [grab]);
  return (
    <div className={'scanbox' + (big ? ' big' : '')}>
      <input ref={ref} autoFocus={autoFocus} disabled={disabled} inputMode={inputMode} placeholder={placeholder} aria-label={label} value={value} enterKeyHint={onCode ? 'search' : undefined}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && onCode) { e.preventDefault(); if (value.trim()) { onCode(value.trim()); ref.current?.select(); } } }} />
      {value && !disabled && <button type="button" className="sb-b" onClick={() => { onChange(''); ref.current?.focus(); }} aria-label="Hapus isi kotak"><Icon name="silang" size={20} /></button>}
      {!noScan && !disabled && <button type="button" className="sb-b cam-b" onClick={() => setCam(true)} aria-label="Scan pakai kamera"><Icon name="scan" /></button>}
      {cam && <CameraScan onClose={() => setCam(false)} onCode={(c) => { setCam(false); const n = normCode(c); onChange(n); onCode?.(n); }} />}
    </div>
  );
}
