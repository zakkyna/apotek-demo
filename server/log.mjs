// Log terstruktur: satu baris JSON per kejadian, file per hari di <dataDir>/logs, ikut tampil di konsol.
// Contoh baris: {"at":"2026-12-12T10:00:00.000Z","level":"info","msg":"sync push","device":"ABC","n":12}
import { appendFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

export function createLogger({ dir = null, level = process.env.LOG_LEVEL || 'info', keepDays = 30, console: toConsole = true } = {}) {
  if (dir) mkdirSync(dir, { recursive: true });
  const min = LEVELS[level] ?? 20;
  let lastPrune = '';
  function write(lvl, msg, fields = {}) {
    if ((LEVELS[lvl] ?? 20) < min) return;
    const at = new Date();
    const line = JSON.stringify({ at: at.toISOString(), level: lvl, msg, ...fields }, (_k, v) => (v instanceof Error ? { message: v.message, stack: v.stack } : v));
    if (toConsole) (lvl === 'error' ? process.stderr : process.stdout).write(line + '\n');
    if (!dir) return;
    const day = at.toISOString().slice(0, 10);
    try {
      appendFileSync(join(dir, `server-${day}.log`), line + '\n');
      if (lastPrune !== day) { lastPrune = day; prune(dir, keepDays); }
    } catch { /* log tidak boleh menjatuhkan server */ }
  }
  const log = (lvl, msg, f) => write(lvl, msg, f);
  log.debug = (m, f) => write('debug', m, f);
  log.info = (m, f) => write('info', m, f);
  log.warn = (m, f) => write('warn', m, f);
  log.error = (m, f) => write('error', m, f);
  log.dir = dir;
  return log;
}

function prune(dir, keepDays) {
  const files = readdirSync(dir).filter((f) => /^server-\d{4}-\d{2}-\d{2}\.log$/.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - keepDays))) rmSync(join(dir, f), { force: true });
}
