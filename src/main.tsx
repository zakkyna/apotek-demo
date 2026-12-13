import React from 'react';
import { createRoot } from 'react-dom/client';
import { initDb } from './db';
import { seedIfEmpty, refreshOldDemo } from './seed';
import App from './App';
import { APP_MODE } from './platform/host';
import { Boot } from './pages/Connect';
import { installErrorCapture, clientLog } from './platform/clientLog';
import '@fontsource/atkinson-hyperlegible/latin-400.css';
import '@fontsource/atkinson-hyperlegible/latin-700.css';
import './styles.css';

(async () => {
  const root = document.getElementById('root')!;
  try {
    installErrorCapture();
    if (APP_MODE === 'demo') {
      await initDb();
      root.innerHTML = '<p style="font:16px system-ui;padding:24px">Menyiapkan data contoh…</p>';
      await seedIfEmpty();
      await refreshOldDemo();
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
