import { describe, it, expect } from 'vitest';
import { validatePush, validateLog, BadRequest, LIMITS } from '../server/validate.mjs';
import { row } from './helpers.mjs';

const bad = (body) => { try { validatePush(body); return null; } catch (e) { expect(e).toBeInstanceOf(BadRequest); return e; } };

describe('validasi kiriman', () => {
  it('menerima kiriman sah', () => {
    expect(validatePush({ changes: [{ t: 'products', r: row() }] })).toHaveLength(1);
  });
  it('menerima tabel categories (kategori barang)', () => {
    expect(validatePush({ changes: [{ t: 'categories', r: row({ nama: 'Susu' }) }] })).toHaveLength(1);
  });
  it('menolak bentuk salah, tabel asing, id kosong, waktu salah', () => {
    expect(bad({})).toBeTruthy();
    expect(bad({ changes: [{ t: 'hacker', r: row() }] }).detail[0]).toMatch(/tabel tidak dikenal/);
    expect(bad({ changes: [{ t: 'products', r: row({ id: '' }) }] }).detail[0]).toMatch(/id/);
    expect(bad({ changes: [{ t: 'products', r: row({ updatedAt: 'kemarin' }) }] }).detail[0]).toMatch(/updatedAt/);
    expect(bad({ changes: [{ t: 'products', r: row({ updatedAt: Date.now() + 3 * 86400_000 }) }] }).detail[0]).toMatch(/masa depan/);
  });
  it('menolak mutasi stok tanpa batch dan jurnal tidak seimbang', () => {
    expect(bad({ changes: [{ t: 'stockMoves', r: row({ deltaPcs: 1 }) }] }).detail[0]).toMatch(/batchId/);
    expect(bad({ changes: [{ t: 'journalEntries', r: row({ lines: [{ debit: 10 }, { kredit: 9 }] }) }] }).detail[0]).toMatch(/tidak seimbang/);
  });
  it('menolak kiriman terlalu banyak baris', () => {
    expect(bad({ changes: Array.from({ length: LIMITS.changesPerPush + 1 }, () => ({ t: 'products', r: row() })) }).message).toMatch(/maksimal/);
  });
  it('log perangkat dirapikan', () => {
    const [e] = validateLog({ entries: [{ level: 'aneh', msg: 'x'.repeat(900) }] });
    expect(e.level).toBe('info');
    expect(e.msg).toHaveLength(500);
  });
});
