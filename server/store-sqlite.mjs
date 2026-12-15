// Penyimpanan induk berbasis file SQLite (node:sqlite, bawaan Node 22.13+ dan Electron 35+).
// Dipakai mode desktop dan mini server, dan cukup untuk cloud tahap awal (satu apotek per server).
// Baris disimpan sebagai dokumen JSON per tabel, jadi tabel baru di aplikasi tidak butuh migrasi.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { migrate } from './migrations.mjs';
import { perluPenjaga, saringBarang } from './izin-barang.mjs';

/** Tabel transaksi: selalu baris baru, ID unik, tidak pernah bentrok. */
export const APPEND_ONLY = new Set(['stockMoves', 'sales', 'returns', 'payablePayments', 'journalEntries', 'changeLogs', 'activityLogs', 'productions', 'stockOpnames', 'reports', 'vouchers']);

export class SqliteStore {
  constructor(file, { log = null } = {}) {
    mkdirSync(dirname(file), { recursive: true });
    this.file = file;
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
    this.schemaVersion = migrate(this.db, log);
    this.q = {
      get: this.db.prepare('SELECT data, updatedAt FROM rows WHERE tbl = ? AND id = ?'),
      put: this.db.prepare('INSERT INTO rows (tbl, id, data, updatedAt, seq, deviceId) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(tbl, id) DO UPDATE SET data = excluded.data, updatedAt = excluded.updatedAt, seq = excluded.seq, deviceId = excluded.deviceId'),
      since: this.db.prepare('SELECT tbl, data, seq FROM rows WHERE seq > ? ORDER BY seq LIMIT ?'),
      maxSeq: this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM rows'),
      count: this.db.prepare('SELECT COUNT(*) AS n FROM rows'),
      movesOfBatch: this.db.prepare("SELECT data FROM rows WHERE tbl = 'stockMoves' AND json_extract(data, '$.batchId') = ?"),
      paysOfPurchase: this.db.prepare("SELECT data FROM rows WHERE tbl = 'payablePayments' AND json_extract(data, '$.purchaseId') = ?"),
      metaGet: this.db.prepare('SELECT value FROM meta WHERE key = ?'),
      metaSet: this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
      flag: this.db.prepare('INSERT INTO flags (tbl, id, kind, detail, createdAt) VALUES (?, ?, ?, ?, ?) ON CONFLICT(tbl, id, kind) DO UPDATE SET detail = excluded.detail'),
      unflag: this.db.prepare('DELETE FROM flags WHERE tbl = ? AND id = ? AND kind = ?'),
      flags: this.db.prepare('SELECT * FROM flags ORDER BY createdAt DESC LIMIT 200'),
      devGet: this.db.prepare('SELECT * FROM devices WHERE token = ? AND revoked = 0'),
      logPut: this.db.prepare('INSERT INTO client_logs (at, device, level, msg, detail) VALUES (?, ?, ?, ?, ?)'),
      logList: this.db.prepare('SELECT * FROM client_logs ORDER BY id DESC LIMIT ?'),
      allOf: this.db.prepare('SELECT data FROM rows WHERE tbl = ?'),
      devPut: this.db.prepare('INSERT INTO devices (token, name, code, createdAt, lastSeen) VALUES (?, ?, ?, ?, ?)'),
      devSeen: this.db.prepare('UPDATE devices SET lastSeen = ? WHERE token = ?'),
      devList: this.db.prepare('SELECT name, code, createdAt, lastSeen, revoked FROM devices ORDER BY createdAt'),
      devCount: this.db.prepare('SELECT COUNT(*) AS n FROM devices WHERE revoked = 0'),
      devRevoke: this.db.prepare('UPDATE devices SET revoked = 1 WHERE code = ?'),
    };
  }

  meta(key, value) {
    if (value === undefined) return this.q.metaGet.get(key)?.value ?? null;
    this.q.metaSet.run(key, String(value));
    return value;
  }
  nextSeq() { const s = Number(this.meta('seq') || this.q.maxSeq.get().s) + 1; this.meta('seq', s); return s; }
  isEmpty() { return this.q.count.get().n === 0; }
  headSeq() { return Number(this.meta('seq') || 0); }

