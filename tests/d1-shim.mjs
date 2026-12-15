// Tiruan kecil binding D1 di atas node:sqlite, untuk menguji server/store-d1.mjs tanpa Cloudflare.
// Meniru bagian yang dipakai: prepare().bind().first/all/run, dan batch() sebagai satu transaksi.
import { DatabaseSync } from 'node:sqlite';

class Stmt {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) { return new Stmt(this.db, this.sql, args); }
  _p() { return this.db.prepare(this.sql); }
  _first() { const r = this._p().get(...this.args); return r ? { ...r } : null; }
  _all() { return { results: this._p().all(...this.args).map((r) => ({ ...r })), success: true, meta: {} }; }
  _run() { const r = this._p().run(...this.args); return { results: [], success: true, meta: { changes: Number(r.changes) } }; }
  async first() { return this._first(); }
  async all() { return this._all(); }
  async run() { return this._run(); }
}

export class FakeD1 {
  constructor(file = ':memory:') { this.db = new DatabaseSync(file); this.statements = 0; }
  prepare(sql) { return new Stmt(this.db, sql); }
  async batch(stmts) {
    this.statements += stmts.length;
    this.db.exec('BEGIN');
    try {
      const out = stmts.map((s) => (/^\s*(SELECT|WITH)/i.test(s.sql) ? s._all() : s._run()));
      this.db.exec('COMMIT');
      return out;
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  close() { this.db.close(); }
}
