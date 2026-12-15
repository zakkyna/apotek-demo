// Satu sumber daftar tabel untuk aplikasi (Dexie) dan server (validasi sinkron).
// Menambah tabel: tambahkan di sini dan naikkan versi Dexie di src/db.ts. Server tidak butuh migrasi.
export const TABLES = {
  users: 'id, username, isOwner',
  roles: 'id, kode',
  products: 'id, sku, nama, tipe, aktif',
  productUnits: 'id, productId, barcode',
  stockBatches: 'id, productId, ed, [productId+ed]',
  stockMoves: 'id, productId, batchId, createdAt, refId',
  recipes: 'id, productId',
  productions: 'id, recipeId, createdAt',
  suppliers: 'id, nama',
  purchases: 'id, supplierId, tglFaktur, metode, status, jatuhTempo',
  payablePayments: 'id, purchaseId, tanggal',
  memberTypes: 'id, nama',
  members: 'id, nama, memberTypeId, telepon',
  promos: 'id, nama',
  sales: 'id, noStruk, createdAt, kasirId, status, deviceId',
  returns: 'id, saleId, createdAt',
  stockOpnames: 'id, tanggal',
  journalEntries: 'id, tanggal, refType, refId',
  accounts: 'id, kode',
  expenses: 'id, tanggal',
  changeLogs: 'id, entitas, entitasId, createdAt',
  activityLogs: 'id, userId, createdAt, aksi',
  settings: 'id',
};

/** Tabel tambahan versi 2: pencegahan kecurangan kasir. */
export const TABLES_V2 = {
  ...TABLES,
  shifts: 'id, kasirId, status, mulaiAt',
  reports: 'id, saleId, noStruk, kasirId, wa, status, createdAt',
  vouchers: 'id, reportId, wa, kode',
  reconciliations: 'id, tanggal, metode',
};

/** Versi 3: indeks syncStatus di semua tabel supaya sinkron tidak memindai semua baris. */
export const TABLES_V3 = Object.fromEntries(Object.entries(TABLES_V2).map(([k, v]) => [k, v + ', syncStatus']));

/** Versi 4: surat pesanan ke distributor (dari saran belanja). */
export const TABLES_V4 = { ...TABLES_V3, purchaseOrders: 'id, supplierId, status, createdAt, syncStatus' };

/** Versi 5: permintaan izin dari karyawan ke pemilik atau yang diberi wewenang. */
export const TABLES_V5 = { ...TABLES_V4, requests: 'id, status, dariId, createdAt, syncStatus' };

/** Versi 6: gerak uang laci (isi, tambah, ambil, hitung, minta hitung). */
export const TABLES_V6 = { ...TABLES_V5, cashMoves: 'id, jenis, createdAt, syncStatus' };

/** Versi 7: perangkat yang memakai aplikasi (id = kode di nomor struk). */
export const TABLES_V7 = { ...TABLES_V6, devices: 'id, syncStatus' };

/** Versi 8: kategori barang milik pemilik (golongan obat tetap 3 pilihan resmi di barang). */
export const TABLES_V8 = { ...TABLES_V7, categories: 'id, nama, syncStatus' };

/** Versi 9: catatan dari kasir ke pemilik/apoteker (mis. kode barang yang belum terdaftar). */
export const TABLES_V9 = { ...TABLES_V8, notes: 'id, status, createdAt, syncStatus' };

export const TABLE_NAMES = Object.keys(TABLES_V9);