  /**
   * Terima baris dari perangkat. Data master: perubahan terakhir (updatedAt) menang.
   * Tabel transaksi: baris yang sudah ada tidak diubah kecuali field yang memang boleh berubah
   * (mis. status void, jumlah cetak) — di sini tetap LWW karena perubahannya juga lewat updatedAt.
   * Setelah itu angka turunan dihitung ulang di server.
   */
  push(changes, deviceId) {
    const touchedBatches = new Set(), touchedPurchases = new Set();
    let accepted = 0, kept = 0;
    // Data barang hanya diterima dari akun yang berizin; yang ditolak dikembalikan sebagai versi induk (null bila belum ada).
    const rejected = [];
    if (perluPenjaga(changes)) {
      const { ok, ditolak } = saringBarang(changes.filter(({ t, r }) => t && r?.id && typeof r.updatedAt === 'number'), { users: this.all('users'), roles: this.all('roles') });
      for (const { t, r } of ditolak) { const c = this.q.get.get(t, r.id); rejected.push({ t, id: r.id, r: c ? JSON.parse(String(c.data)) : null }); }
      changes = ok;
    }
    this.db.exec('BEGIN');
    try {
      for (const { t, r } of changes) {
        if (!t || !r?.id || typeof r.updatedAt !== 'number') continue;
        const cur = this.q.get.get(t, r.id);
        if (cur && cur.updatedAt > r.updatedAt) { kept++; continue; }
        const row = { ...r, syncStatus: 'synced' };
        if (t === 'stockBatches' && cur) row.qtyPcs = JSON.parse(String(cur.data)).qtyPcs; // dihitung ulang di bawah
        if (t === 'purchases' && cur) { const c = JSON.parse(String(cur.data)); row.terbayar = c.terbayar; }
        this.q.put.run(t, r.id, JSON.stringify(row), r.updatedAt, this.nextSeq(), deviceId || r.deviceId || null);
        accepted++;
        if (t === 'stockMoves' && r.batchId) touchedBatches.add(r.batchId);
        if (t === 'stockBatches') touchedBatches.add(r.id);
        if (t === 'payablePayments' && r.purchaseId) touchedPurchases.add(r.purchaseId);
        if (t === 'purchases') touchedPurchases.add(r.id);
      }
      for (const id of touchedBatches) this.recomputeBatch(id);
      for (const id of touchedPurchases) this.recomputePurchase(id);
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
    return { accepted, kept, seq: this.headSeq(), rejected };
  }

  /** Sisa stok batch = jumlah semua mutasi batch itu. Dua kasir offline tidak saling menimpa. */
  recomputeBatch(batchId) {
    const cur = this.q.get.get('stockBatches', batchId);
    if (!cur) return;
    const qty = this.q.movesOfBatch.all(batchId).reduce((s, x) => s + (JSON.parse(String(x.data)).deltaPcs || 0), 0);
    const b = JSON.parse(String(cur.data));
    if (b.qtyPcs !== qty) {
      b.qtyPcs = qty;
      this.q.put.run('stockBatches', batchId, JSON.stringify(b), b.updatedAt, this.nextSeq(), b.deviceId || null);
    }
    if (qty < 0) this.q.flag.run('stockBatches', batchId, 'stok-minus', JSON.stringify({ productId: b.productId, qtyPcs: qty }), Date.now());
    else this.q.unflag.run('stockBatches', batchId, 'stok-minus');
  }

  /** Terbayar faktur = jumlah cicilan; status lunas mengikuti. */
  recomputePurchase(purchaseId) {
    const cur = this.q.get.get('purchases', purchaseId);
    if (!cur) return;
    const p = JSON.parse(String(cur.data));
    if (p.metode !== 'tempo') return;
    const paid = this.q.paysOfPurchase.all(purchaseId).reduce((s, x) => s + (JSON.parse(String(x.data)).jumlah || 0), 0);
    const status = paid >= p.total ? 'lunas' : paid > 0 ? 'sebagian' : 'belum';
    if (p.terbayar !== paid || (p.status !== status && p.status !== 'void')) {
      p.terbayar = paid; if (p.status !== 'void') p.status = status;
      this.q.put.run('purchases', purchaseId, JSON.stringify(p), p.updatedAt, this.nextSeq(), p.deviceId || null);
    }
  }

  pull(since = 0, limit = 1000) {
    const rows = this.q.since.all(Number(since) || 0, limit);
    const last = rows.length ? rows[rows.length - 1].seq : Number(since) || 0;
    return { rows: rows.map((x) => ({ t: x.tbl, r: JSON.parse(String(x.data)) })), next: last, more: rows.length === limit };
  }

  flags() { return this.q.flags.all(); }

  // ---- perangkat ----
  addDevice(token, name, code) { this.q.devPut.run(token, name, code, Date.now(), Date.now()); }
  device(token) { const d = this.q.devGet.get(token); if (d) this.q.devSeen.run(Date.now(), token); return d; }
  devices() { return this.q.devList.all(); }
  deviceCount() { return this.q.devCount.get().n; }

  revokeDevice(code) { return this.q.devRevoke.run(code).changes > 0; }

  // ---- log perangkat ----
  clientLog(device, level, msg, detail) { this.q.logPut.run(Date.now(), device, level, String(msg).slice(0, 500), detail ? JSON.stringify(detail).slice(0, 4000) : null); }
  clientLogs(limit = 200) { return this.q.logList.all(limit); }

  /** Semua baris satu tabel (untuk pemeriksaan data). */
  all(tbl) { return this.q.allOf.all(tbl).map((x) => JSON.parse(String(x.data))); }

  // ---- backup ----
  /** Salinan file database yang konsisten (VACUUM INTO), aman saat aplikasi berjalan. */
  backupTo(file) {
    mkdirSync(dirname(file), { recursive: true });
    rmSync(file, { force: true });
    this.db.prepare('VACUUM INTO ?').run(file);
    return file;
  }
  /** Backup harian ke folder, simpan `keep` salinan terakhir. */
  dailyBackup(dir, keep = 14) {
    const d = new Date();
    const name = `apotek-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.db`;
    const file = join(dir, name);
    this.backupTo(file);
    const all = readdirSync(dir).filter((f) => /^apotek-\d{8}\.db$/.test(f)).sort();
    for (const f of all.slice(0, Math.max(0, all.length - keep))) rmSync(join(dir, f), { force: true });
    return file;
  }
  close() { this.db.close(); }
}
