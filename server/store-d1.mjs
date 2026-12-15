// Penyimpanan induk di Cloudflare D1, untuk demo bersama di Pages (node:sqlite tidak ada di Workers).
// Isinya setara SqliteStore (tabel, migrasi, aturan push/pull, hitung ulang stok dan cicilan), tetapi async.
// D1 tidak punya transaksi interaktif: semua tulis satu push dikirim dalam satu db.batch() (satu transaksi),
// dan nomor urut (seq) diambil dari meta di dalam SQL yang sama, jadi perangkat lain tidak pernah melihat celah urutan.
import { MIGRATIONS } from './migrations.mjs';
import { perluPenjaga, saringBarang } from './izin-barang.mjs';

const BASE = "(SELECT CAST(value AS INTEGER) FROM meta WHERE key = 'seq')";
const BUMP = "UPDATE meta SET value = CAST(value AS INTEGER) + json_array_length(?1) WHERE key = 'seq'";
const IDS = '(SELECT value FROM json_each(?1))';
const CHUNK_BYTES = 1_500_000; // batas satu nilai di D1 2 MB

export class D1Store {
  /** @param {any} db binding D1 (env.DB) */
  constructor(db) { this.db = db; this.schemaVersion = 0; }

  /** Buka penyimpanan: terapkan migrasi yang belum, siapkan penghitung urutan. */
  static async open(db) {
    const s = new D1Store(db);
    await s.migrate();
    await db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('seq', '0')").run();
    return s;
  }

  async migrate() {
    await this.db.prepare('CREATE TABLE IF NOT EXISTS schema_migrations (v INTEGER PRIMARY KEY, name TEXT, appliedAt INTEGER)').run();
    const done = new Set((await this.db.prepare('SELECT v FROM schema_migrations').all()).results.map((r) => r.v));
    for (const m of MIGRATIONS) {
      if (done.has(m.v)) continue;
      const stmts = m.sql.split(';').map((x) => x.trim()).filter(Boolean).map((x) => this.db.prepare(x));
      stmts.push(this.db.prepare('INSERT INTO schema_migrations (v, name, appliedAt) VALUES (?, ?, ?)').bind(m.v, m.name, Date.now()));
      try { await this.db.batch(stmts); } catch (e) { throw new Error(`Migrasi ${m.v} (${m.name}) gagal: ${e.message}`); }
    }
    this.schemaVersion = Math.max(0, ...MIGRATIONS.map((m) => m.v));
    return this.schemaVersion;
  }

