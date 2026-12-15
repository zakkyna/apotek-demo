import React from 'react';
import { createRoot } from 'react-dom/client';
import { initDb } from './db';
import { sesuaikanDemoLama } from './lib/setup';
import App from './App';
import { APP_MODE } from './platform/host';
import { Boot } from './pages/Connect';
import { mulaiBersama } from './sync/bersama';
import { satukanBarcodeLama } from './lib/barang';
import { pindahkanGolonganLama } from './lib/kategori';
import { installErrorCapture, clientLog } from './platform/clientLog';
import '@fontsource/gloock/latin-400.css';
import './fonts.css';
import './styles.css';

(async () => {
  const root = document.getElementById('root')!;
  try {
    installErrorCapture();
    if (APP_MODE === 'demo') {
      await initDb();
      await sesuaikanDemoLama();
      await mulaiBersama();
      await satukanBarcodeLama();
      await pindahkanGolonganLama();
      createRoot(root).render(<App />);
    } else {
      // Mode terpasang: database perangkat sendiri, data dari server induk.
      await initDb('apotek-pos');
      createRoot(root).render(<Boot><App /></Boot>);
    }
  } catch (e: any) {
    clientLog('error', 'gagal memulai', e);
    root.innerHTML = `<p style="font:16px system-ui;padding:24px;color:#c1121f">Gagal memulai: ${String(e?.message || e).replace(/</g, '&lt;')}</p>`;
  }
  // Service worker hanya di hosting biasa (di frame demo ditolak browser, tidak masalah).
  try {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !location.hostname.includes('claude')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  } catch { /* abaikan */ }
})();
