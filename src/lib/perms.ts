export const PERMS: { kode: string; nama: string }[] = [
  { kode: 'sale.create', nama: 'Jualan dan cetak struk' },
  { kode: 'sale.discount', nama: 'Diskon manual / promo khusus / jual di bawah modal' },
  { kode: 'sale.void', nama: 'Batalkan transaksi hari ini' },
  { kode: 'sale.return', nama: 'Terima barang kembali (retur)' },
  { kode: 'product.manage', nama: 'Kelola produk, satuan, barcode' },
  { kode: 'price.change', nama: 'Ubah harga jual' },
  { kode: 'recipe.manage', nama: 'Buat/ubah resep racikan' },
  { kode: 'recipe.produce', nama: 'Buat stok racikan' },
  { kode: 'purchase.create', nama: 'Catat barang masuk dari distributor' },
  { kode: 'payable.pay', nama: 'Bayar utang ke distributor' },
  { kode: 'stock.opname', nama: 'Hitung stok (stock opname)' },
  { kode: 'promo.manage', nama: 'Kelola promo' },
  { kode: 'member.manage', nama: 'Kelola pelanggan & jenis member' },
  { kode: 'report.view', nama: 'Lihat laporan uang' },
  { kode: 'finance.entry', nama: 'Catat biaya operasional / modal' },
  { kode: 'user.manage', nama: 'Kelola akun dan izin' },
  { kode: 'log.view', nama: 'Lihat catatan aktivitas & riwayat perubahan' },
  { kode: 'fraud.view', nama: 'Lihat laporan pelanggan, Perlu dicek, tanda stok & pembelian, kas laci, cocokkan QRIS/EDC' },
];

export const DEFAULT_ROLES = [
  { id: 'role-apoteker', kode: 'apoteker', nama: 'Apoteker', perms: ['sale.create', 'sale.discount', 'sale.return', 'product.manage', 'recipe.manage', 'recipe.produce', 'purchase.create', 'stock.opname'] },
  { id: 'role-kasir', kode: 'kasir', nama: 'Kasir', perms: ['sale.create'] },
];

/** Izin efektif = owner semua; selain itu gabungan peran + tambahan - dicabut. */
export function effectivePerms(user: any, roles: any[]): Set<string> {
  if (!user) return new Set();
  if (user.isOwner) return new Set(PERMS.map((p) => p.kode));
  const s = new Set<string>();
  for (const r of roles) if ((user.roles || []).includes(r.kode)) r.perms.forEach((p: string) => s.add(p));
  (user.extraPerms || []).forEach((p: string) => s.add(p));
  (user.revokedPerms || []).forEach((p: string) => s.delete(p));
  return s;
}

export function permName(kode: string) { return PERMS.find((p) => p.kode === kode)?.nama ?? kode; }
