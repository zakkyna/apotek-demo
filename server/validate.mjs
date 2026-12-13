// Validasi semua masukan dari perangkat sebelum menyentuh database.
import { TABLE_NAMES } from '../shared/schema.mjs';

const KNOWN = new Set(TABLE_NAMES);
export const LIMITS = { changesPerPush: 2000, rowBytes: 200_000, bodyBytes: 8_000_000, logEntries: 100 };

export class BadRequest extends Error { constructor(msg, detail) { super(msg); this.status = 400; this.detail = detail; } }

export function validatePush(body) {
  if (!body || !Array.isArray(body.changes)) throw new BadRequest('changes harus berupa daftar');
  if (body.changes.length > LIMITS.changesPerPush) throw new BadRequest(`maksimal ${LIMITS.changesPerPush} baris per kiriman`);
  const errors = [];
  body.changes.forEach((c, i) => {
    const where = `changes[${i}]`;
    if (!c || typeof c !== 'object') return errors.push(`${where}: bukan objek`);
    if (!KNOWN.has(c.t)) return errors.push(`${where}: tabel tidak dikenal "${String(c.t).slice(0, 40)}"`);
    const r = c.r;
    if (!r || typeof r !== 'object' || Array.isArray(r)) return errors.push(`${where}: baris kosong`);
    if (typeof r.id !== 'string' || !r.id || r.id.length > 100) errors.push(`${where}: id tidak sah`);
    if (!Number.isFinite(r.updatedAt) || r.updatedAt <= 0) errors.push(`${where}: updatedAt tidak sah`);
    if (r.updatedAt > Date.now() + 24 * 3600_000) errors.push(`${where}: updatedAt di masa depan (jam perangkat salah?)`);
    if (JSON.stringify(r).length > LIMITS.rowBytes) errors.push(`${where}: baris terlalu besar`);
    if (c.t === 'stockMoves' && (!Number.isFinite(r.deltaPcs) || typeof r.batchId !== 'string')) errors.push(`${where}: mutasi stok tanpa batchId/deltaPcs`);
    if (c.t === 'journalEntries') {
      if (!Array.isArray(r.lines)) errors.push(`${where}: jurnal tanpa baris`);
      else {
        const d = r.lines.reduce((s, l) => s + (l.debit || 0), 0), k = r.lines.reduce((s, l) => s + (l.kredit || 0), 0);
        if (Math.abs(d - k) > 0.5) errors.push(`${where}: jurnal tidak seimbang (debit ${d}, kredit ${k})`);
      }
    }
  });
  if (errors.length) throw new BadRequest('data tidak sah', errors.slice(0, 20));
  return body.changes;
}

export function validateLog(body) {
  if (!body || !Array.isArray(body.entries)) throw new BadRequest('entries harus berupa daftar');
  return body.entries.slice(0, LIMITS.logEntries).map((e) => ({
    level: ['error', 'warn', 'info'].includes(e?.level) ? e.level : 'info',
    msg: String(e?.msg ?? '').slice(0, 500),
    detail: e?.detail ?? null,
    at: Number.isFinite(e?.at) ? e.at : Date.now(),
  }));
}
