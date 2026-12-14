/*
 * Log di perangkat: error yang tidak tertangkap, error sinkron, dan peringatan aturan bisnis.
 * Disimpan antre di penyimpanan lokal (maks 200), dikirim ke server saat sinkron berikutnya.
 * Di mode demo hanya disimpan lokal dan tampil di konsol.
 */
import { store } from '../db';

export type LogEntry = { level: 'error' | 'warn' | 'info'; msg: string; detail?: any; at: number };
const KEY = 'apotek.logQueue';
const MAX = 200;

function read(): LogEntry[] { try { return JSON.parse(store.get(KEY) || '[]'); } catch { return []; } }
function write(q: LogEntry[]) { store.set(KEY, JSON.stringify(q.slice(-MAX))); }

export function clientLog(level: LogEntry['level'], msg: string, detail?: any) {
  const e: LogEntry = { level, msg: String(msg).slice(0, 500), detail: detail === undefined ? undefined : safe(detail), at: Date.now() };
  write([...read(), e]);
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.info)('[apotek]', msg, detail ?? '');
}
export function takeLogs(n = 100) { return read().slice(0, n); }
export function dropLogs(n: number) { write(read().slice(n)); }
export function clearLogs() { write([]); }
export function pendingLogCount() { return read().length; }

function safe(d: any) {
  if (d instanceof Error) return { message: d.message, stack: d.stack?.split('\n').slice(0, 8).join('\n') };
  try { return JSON.parse(JSON.stringify(d)); } catch { return String(d); }
}

let installed = false;
/** Pasang penangkap error global. Aman dipanggil berkali-kali. */
export function installErrorCapture() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (ev) => clientLog('error', ev.message || 'error', { src: ev.filename, line: ev.lineno, col: ev.colno, stack: ev.error?.stack?.split('\n').slice(0, 8).join('\n'), page: location.hash }));
  window.addEventListener('unhandledrejection', (ev) => clientLog('error', 'promise ditolak: ' + (ev.reason?.message || String(ev.reason)), { stack: ev.reason?.stack?.split('\n').slice(0, 8).join('\n'), page: location.hash }));
}
