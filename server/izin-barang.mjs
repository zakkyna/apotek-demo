// Penjaga data barang di induk: baris products / productUnits / categories hanya diterima bila membawa
// olehId (akun pengubah, diisi aplikasi saat menulis) milik akun aktif yang punya izin untuk tabel itu.
// Dipakai sama persis oleh SqliteStore.push dan D1Store.push. Baris yang ditolak tidak menggagalkan kiriman.

/** Izin yang cukup untuk menulis tiap tabel. Daftar kosong = hanya pemilik. */
export const IZIN_TABEL = {
  products: ['product.manage', 'recipe.manage'],
  productUnits: ['product.manage', 'price.change', 'recipe.manage'],
  categories: [],
};
export const TABEL_DIJAGA = new Set(Object.keys(IZIN_TABEL));

/** Izin efektif akun non-pemilik: peran + tambahan - dicabut (sama dengan effectivePerms di src/lib/perms.ts). */
function izinAkun(user, roles) {
  const s = new Set();
  for (const r of roles) if ((user.roles || []).includes(r.kode)) (r.perms || []).forEach((p) => s.add(p));
  (user.extraPerms || []).forEach((p) => s.add(p));
  (user.revokedPerms || []).forEach((p) => s.delete(p));
  return s;
}

/** Gabungkan baris di database dengan baris dari kiriman yang sama; yang lebih baru (updatedAt) menang. */
function gabung(dariDb, changes, tabel) {
  const m = new Map(dariDb.map((r) => [r.id, r]));
  for (const { t, r } of changes) if (t === tabel && r?.id) {
    const c = m.get(r.id);
    if (!c || r.updatedAt >= (c.updatedAt || 0)) m.set(r.id, r);
  }
  return [...m.values()];
}

/** Perlu data akun dari database? Hanya bila kiriman memuat baris yang dijaga. */
export const perluPenjaga = (changes) => changes.some(({ t }) => TABEL_DIJAGA.has(t));

/**
 * @param {{ t: string; r: any }[]} changes
 * @param {{ users: any[]; roles: any[] }} data akun dan peran yang sudah ada di database
 * @returns {{ ok: { t: string; r: any }[]; ditolak: { t: string; r: any }[] }}
 */
export function saringBarang(changes, { users, roles }) {
  const us = gabung(users, changes, 'users');
  // Belum ada satu pun pemilik (apotek baru disiapkan): terima, supaya data pertama bisa masuk.
  if (!us.some((u) => u.isOwner)) return { ok: changes, ditolak: [] };
  const rs = gabung(roles, changes, 'roles');
  const byId = new Map(us.map((u) => [u.id, u]));
  const ok = [], ditolak = [];
  for (const c of changes) {
    if (!TABEL_DIJAGA.has(c.t)) { ok.push(c); continue; }
    const u = typeof c.r.olehId === 'string' ? byId.get(c.r.olehId) : null;
    const syarat = IZIN_TABEL[c.t];
    const boleh = !!u && u.aktif !== false && (!!u.isOwner || (syarat.length > 0 && syarat.some((p) => izinAkun(u, rs).has(p))));
    (boleh ? ok : ditolak).push(c);
  }
  return { ok, ditolak };
}
