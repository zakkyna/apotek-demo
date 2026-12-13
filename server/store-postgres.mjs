// KERANGKA, belum dibuat. Untuk cloud dengan banyak apotek dalam satu server.
// Antarmukanya sama dengan SqliteStore: push(changes, deviceId), pull(since, limit), meta(), devices, backup.
// Rancangan tabel (satu skema untuk semua apotek, dipisah tenant_id):
//
//   CREATE TABLE rows (
//     tenant_id uuid NOT NULL, tbl text NOT NULL, id text NOT NULL,
//     data jsonb NOT NULL, updated_at bigint NOT NULL, seq bigint NOT NULL, device_id text,
//     PRIMARY KEY (tenant_id, tbl, id));
//   CREATE INDEX rows_tenant_seq ON rows (tenant_id, seq);
//   CREATE TABLE tenants (id uuid PRIMARY KEY, nama text, paket text, aktif boolean, created_at timestamptz);
//   CREATE TABLE devices (token text PRIMARY KEY, tenant_id uuid, name text, code text, created_at bigint, last_seen bigint);
//   -- seq per tenant: pakai tabel counter per tenant + SELECT ... FOR UPDATE di dalam transaksi push.
//
// Hitung ulang stok/terbayar sama seperti SqliteStore (jsonb ->> 'batchId').
// Backup: pg_dump harian di sisi penyedia (jadwal dan lama simpan TBD).
export class PostgresStore {
  constructor() { throw new Error('PostgresStore belum dibuat. Pakai SqliteStore untuk sekarang.'); }
}
