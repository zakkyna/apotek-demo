import Dexie, { type Table } from 'dexie';

/*
 * Lapisan data. Semua tulis lewat fungsi di src/lib/*, yang memberi field meta
 * (id, createdAt, updatedAt, deviceId, syncStatus). Nanti sinkron ke server cukup
 * membaca baris dengan syncStatus = 'local' per tabel dan mengirimnya.
 */

export type Meta = { id: string; createdAt: number; updatedAt: number; deviceId: string; syncStatus: 'local' | 'synced' };
export type Rec = Meta & Record<string, any>;

export { TABLES, TABLES_V2, TABLES_V3, TABLES_V4, TABLES_V5, TABLES_V6, TABLES_V7, TABLES_V8, TABLES_V9, TABLE_NAMES } from '../shared/schema.mjs';
import { TABLES, TABLES_V2, TABLES_V3, TABLES_V4, TABLES_V5, TABLES_V6, TABLES_V7, TABLES_V8, TABLES_V9 } from '../shared/schema.mjs';

export class ApotekDB extends Dexie {
  users!: Table<Rec, string>;
  roles!: Table<Rec, string>;
  products!: Table<Rec, string>;
  productUnits!: Table<Rec, string>;
  stockBatches!: Table<Rec, string>;
  stockMoves!: Table<Rec, string>;
  recipes!: Table<Rec, string>;
  productions!: Table<Rec, string>;
  suppliers!: Table<Rec, string>;
  purchases!: Table<Rec, string>;
  payablePayments!: Table<Rec, string>;
  memberTypes!: Table<Rec, string>;
  members!: Table<Rec, string>;
  promos!: Table<Rec, string>;
  sales!: Table<Rec, string>;
  returns!: Table<Rec, string>;
  stockOpnames!: Table<Rec, string>;
  journalEntries!: Table<Rec, string>;
  accounts!: Table<Rec, string>;
  expenses!: Table<Rec, string>;
  changeLogs!: Table<Rec, string>;
  activityLogs!: Table<Rec, string>;
  settings!: Table<Rec, string>;
  shifts!: Table<Rec, string>;
  reports!: Table<Rec, string>;
  vouchers!: Table<Rec, string>;
  reconciliations!: Table<Rec, string>;
  purchaseOrders!: Table<Rec, string>;
  requests!: Table<Rec, string>;
  cashMoves!: Table<Rec, string>;
  devices!: Table<Rec, string>;
  categories!: Table<Rec, string>;
  notes!: Table<Rec, string>;

  constructor(name = 'apotek-pos-demo', opts?: any) {
    super(name, opts);
    this.version(1).stores(TABLES);
    this.version(2).stores(TABLES_V2);
    this.version(3).stores(TABLES_V3);
    this.version(4).stores(TABLES_V4);
    this.version(5).stores(TABLES_V5);
    this.version(6).stores(TABLES_V6);
    this.version(7).stores(TABLES_V7);
    this.version(8).stores(TABLES_V8);
    this.version(9).stores(TABLES_V9);
  }
}

export let db: ApotekDB;
/** true bila browser tidak mengizinkan IndexedDB (mis. di dalam frame demo) dan data hanya di memori. */
export let memoryOnly = false;

/** Nama database: demo memakai nama lama (data demo tetap), mode terpasang memakai nama sendiri. */
export async function initDb(name = 'apotek-pos-demo') {
  try {
    if (!('indexedDB' in globalThis) || !globalThis.indexedDB) throw new Error('no idb');
    const d = new ApotekDB(name);
    await d.open();
    db = d;
  } catch {
    const fake: any = await import('fake-indexeddb');
    // Lewat Dexie.dependencies (bukan opsi konstruktor) supaya liveQuery tetap memperbarui layar.
    Dexie.dependencies.indexedDB = fake.indexedDB;
    Dexie.dependencies.IDBKeyRange = fake.IDBKeyRange;
    db = new ApotekDB(name);
    await db.open();
    memoryOnly = true;
  }
}

function safeLS(): Storage | null {
  try { const s = globalThis.localStorage; s.setItem('__t', '1'); s.removeItem('__t'); return s; } catch { return null; }
}
const mem: Record<string, string> = {};
export const store = {
  get(k: string) { const s = safeLS(); return s ? s.getItem(k) : mem[k] ?? null; },
  set(k: string, v: string) { const s = safeLS(); if (s) s.setItem(k, v); else mem[k] = v; },
  del(k: string) { const s = safeLS(); if (s) s.removeItem(k); else delete mem[k]; },
  keys() { const s = safeLS(); return Object.keys(s || mem); },
};

export function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'x' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/** Kode perangkat 3 huruf, dipakai di nomor struk supaya unik walau offline. Tidak pernah berubah; yang bisa diganti adalah namanya (lib/perangkat.ts). */
export function deviceCode(): string {
  let c = store.get('deviceCode');
  if (!c) {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    c = Array.from({ length: 3 }, () => A[Math.floor(Math.random() * A.length)]).join('');
    store.set('deviceCode', c);
  }
  return c;
}

/** Waktu "sekarang" yang bisa ditimpa saat mengisi data contoh mundur ke belakang. */
let clockOverride: number | null = null;
export function now() { return clockOverride ?? Date.now(); }
export function setClock(t: number | null) { clockOverride = t; }

export function stamp<T extends Record<string, any>>(o: T, isNew = true): T & Meta {
  const t = now();
  return { ...(o as any), id: (o as any).id ?? uid(), createdAt: isNew ? ((o as any).createdAt ?? t) : (o as any).createdAt, updatedAt: t, deviceId: deviceCode(), syncStatus: 'local' };
}

/** Tabel data barang: tiap baris mencatat akun pengubahnya (olehId), supaya induk bisa menolak yang tak berizin. */
const TABEL_BARANG = new Set(['products', 'productUnits', 'categories']);

/** olehId: pengubah yang dipaksakan (migrasi sistem); biasanya kosong dan diambil dari akun yang sedang masuk. */
export async function put(table: keyof ApotekDB, o: Record<string, any>, olehId?: string | null) {
  const isNew = !o.id || !(await (db as any)[table].get(o.id));
  const rec = stamp(o, isNew);
  // Akun yang sedang masuk; tanpa akun (migrasi saat buka aplikasi, data contoh) olehId yang sudah ada dipertahankan.
  const oleh = TABEL_BARANG.has(table as string) ? olehId ?? store.get('sessionUser') : null;
  if (oleh) (rec as any).olehId = oleh;
  await (db as any)[table].put(rec);
  return rec;
}
