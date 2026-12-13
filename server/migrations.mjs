// Migrasi skema berversi untuk database induk (SQLite).
// Aturan: jangan pernah mengubah migrasi yang sudah dirilis; tambahkan nomor baru di akhir.
// Data aplikasi disimpan sebagai dokumen JSON per baris (tabel `rows`), jadi menambah kolom/field
// di aplikasi tidak butuh migrasi. Migrasi hanya untuk struktur server: indeks, tabel bantu.
export const MIGRATIONS = [
  {
    v: 1, name: 'dasar',
    sql: `
      CREATE TABLE rows (
        tbl TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL CHECK (json_valid(data)),
        updatedAt INTEGER NOT NULL, seq INTEGER NOT NULL, deviceId TEXT,
        PRIMARY KEY (tbl, id));
      CREATE UNIQUE INDEX rows_seq ON rows(seq);
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE devices (
        token TEXT PRIMARY KEY, name TEXT, code TEXT UNIQUE, createdAt INTEGER, lastSeen INTEGER, revoked INTEGER DEFAULT 0);
      CREATE TABLE flags (
        tbl TEXT, id TEXT, kind TEXT, detail TEXT, createdAt INTEGER, PRIMARY KEY (tbl, id, kind));`,
  },
  {
    v: 2, name: 'indeks-hitung-ulang',
    // Indeks ekspresi supaya hitung ulang stok & cicilan tidak memindai semua baris.
    sql: `
      CREATE INDEX rows_move_batch ON rows(json_extract(data, '$.batchId')) WHERE tbl = 'stockMoves';
      CREATE INDEX rows_pay_purchase ON rows(json_extract(data, '$.purchaseId')) WHERE tbl = 'payablePayments';
      CREATE INDEX rows_tbl_updated ON rows(tbl, updatedAt);`,
  },
  {
    v: 3, name: 'log-perangkat',
    // Error dan peringatan yang dikirim perangkat saat online.
    sql: `
      CREATE TABLE client_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, device TEXT, level TEXT, msg TEXT, detail TEXT);
      CREATE INDEX client_logs_at ON client_logs(at);`,
  },
];

export function migrate(db, log = null) {
  const info = (msg, d) => (typeof log === 'function' ? log('info', msg, d) : log?.info?.(msg, d));
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (v INTEGER PRIMARY KEY, name TEXT, appliedAt INTEGER)');
  const done = new Set(db.prepare('SELECT v FROM schema_migrations').all().map((r) => r.v));
  for (const m of MIGRATIONS) {
    if (done.has(m.v)) continue;
    db.exec('BEGIN');
    try {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (v, name, appliedAt) VALUES (?, ?, ?)').run(m.v, m.name, Date.now());
      db.exec('COMMIT');
      info('migrasi diterapkan', { v: m.v, name: m.name });
    } catch (e) { db.exec('ROLLBACK'); throw new Error(`Migrasi ${m.v} (${m.name}) gagal: ${e.message}`); }
  }
  return Math.max(0, ...MIGRATIONS.map((m) => m.v));
}