  async meta(key, value) {
    if (value === undefined) return (await this.db.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first())?.value ?? null;
    await this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, String(value)).run();
    return value;
  }
  async isEmpty() { return (await this.db.prepare('SELECT COUNT(*) AS n FROM rows').first()).n === 0; }
  async headSeq() { return Number((await this.meta('seq')) || 0); }

  /**
   * Terima baris dari perangkat, aturannya sama dengan SqliteStore.push: perubahan terakhir (updatedAt) menang,
   * sisa stok batch dan terbayar faktur tidak diambil dari perangkat tetapi dihitung ulang di sini.
   */
  async push(changes, deviceId) {
    let list = changes.filter(({ t, r }) => t && r?.id && typeof r.updatedAt === 'number');
    if (!list.length) return { accepted: 0, kept: 0, seq: await this.headSeq() };
    // Data barang hanya diterima dari akun yang berizin; yang ditolak dikembalikan sebagai versi induk (null bila belum ada).
    const rejected = [];
    if (perluPenjaga(list)) {
      const { ok, ditolak } = saringBarang(list, { users: await this.all('users'), roles: await this.all('roles') });
      if (ditolak.length) {
        const baris = JSON.stringify(ditolak.map(({ t, r }) => [t, r.id]));
        const ada = new Map((await this.db.prepare("SELECT r.tbl, r.id, r.data FROM rows r JOIN json_each(?1) j ON r.tbl = json_extract(j.value, '$[0]') AND r.id = json_extract(j.value, '$[1]')").bind(baris).all()).results.map((x) => [x.tbl + '\u0000' + x.id, x]));
        for (const { t, r } of ditolak) { const c = ada.get(t + '\u0000' + r.id); rejected.push({ t, id: r.id, r: c ? JSON.parse(String(c.data)) : null }); }
      }
      list = ok;
      if (!list.length) return { accepted: 0, kept: 0, seq: await this.headSeq(), rejected };
    }
    const keys = JSON.stringify(list.map(({ t, r }) => [t, r.id]));
    const cur = new Map((await this.db.prepare("SELECT r.tbl, r.id, r.data, r.updatedAt FROM rows r JOIN json_each(?1) j ON r.tbl = json_extract(j.value, '$[0]') AND r.id = json_extract(j.value, '$[1]')").bind(keys).all())
      .results.map((x) => [x.tbl + '\u0000' + x.id, x]));
    const out = [], batches = new Set(), purchases = new Set();
    let kept = 0;
    for (const { t, r } of list) {
      const c = cur.get(t + '\u0000' + r.id);
      if (c && c.updatedAt > r.updatedAt) { kept++; continue; }
      const row = { ...r, syncStatus: 'synced' };
      if (t === 'stockBatches' && c) row.qtyPcs = JSON.parse(String(c.data)).qtyPcs; // dihitung ulang di bawah
      if (t === 'purchases' && c) row.terbayar = JSON.parse(String(c.data)).terbayar;
      out.push({ t, id: r.id, data: JSON.stringify(row), u: r.updatedAt, d: deviceId || r.deviceId || null });
      if (t === 'stockMoves' && r.batchId) batches.add(r.batchId);
      if (t === 'stockBatches') batches.add(r.id);
      if (t === 'payablePayments' && r.purchaseId) purchases.add(r.purchaseId);
      if (t === 'purchases') purchases.add(r.id);
    }
    const stmts = [];
    for (const part of chunks(out)) {
      const j = JSON.stringify(part);
      stmts.push(this.db.prepare(`INSERT INTO rows (tbl, id, data, updatedAt, seq, deviceId)
        SELECT json_extract(j.value, '$.t'), json_extract(j.value, '$.id'), json_extract(j.value, '$.data'), json_extract(j.value, '$.u'), ${BASE} + j.key + 1, json_extract(j.value, '$.d')
        FROM json_each(?1) j WHERE true
        ON CONFLICT(tbl, id) DO UPDATE SET data = excluded.data, updatedAt = excluded.updatedAt, seq = excluded.seq, deviceId = excluded.deviceId
        WHERE excluded.updatedAt >= rows.updatedAt`).bind(j));
      stmts.push(this.db.prepare(BUMP).bind(j));
    }
    if (batches.size) stmts.push(...this.recomputeBatches([...batches]));
    if (purchases.size) stmts.push(...this.recomputePurchases([...purchases]));
    if (stmts.length) await this.db.batch(stmts);
    return { accepted: out.length, kept, seq: await this.headSeq(), rejected };
  }

  /** Sisa stok batch = jumlah semua mutasi batch itu. Pernyataan untuk db.batch. */
  recomputeBatches(ids) {
    const j = JSON.stringify(ids);
    const qty = "(SELECT COALESCE(SUM(json_extract(m.data, '$.deltaPcs')), 0) FROM rows m WHERE m.tbl = 'stockMoves' AND json_extract(m.data, '$.batchId') = b.id)";
    return [
      this.db.prepare(`UPDATE rows SET data = json_set(rows.data, '$.qtyPcs', c.qty), seq = ${BASE} + c.rn
        FROM (SELECT b.id, ${qty} AS qty, row_number() OVER () AS rn FROM rows b WHERE b.tbl = 'stockBatches' AND b.id IN ${IDS}) AS c
        WHERE rows.tbl = 'stockBatches' AND rows.id = c.id AND json_extract(rows.data, '$.qtyPcs') IS NOT c.qty`).bind(j),
      this.db.prepare(BUMP).bind(j),
      this.db.prepare(`INSERT INTO flags (tbl, id, kind, detail, createdAt)
        SELECT 'stockBatches', id, 'stok-minus', json_object('productId', json_extract(data, '$.productId'), 'qtyPcs', json_extract(data, '$.qtyPcs')), ?2
        FROM rows WHERE tbl = 'stockBatches' AND id IN ${IDS} AND json_extract(data, '$.qtyPcs') < 0
        ON CONFLICT(tbl, id, kind) DO UPDATE SET detail = excluded.detail`).bind(j, Date.now()),
      this.db.prepare(`DELETE FROM flags WHERE tbl = 'stockBatches' AND kind = 'stok-minus' AND id IN
        (SELECT id FROM rows WHERE tbl = 'stockBatches' AND id IN ${IDS} AND json_extract(data, '$.qtyPcs') >= 0)`).bind(j),
    ];
  }

  /** Terbayar faktur tempo = jumlah cicilan; status lunas mengikuti (faktur batal tetap batal). */
  recomputePurchases(ids) {
    const j = JSON.stringify(ids);
    const status = "CASE WHEN json_extract(rows.data, '$.status') = 'void' THEN 'void' WHEN c.paid >= json_extract(rows.data, '$.total') THEN 'lunas' WHEN c.paid > 0 THEN 'sebagian' ELSE 'belum' END";
    return [
      this.db.prepare(`UPDATE rows SET data = json_set(rows.data, '$.terbayar', c.paid, '$.status', ${status}), seq = ${BASE} + c.rn
        FROM (SELECT p.id, row_number() OVER () AS rn,
          (SELECT COALESCE(SUM(json_extract(x.data, '$.jumlah')), 0) FROM rows x WHERE x.tbl = 'payablePayments' AND json_extract(x.data, '$.purchaseId') = p.id) AS paid
          FROM rows p WHERE p.tbl = 'purchases' AND p.id IN ${IDS} AND json_extract(p.data, '$.metode') = 'tempo') AS c
        WHERE rows.tbl = 'purchases' AND rows.id = c.id
          AND (json_extract(rows.data, '$.terbayar') IS NOT c.paid OR json_extract(rows.data, '$.status') IS NOT ${status})`).bind(j),
      this.db.prepare(BUMP).bind(j),
    ];
  }

  async pull(since = 0, limit = 1000) {
    const rows = (await this.db.prepare('SELECT tbl, data, seq FROM rows WHERE seq > ? ORDER BY seq LIMIT ?').bind(Number(since) || 0, limit).all()).results;
    const last = rows.length ? rows[rows.length - 1].seq : Number(since) || 0;
    return { rows: rows.map((x) => ({ t: x.tbl, r: JSON.parse(String(x.data)) })), next: last, more: rows.length === limit };
  }

  async flags() { return (await this.db.prepare('SELECT * FROM flags ORDER BY createdAt DESC LIMIT 200').all()).results; }

  // ---- perangkat ----
  async addDevice(token, name, code) { await this.db.prepare('INSERT INTO devices (token, name, code, createdAt, lastSeen) VALUES (?, ?, ?, ?, ?)').bind(token, name, code, Date.now(), Date.now()).run(); }
  async device(token) {
    const d = await this.db.prepare('SELECT * FROM devices WHERE token = ? AND revoked = 0').bind(token).first();
    if (d) await this.db.prepare('UPDATE devices SET lastSeen = ? WHERE token = ?').bind(Date.now(), token).run();
    return d;
  }
  async devices() { return (await this.db.prepare('SELECT name, code, createdAt, lastSeen, revoked FROM devices ORDER BY createdAt').all()).results; }
  async deviceCount() { return (await this.db.prepare('SELECT COUNT(*) AS n FROM devices WHERE revoked = 0').first()).n; }
  async revokeDevice(code) { return (await this.db.prepare('UPDATE devices SET revoked = 1 WHERE code = ?').bind(code).run()).meta.changes > 0; }

  // ---- log perangkat ----
  async clientLogs(limit = 200) { return (await this.db.prepare('SELECT * FROM client_logs ORDER BY id DESC LIMIT ?').bind(limit).all()).results; }
  async clientLogMany(device, entries) {
    if (!entries.length) return;
    await this.db.batch(entries.map((e) => this.db.prepare('INSERT INTO client_logs (at, device, level, msg, detail) VALUES (?, ?, ?, ?, ?)')
      .bind(Date.now(), device, e.level, String(e.msg).slice(0, 500), e.detail ? JSON.stringify(e.detail).slice(0, 4000) : null)));
  }

  /** Semua baris satu tabel (untuk pemeriksaan data dan cek PIN reset). */
  async all(tbl) { return (await this.db.prepare('SELECT data FROM rows WHERE tbl = ?').bind(tbl).all()).results.map((x) => JSON.parse(String(x.data))); }

  /**
   * Kosongkan data apotek untuk semua perangkat. storeId baru membuat perangkat lain tahu datanya harus dibuang.
   * Nomor urut tidak diulang dari nol, dan perangkat yang sudah tersambung tetap tersambung.
   */
  async reset(newStoreId) {
    await this.db.batch([
      this.db.prepare('DELETE FROM rows'),
      this.db.prepare('DELETE FROM flags'),
      this.db.prepare('DELETE FROM client_logs'),
      this.db.prepare("INSERT INTO meta (key, value) VALUES ('storeId', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(newStoreId),
    ]);
  }
}

/** Pecah baris supaya satu nilai JSON tidak melewati batas ukuran D1. */
function chunks(out) {
  const parts = []; let cur = [], size = 0;
  for (const x of out) {
    const n = x.data.length + 100;
    if (cur.length && size + n > CHUNK_BYTES) { parts.push(cur); cur = []; size = 0; }
    cur.push(x); size += n;
  }
  if (cur.length) parts.push(cur);
  return parts;
}
