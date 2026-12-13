// Aplikasi desktop (Electron). Menjalankan server induk di dalam PC ini, database SQLite di folder data
// pengguna, lalu membuka tampilan dari http://127.0.0.1 (localhost = konteks aman, jadi printer
// Bluetooth/USB dan service worker tetap jalan).
import { app, BrowserWindow, ipcMain, dialog, shell, session, Menu } from 'electron';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createApp } from '../server/app.mjs';
import { createLogger } from '../server/log.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.APOTEK_PORT || 5180);
const dataDir = process.env.APOTEK_DATA_DIR || join(app.getPath('userData'), 'data');
mkdirSync(dataDir, { recursive: true });
const cfgFile = join(dataDir, 'desktop.json');
const cfg = existsSync(cfgFile) ? JSON.parse(readFileSync(cfgFile, 'utf8')) : { allowLan: false };
const saveCfg = () => writeFileSync(cfgFile, JSON.stringify(cfg, null, 2));
const log = createLogger({ dir: join(dataDir, 'logs') });

process.on('uncaughtException', (e) => log.error('desktop: uncaughtException', { error: e }));
process.on('unhandledRejection', (e) => log.error('desktop: unhandledRejection', { error: e }));

if (!app.requestSingleInstanceLock()) app.quit();

let srv = null, win = null, port = PORT;

async function startServer() {
  srv = createApp({ mode: 'desktop', dataDir, staticDir: join(here, '..', 'dist-app'), log });
  const host = cfg.allowLan ? '0.0.0.0' : '127.0.0.1';
  try { port = await srv.listen(PORT, host); }
  catch (e) {
    if (e.code !== 'EADDRINUSE' || cfg.allowLan) throw e;
    log.warn('port dipakai program lain, pakai port acak', { port: PORT });
    port = await srv.listen(0, host);
  }
}

function relisten(host) {
  return new Promise((ok, fail) => {
    srv.server.close(() => {
      srv.server.once('error', fail);
      srv.server.listen(port, host, () => { log.info('server mendengar ulang', { host, port }); ok(); });
    });
    srv.server.closeAllConnections?.();
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 360, title: 'Apotek', backgroundColor: '#f4f7f5',
    webPreferences: { preload: join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadURL(`http://127.0.0.1:${port}/`);
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url) && !url.startsWith(`http://127.0.0.1:${port}`)) shell.openExternal(url); return { action: 'deny' }; });
  if (process.env.APOTEK_SMOKE) smoke(win, process.env.APOTEK_SMOKE);
  win.webContents.on('render-process-gone', (_e, d) => log.error('tampilan berhenti', d));
  win.webContents.on('console-message', (e) => { if (e.level === 'error') log.warn('konsol tampilan', { msg: e.message?.slice(0, 500) }); });

  // Web Bluetooth: Electron tidak punya pemilih bawaan. Pilih printer pertama yang ditemukan.
  let btTimer = null;
  win.webContents.on('select-bluetooth-device', (event, devices, callback) => {
    event.preventDefault();
    const pick = devices.find((d) => /print|pos|thermal|rpp|mtp|bt/i.test(d.deviceName)) || devices[0];
    if (pick) { clearTimeout(btTimer); btTimer = null; callback(pick.deviceId); }
    else if (!btTimer) btTimer = setTimeout(() => { btTimer = null; callback(''); }, 15000);
  });
}

app.whenReady().then(async () => {
  if (!process.env.APOTEK_DEVTOOLS) Menu.setApplicationMenu(null);
  const ses = session.defaultSession;
  const ours = (origin) => origin?.startsWith(`http://127.0.0.1:${port}`);
  ses.setPermissionCheckHandler((_wc, perm, origin) => ours(origin) && ['usb', 'serial', 'bluetooth', 'hid', 'clipboard-sanitized-write', 'media'].includes(perm));
  ses.setDevicePermissionHandler((d) => ours(d.origin));
  ses.on('select-usb-device', (event, details, callback) => { event.preventDefault(); callback(details.deviceList[0]?.deviceId); });
  ses.on('select-serial-port', (event, list, _wc, callback) => { event.preventDefault(); callback(list[0]?.portId || ''); });

  try { await startServer(); }
  catch (e) {
    log.error('server desktop gagal mulai', { error: e });
    dialog.showErrorBox('Apotek tidak bisa dibuka', `Server di PC ini gagal mulai: ${e.message}\nLog: ${join(dataDir, 'logs')}`);
    app.quit(); return;
  }
  createWindow();
  log.info('aplikasi desktop dibuka', { version: app.getVersion(), electron: process.versions.electron, port, dataDir, allowLan: cfg.allowLan });
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', async () => { try { await srv?.close(); } catch { /* abaikan */ } app.quit(); });

// ---- jembatan ke tampilan (lihat preload.cjs) ----
ipcMain.handle('apotek:listPrinters', async () => (await win.webContents.getPrintersAsync()).map((p) => ({ name: p.name, isDefault: !!p.isDefault })));
ipcMain.handle('apotek:printHtml', async (_e, html, opts = {}) => {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(String(html)));
    return await new Promise((ok) => w.webContents.print({ silent: true, deviceName: opts.deviceName || undefined, printBackground: false, margins: { marginType: 'none' } }, (success, reason) => {
      if (!success) log.warn('cetak gagal', { printer: opts.deviceName, reason });
      ok({ ok: success, error: success ? undefined : reason });
    }));
  } finally { w.destroy(); }
});
ipcMain.handle('apotek:saveBackup', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Simpan backup data apotek', defaultPath: `apotek-backup-${new Date().toISOString().slice(0, 10)}.db`, filters: [{ name: 'Backup apotek', extensions: ['db'] }] });
  if (r.canceled || !r.filePath) return { ok: false };
  try { srv.store.backupTo(r.filePath); log.info('backup disimpan', { file: r.filePath }); return { ok: true, file: r.filePath }; }
  catch (e) { log.error('backup gagal', { error: e }); return { ok: false, error: e.message }; }
});
ipcMain.handle('apotek:openDataFolder', () => shell.openPath(dataDir));
ipcMain.handle('apotek:getAllowLan', () => !!cfg.allowLan);
ipcMain.handle('apotek:setAllowLan', async (_e, v) => {
  try { await relisten(v ? '0.0.0.0' : '127.0.0.1'); cfg.allowLan = !!v; saveCfg(); return { ok: true }; }
  catch (e) { log.error('ubah izin LAN gagal', { error: e }); return { ok: false, error: e.message }; }
});

// Uji asap otomatis (dipakai CI / pengembang): buka aplikasi, simpan tangkapan layar dan teks, lalu tutup.
function smoke(w, out) {
  w.webContents.once('did-finish-load', () => setTimeout(async () => {
    try {
      if (process.env.APOTEK_SMOKE_JS) { await w.webContents.executeJavaScript(process.env.APOTEK_SMOKE_JS); await new Promise((r) => setTimeout(r, 4000)); }
      const text = await w.webContents.executeJavaScript('document.body.innerText');
      const img = await w.webContents.capturePage();
      writeFileSync(out + '.png', img.toPNG());
      writeFileSync(out + '.txt', text);
      console.log('SMOKE_OK');
    } catch (e) { console.log('SMOKE_FAIL', e.message); }
    app.quit();
  }, Number(process.env.APOTEK_SMOKE_WAIT || 6000)));
}
