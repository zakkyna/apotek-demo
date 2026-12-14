export const PERMS: { kode: string; nama: string }[] = [
  { kode: 'sale.create', nama: 'Jualan dan cetak struk' },
  { kode: 'sale.discount', nama: 'Beri diskon atau jual di bawah modal tanpa minta izin' },
  { kode: 'sale.void', nama: 'Batalkan transaksi hari ini' },
  { kode: 'sale.return', nama: 'Terima barang yang dikembalikan' },
  { kode: 'product.manage', nama: 'Ubah data barang' },
  { kode: 'price.change', nama: 'Ubah harga jual' },
  { kode: 'recipe.manage', nama: 'Tambah dan ubah racikan' },
  { kode: 'recipe.produce', nama: 'Siapkan racikan' },
  { kode: 'purchase.create', nama: 'Terima barang dari distributor' },
  { kode: 'payable.pay', nama: 'Bayar utang ke distributor' },
  { kode: 'stock.opname', nama: 'Hitung stok' },
  { kode: 'stock.adjust', nama: 'Ubah stok dari hasil hitungan atau tanpa faktur' },
  { kode: 'promo.manage', nama: 'Kelola promo' },
  { kode: 'member.manage', nama: 'Kelola pelanggan & jenis member' },
  { kode: 'report.view', nama: 'Lihat laporan uang' },
  { kode: 'cash.move', nama: 'Tambah atau ambil uang laci tanpa minta izin' },
  { kode: 'finance.entry', nama: 'Catat biaya dan modal' },
  { kode: 'user.manage', nama: 'Kelola akun dan izin' },
  { kode: 'log.view', nama: 'Lihat aktivitas dan perubahan data' },
  { kode: 'fraud.view', nama: 'Buka Pengawasan' },
];

export const DEFAULT_ROLES = [
  { id: 'role-apoteker', kode: 'apoteker', nama: 'Apoteker', perms: ['sale.create', 'sale.return', 'product.manage', 'recipe.manage', 'recipe.produce', 'purchase.create', 'stock.opname'] },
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

/** Yang bisa dimintakan izin oleh karyawan, dengan nama pendek untuk kotak centang "boleh menyetujui". */
export const APPROVABLE: { kode: string; nama: string }[] = [
  { kode: 'sale.discount', nama: 'Diskon' },
  { kode: 'sale.void', nama: 'Pembatalan transaksi' },
  { kode: 'sale.return', nama: 'Barang dikembalikan' },
  { kode: 'cash.move', nama: 'Tambah dan ambil uang laci' },
  { kode: 'price.change', nama: 'Perubahan harga jual' },
  { kode: 'product.manage', nama: 'Data barang dan barcode' },
  { kode: 'stock.adjust', nama: 'Hasil stock opname dan stok tanpa faktur' },
];
/**
 * Siapa yang boleh menyetujui permintaan orang lain: pemilik, atau karyawan yang diberi wewenang pemilik
 * (approvePerms, bisa dibatasi sampai tanggal approveUntil). Akun lama yang belum diatur memakai izinnya sendiri.
 */
export function canApprove(user: any, perm: string, roles: any[], today: string): boolean {
  if (!user || user.aktif === false) return false;
  if (user.isOwner) return true;
  if (!Array.isArray(user.approvePerms)) return effectivePerms(user, roles).has(perm);
  return user.approvePerms.includes(perm) && (!user.approveUntil || user.approveUntil >= today);
}
