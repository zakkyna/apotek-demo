import { db, put, setClock } from './db';
import { DEFAULT_ROLES } from './lib/perms';
import { createPurchaseOrder, setPOStatus } from './lib/buy';
import { ACCOUNTS, ean13, saveOpname, stockOf, createPurchase, payPayable, addExpense, produceRecipe, createSale, recipeEstimate, logChange, logActivity, METODE, todayYmd } from './lib/core';
import { priceCart } from './lib/pricing';
import { submitReport } from './lib/fraud';
import { isiLaci, gerakLaci, hitungLaci, saldoLaci } from './lib/laci';
import { mulaiKerja, selesaiKerja } from './lib/absen';
import { ymd, DAY, startOfDay } from './lib/fmt';

const U = (productId: string, nama: string, isiPcs: number, hargaJual: number, barcode: string | null = null) => ({ id: `${productId}-${nama}`, productId, nama, isiPcs, hargaJual, barcode: barcode && ean13(barcode.slice(0, 12)) });

const PRODUCTS = [
  { id: 'p-para', sku: 'OBT-001', nama: 'Paracetamol 500 mg tablet', golongan: 'Bebas', minStok: 100, units: [['pcs', 1, 1000, '8990000000011'], ['strip', 10, 8000, '8990000000028'], ['box', 100, 75000, null]] },
  { id: 'p-amox', sku: 'OBT-002', nama: 'Amoxicillin 500 mg kapsul', golongan: 'Keras', minStok: 50, units: [['pcs', 1, 1500, null], ['strip', 10, 13000, '8990000000035'], ['box', 100, 120000, null]] },
  { id: 'p-ctm', sku: 'OBT-003', nama: 'CTM 4 mg tablet', golongan: 'Bebas terbatas', minStok: 50, units: [['pcs', 1, 300, null], ['strip', 10, 2500, '8990000000042'], ['box', 100, 22000, null]] },
  { id: 'p-vitc', sku: 'OBT-004', nama: 'Vitamin C 500 mg tablet', golongan: 'Bebas', minStok: 50, units: [['pcs', 1, 1000, null], ['strip', 10, 9000, '8990000000059'], ['box', 100, 85000, null]] },
  { id: 'p-anta', sku: 'OBT-005', nama: 'Antasida DOEN tablet', golongan: 'Bebas', minStok: 60, units: [['pcs', 1, 600, null], ['strip', 10, 5000, '8990000000066']] },
  { id: 'p-ibu', sku: 'OBT-006', nama: 'Ibuprofen 400 mg tablet', golongan: 'Bebas terbatas', minStok: 50, units: [['pcs', 1, 800, null], ['strip', 10, 7000, '8990000000073'], ['box', 100, 65000, null]] },
  { id: 'p-obh', sku: 'OBT-007', nama: 'OBH sirup 100 ml', golongan: 'Bebas', minStok: 6, units: [['botol', 1, 18000, '8990000000080']] },
  { id: 'p-kayu', sku: 'OBT-008', nama: 'Minyak kayu putih 60 ml', golongan: 'Bebas', minStok: 4, units: [['botol', 1, 25000, '8990000000097']] },
  { id: 'p-salb', sku: 'OBT-009', nama: 'Salbutamol 2 mg tablet', golongan: 'Keras', minStok: 100, units: [['pcs', 1, 450, null], ['strip', 10, 4000, '8990000000103']] },
  { id: 'p-dexa', sku: 'OBT-010', nama: 'Dexamethasone 0,5 mg tablet', golongan: 'Keras', minStok: 50, units: [['pcs', 1, 350, null], ['strip', 10, 3000, '8990000000110']] },
  { id: 'p-puyer', sku: 'ALK-001', nama: 'Kertas puyer', golongan: 'Alkes', minStok: 50, units: [['lembar', 1, 200, null], ['box', 10, 1500, null]] },
] as const;

export async function seedIfEmpty() {
  const cur = await db.settings.get('main');
  // Data contoh lama memakai nama sementara; ganti ke nama apotek klien.
  if (cur && cur.namaApotek === 'Apotek Demo Sehat') await put('settings', { ...cur, namaApotek: 'Apotek Barokah' });
  if (cur) return false;
  await seed();
  return true;
}

/** Naikkan angka ini setiap data contoh berubah, supaya demo lama ikut memakai data contoh terbaru. */
export const DEMO_SEED_VERSION = 7;

/** Khusus mode demo: data contoh dari versi lama diganti data contoh terbaru. */
export async function refreshOldDemo() {
  const cur = await db.settings.get('main');
  if (cur && (cur.seedVersion || 0) < DEMO_SEED_VERSION) { await resetDemo(); return true; }
  return false;
}

export async function resetDemo() {
  await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear(); });
  await seed();
}

async function seed() {
  const today = startOfDay(Date.now());
  const at = (d: number, h = 9, m = 0) => today + d * DAY + h * 3600000 + m * 60000;
  const owner = { id: 'u-owner', nama: 'Rina' };

  await put('settings', { id: 'main', namaApotek: 'Apotek Barokah', alamat: 'Jl. Contoh No. 12', telepon: '0812-0000-0000', footerStruk: 'Terima kasih, semoga lekas sembuh\nRetur dengan membawa struk ini', lebarKertas: 58, belanja: { hariData: 30, hariStok: 14, edBulan: 3 }, jamKerja: [{ mulai: '07:00', selesai: '14:00' }, { mulai: '14:00', selesai: '21:00' }], seedVersion: DEMO_SEED_VERSION });
  for (const a of ACCOUNTS) await put('accounts', { id: a.kode, ...a });
  for (const r of DEFAULT_ROLES) await put('roles', r);
  await put('users', { id: 'u-owner', nama: 'Rina', username: 'rina', pin: '9999', roles: [], extraPerms: [], revokedPerms: [], isOwner: true, aktif: true });
  await put('users', { id: 'u-dimas', nama: 'Dimas', username: 'dimas', pin: '2222', roles: ['apoteker'], extraPerms: [], revokedPerms: [], approvePerms: ['sale.discount', 'sale.return', 'product.manage', 'stock.adjust'], isOwner: false, aktif: true });
  await put('users', { id: 'u-sari', nama: 'Sari', username: 'sari', pin: '1111', roles: ['kasir'], extraPerms: [], revokedPerms: [], isOwner: false, aktif: true });
  await put('users', { id: 'u-andi', nama: 'Andi', username: 'andi', pin: '3333', roles: ['kasir', 'apoteker'], extraPerms: [], revokedPerms: ['purchase.create'], isOwner: false, aktif: true });

  for (const p of PRODUCTS) {
    await put('products', { id: p.id, sku: p.sku, nama: p.nama, tipe: 'obat', golongan: p.golongan, minStok: p.minStok, aktif: true });
    for (const [n, isi, h, bc] of p.units) await put('productUnits', U(p.id, n, isi, h, bc));
  }
  await put('products', { id: 'p-rac-a', sku: 'RAC-001', nama: 'Racikan A (puyer demam)', tipe: 'racikan', golongan: 'Racikan', minStok: 5, aktif: true });
  await put('productUnits', U('p-rac-a', 'bungkus', 1, 3000, '8990000000127'));

  for (const [id, nama, tel] of [['s-sehat', 'PBF Sehat Sentosa', '021-0000001'], ['s-mitra', 'PBF Mitra Farma', '021-0000002'], ['s-anugerah', 'PBF Anugerah Medika', '021-0000003']]) await put('suppliers', { id, nama, telepon: tel, alamat: '' });

  await put('memberTypes', { id: 'mt-faskes', nama: 'Mitra Faskes', diskonPersen: 10, aktif: true });
  await put('memberTypes', { id: 'mt-karyawan', nama: 'Karyawan', diskonPersen: 5, aktif: true });
  await put('memberTypes', { id: 'mt-lansia', nama: 'Lansia', diskonPersen: 3, aktif: true });
  await put('members', { id: 'm-klinik', kode: 'MBR-KLN7Q2', nama: 'Klinik Pratama Contoh', telepon: '0812-1111-0001', memberTypeId: 'mt-faskes' });
  await put('members', { id: 'm-bidan', kode: 'MBR-BDN4X8', nama: 'Praktik Bidan Contoh', telepon: '0812-1111-0002', memberTypeId: 'mt-faskes' });
  await put('members', { id: 'm-budi', kode: 'MBR-BDS3R6', nama: 'Budi Santoso', telepon: '0812-1111-0003', memberTypeId: 'mt-lansia' });
  await put('members', { id: 'm-siti', kode: 'MBR-STA9W5', nama: 'Siti Aminah', telepon: '0812-1111-0004', memberTypeId: 'mt-karyawan' });

  const dd = (n: number) => ymd(today + n * DAY);
  await put('promos', { id: 'pr-vitc', nama: 'Promo Vitamin C 10%', tipe: 'persen', nilai: 10, cakupan: 'produk', produkIds: ['p-vitc'], mulai: dd(-10), selesai: dd(20), bolehGabungMember: true, butuhIzin: false, aktif: true });
  await put('promos', { id: 'pr-akhir', nama: 'Diskon akhir tahun 5%', tipe: 'persen', nilai: 5, cakupan: 'semua', produkIds: [], mulai: dd(-5), selesai: dd(19), bolehGabungMember: false, butuhIzin: false, aktif: true });
  await put('promos', { id: 'pr-khusus', nama: 'Diskon khusus pelanggan tetap 15%', tipe: 'persen', nilai: 15, cakupan: 'semua', produkIds: [], mulai: dd(-30), selesai: dd(60), bolehGabungMember: false, butuhIzin: true, aktif: true });

  await put('recipes', {
    id: 'r-rac-a', productId: 'p-rac-a', nama: 'Racikan A (puyer demam)', hasilPerResep: 10, satuanHasil: 'bungkus', biayaRacik: 2000, hargaManual: false,
    komponen: [
      { productId: 'p-para', nama: 'Paracetamol 500 mg tablet', unitNama: 'strip', qty: 1, qtyPcs: 10 },
      { productId: 'p-ctm', nama: 'CTM 4 mg tablet', unitNama: 'pcs', qty: 8, qtyPcs: 8 },
      { productId: 'p-puyer', nama: 'Kertas puyer', unitNama: 'box', qty: 1, qtyPcs: 10 },
    ],
  });

  const it = (productId: string, unitNama: string, isiPcs: number, qty: number, harga: number, edDays: number, noBatch = '') => ({ productId, nama: PRODUCTS.find((p) => p.id === productId)!.nama, unitNama, isiPcs, qty, harga, ed: dd(edDays), noBatch });

  // Penjualan harian yang lebih lama (sekitar 5 minggu), supaya grafik dan perbandingan bulan di dasbor ada isinya.
  // Barang yang stoknya tipis dan dipakai contoh lain sengaja tidak ikut.
  let oldN = 11;
  const ornd = () => { oldN = (oldN * 16807) % 2147483647; return oldN / 2147483647; };
  const SKIP = ['p-obh', 'p-kayu', 'p-salb', 'p-dexa', 'p-rac-a', 'p-puyer', 'p-anta'];
  const sellDays = async (fromD: number, toD: number) => {
    const units = (await db.productUnits.toArray()).filter((u) => u.isiPcs > 1 && u.isiPcs < 100 && !SKIP.includes(u.productId));
    const promos = await db.promos.toArray(), members = await db.members.toArray(), mtypes = await db.memberTypes.toArray();
    for (let d = fromD; d <= toD; d++) {
      const wd = new Date(at(d)).getDay();
      const n = 9 + Math.floor(ornd() * 5) + (wd === 6 || wd === 0 ? 3 : 0);
      for (let k = 0; k < n; k++) {
        const t = at(d, 8 + Math.floor((k * 13) / n), Math.floor(ornd() * 59));
        setClock(t);
        const u = units[Math.floor(ornd() * units.length)];
        const p = PRODUCTS.find((x) => x.id === u.productId);
        if (!p) continue;
        const lines = [{ key: u.id, productId: u.productId, nama: p.nama, unitNama: u.nama, isiPcs: u.isiPcs, qty: 1 + Math.floor(ornd() * 3), hargaSatuan: u.hargaJual }];
        // Sisakan stok untuk contoh lain (racikan, hitung stok, penjualan minggu ini).
        if ((await stockOf(u.productId, true)) - lines[0].qty * u.isiPcs < 250) continue;
        const m = ornd() < 0.25 ? members[Math.floor(ornd() * members.length)] : null;
        const mt = m ? mtypes.find((x) => x.id === m.memberTypeId) : null;
        const pc = priceCart(lines, mt?.diskonPersen || 0, promos, null, t);
        const metode = METODE[Math.floor(ornd() * 4)].kode;
        try {
          await createSale({ items: pc.lines, memberId: m?.id, memberNama: m?.nama, memberTypeNama: mt?.nama, diskonManual: 0, metodeBayar: metode, dibayar: Math.ceil(pc.net / 5000) * 5000, refBayar: metode === 'tunai' ? '' : String(100000 + Math.floor(ornd() * 899999)), actor: new Date(t).getHours() < 14 ? { id: 'u-sari', nama: 'Sari' } : { id: 'u-andi', nama: 'Andi' } });
        } catch { /* stok habis: lewati */ }
      }
    }
  };

  try {
    setClock(at(-45, 8)); await isiLaci(300000, owner);
    await addExpense({ jenis: 'modal', kategori: 'Modal awal', jumlah: 15000000, keterangan: 'Setoran modal awal' }, owner);
    setClock(at(-42, 9)); await createPurchase({ supplierId: 's-sehat', noFaktur: 'SS-23950', tglFaktur: dd(-42), metode: 'tunai', actor: owner, items: [
      it('p-para', 'box', 100, 18, 52000, 380, 'PCT1027'), it('p-amox', 'box', 100, 15, 85000, 330, 'AMX2610'), it('p-ctm', 'box', 100, 12, 14000, 480), it('p-vitc', 'box', 100, 15, 60000, 300, 'VTC1127'), it('p-ibu', 'box', 100, 12, 45000, 330, 'IBP0727'), it('p-anta', 'strip', 10, 80, 3500, 260)] });
    setClock(at(-40, 10)); const inv3 = await createPurchase({ supplierId: 's-anugerah', noFaktur: 'AM-2611-118', tglFaktur: dd(-40), metode: 'tempo', jatuhTempo: dd(-3), actor: owner, items: [
      it('p-salb', 'strip', 10, 20, 2600, 250, 'SLB0925'), it('p-dexa', 'strip', 10, 20, 1900, 40, 'DXM0727'), it('p-puyer', 'box', 10, 20, 900, 1500), it('p-para', 'box', 100, 1, 54000, 200, 'PCT0627')] });
    await sellDays(-39, -31);
    setClock(at(-30, 11)); await createPurchase({ supplierId: 's-sehat', noFaktur: 'SS-24019', tglFaktur: dd(-30), metode: 'tunai', actor: owner, items: [
      it('p-para', 'box', 100, 3, 52000, 400, 'PCT1127'), it('p-amox', 'box', 100, 2, 85000, 300, 'AMX2611'), it('p-ctm', 'box', 100, 2, 14000, 500), it('p-vitc', 'box', 100, 2, 60000, 80, 'VTC0227')] });
    await sellDays(-29, -21);
    setClock(at(-20, 14)); await createPurchase({ supplierId: 's-mitra', noFaktur: 'MF/XI/0457', tglFaktur: dd(-20), metode: 'tempo', jatuhTempo: dd(5), actor: owner, items: [
      it('p-anta', 'strip', 10, 30, 3500, 200), it('p-ibu', 'box', 100, 2, 45000, 350, 'IBP0827'), it('p-obh', 'botol', 1, 24, 12000, 600), it('p-kayu', 'botol', 1, 12, 19000, 900)] });
    await sellDays(-19, -10);
    setClock(at(-10, 15)); await payPayable(inv3.id, 60000, 'transfer', owner);
    setClock(at(-7, 16)); const pc = await logChange(owner, 'harga', 'p-para-strip', 'Paracetamol 500 mg tablet / strip', 'hargaJual', 7500, 8000);
    await logActivity(owner, 'Ubah harga jual', 'Paracetamol 500 mg tablet · 1 satuan', { perubahan: pc ? [pc] : [] });
    setClock(at(-5, 17)); await addExpense({ jenis: 'beban', kategori: 'Listrik', jumlah: 450000, keterangan: 'Tagihan listrik bulan ini' }, owner);
    setClock(at(-35, 17, 5)); await addExpense({ jenis: 'beban', kategori: 'Internet', jumlah: 350000, keterangan: 'Langganan internet' }, owner);
    setClock(at(-3, 8, 30)); await produceRecipe('r-rac-a', 2, { id: 'u-dimas', nama: 'Dimas' });
    setClock(at(-2, 13)); await createPurchase({ supplierId: 's-sehat', noFaktur: 'SS-24188', tglFaktur: dd(-2), metode: 'tempo', jatuhTempo: dd(28), actor: owner, items: [
      it('p-vitc', 'box', 100, 1, 61000, 500), it('p-amox', 'box', 100, 1, 86000, 420, 'AMX0428')] });

    await sellDays(-8, -7);
    // Penjualan contoh 7 hari terakhir
    const units = await db.productUnits.toArray();
    const promos = await db.promos.toArray();
    const members = await db.members.toArray();
    const mtypes = await db.memberTypes.toArray();
    // Pembelian besar dari klinik mitra (membuat beberapa barang perlu dipesan lagi di Saran belanja).
    {
      const faskes = mtypes.find((x) => x.id === 'mt-faskes');
      const big: [string, string, number][] = [['p-salb', 'strip', 8], ['p-dexa', 'strip', 10], ['p-obh', 'botol', 10], ['p-kayu', 'botol', 5]];
      setClock(at(-9, 10, 15));
      const lines = big.map(([pid, un, q]) => { const u = units.find((x) => x.productId === pid && x.nama === un)!; return { key: u.id, productId: pid, nama: PRODUCTS.find((p) => p.id === pid)!.nama, unitNama: un, isiPcs: u.isiPcs, qty: q, hargaSatuan: u.hargaJual }; });
      const pc = priceCart(lines, faskes?.diskonPersen || 0, promos, null, at(-9, 10, 15));
      await createSale({ items: pc.lines, memberId: 'm-klinik', memberNama: 'Klinik Pratama Contoh', memberTypeNama: faskes?.nama, diskonManual: 0, metodeBayar: 'edc_bca', dibayar: pc.net, refBayar: '448120', actor: { id: 'u-dimas', nama: 'Dimas' } });
    }
    let seedN = 7;
    const rnd = () => { seedN = (seedN * 16807) % 2147483647; return seedN / 2147483647; };
    const kasir = [{ id: 'u-sari', nama: 'Sari' }, { id: 'u-andi', nama: 'Andi' }];
    for (let d = -6; d <= 0; d++) {
      const n = d === 0 ? 6 : 9 + Math.floor(rnd() * 5);
      for (let k = 0; k < n; k++) {
        const t = at(d, 8 + Math.floor((k * 11) / n), Math.floor(rnd() * 59));
        if (t > Date.now()) continue;
        setClock(t);
        const lines: any[] = [];
        const cnt = 1 + Math.floor(rnd() * 3);
        for (let j = 0; j < cnt; j++) {
          const u = units[Math.floor(rnd() * units.length)];
          if (u.isiPcs >= 100 || lines.some((l) => l.productId === u.productId)) continue;
          const p = PRODUCTS.find((x) => x.id === u.productId);
          lines.push({ key: u.id, productId: u.productId, nama: p ? p.nama : 'Racikan A (puyer demam)', unitNama: u.nama, isiPcs: u.isiPcs, qty: 1 + Math.floor(rnd() * 2), hargaSatuan: u.hargaJual });
        }
        if (!lines.length) continue;
        const m = rnd() < 0.3 ? members[Math.floor(rnd() * members.length)] : null;
        const mt = m ? mtypes.find((x) => x.id === m.memberTypeId) : null;
        const pc = priceCart(lines, mt?.diskonPersen || 0, promos, null, t);
        const metode = METODE[Math.floor(rnd() * 4)].kode;
        const dibayar = Math.ceil(pc.net / 5000) * 5000;
        try {
          await createSale({ items: pc.lines, memberId: m?.id, memberNama: m?.nama, memberTypeNama: mt?.nama, diskonManual: 0, metodeBayar: metode, dibayar, refBayar: metode === 'tunai' ? '' : String(100000 + Math.floor(rnd() * 899999)), actor: kasir[new Date(t).getHours() < 14 ? 0 : 1] });
        } catch { /* stok habis: lewati */ }
      }
    }
    // Contoh hitung stok: Vitamin C kurang dua kali (muncul di Pengawasan > Stok & pembelian).
    for (const [d, minus, who] of [[-12, 10, { id: 'u-dimas', nama: 'Dimas' }], [-3, 6, { id: 'u-andi', nama: 'Andi' }]] as const) {
      setClock(at(d, 20, 30));
      const vit = await stockOf('p-vitc', true); const ctm = await stockOf('p-ctm', true); const para = await stockOf('p-para', true);
      await saveOpname([{ productId: 'p-vitc', nama: 'Vitamin C 500 mg tablet', fisikPcs: vit - minus }, { productId: 'p-ctm', nama: 'CTM 4 mg tablet', fisikPcs: d === -12 ? ctm - 3 : ctm }, { productId: 'p-para', nama: 'Paracetamol 500 mg tablet', fisikPcs: para }], 'Hitung giliran rak depan', who);
    }
    // Contoh surat pesanan yang sudah dikirim, menunggu barang datang.
    setClock(at(-1, 10));
    const sp = await createPurchaseOrder({ supplierId: 's-mitra', actor: owner, items: [{ productId: 'p-obh', nama: 'OBH sirup 100 ml', unitNama: 'botol', isiPcs: 1, qty: 12, hargaPerkiraan: 12000, alasan: 'Contoh dari data awal' }] });
    setClock(at(-1, 10, 20)); await setPOStatus(sp.id, 'dikirim', owner);
    // Contoh absensi (Sari pagi, Andi siang; Andi sekali lupa menutup) dan uang laci: tiap malam dihitung, pemilik menyisakan Rp300.000.
    const settings = await db.settings.get('main');
    const beda: Record<number, number> = { [-5]: 5000, [-3]: -20000 };
    setClock(at(-7, 21, 10)); await gerakLaci({ jenis: 'ambil', jumlah: (await saldoLaci()) - 300000, catatan: 'Setor ke bank' }, owner);
    for (let d = -6; d <= -1; d++) {
      setClock(at(d, 6, 55 + (d + 6) % 4)); await mulaiKerja(kasir[0]);
      setClock(at(d, 14, 2 + (d + 6) % 5)); await selesaiKerja('u-sari');
      setClock(at(d, 13, 52 + (d + 6) % 6)); await mulaiKerja(kasir[1]);
      if (d === -4) { setClock(at(d, 21)); await selesaiKerja('u-andi', 'jam'); }
      if (d === -2) { setClock(at(d, 11)); await gerakLaci({ jenis: 'ambil', jumlah: 25000, catatan: 'Beli plastik dan galon', biaya: true }, kasir[0], owner); }
      setClock(at(d, 21, 5)); await hitungLaci((await saldoLaci()) + (beda[d] || 0), 'tutup', kasir[1]);
      if (d !== -4) { setClock(at(d, 21, 8)); await selesaiKerja('u-andi'); }
      setClock(at(d, 21, 30)); const ada = await saldoLaci();
      if (ada > 300000) await gerakLaci({ jenis: 'ambil', jumlah: ada - 300000, catatan: 'Setor ke bank' }, owner);
    }
    if (Date.now() > at(0, 14)) { setClock(at(0, 6, 58)); await mulaiKerja(kasir[0]); setClock(at(0, 14, 3)); await selesaiKerja('u-sari'); }
    if (Date.now() > at(0, 14) && Date.now() < at(0, 21)) { setClock(at(0, 13, 55)); await mulaiKerja(kasir[1]); }
    else if (Date.now() > at(0, 6, 58) && Date.now() < at(0, 14)) { setClock(at(0, 6, 58)); await mulaiKerja(kasir[0]); }
    for (const [d, h, txt, alasan, nama, lama, baru] of [[-4, 10, 'Hapus 1 strip Vitamin C 500 mg tablet', 'Pelanggan batal', 'Vitamin C 500 mg tablet', 1, 0], [-2, 15, 'Hapus 2 strip Vitamin C 500 mg tablet', 'Salah jumlah', 'Vitamin C 500 mg tablet', 2, 0], [-1, 11, 'Kurangi Ibuprofen 400 mg tablet 2 → 1 strip', 'Pelanggan batal', 'Ibuprofen 400 mg tablet', 2, 1]] as const) {
      setClock(at(d, h)); await logActivity({ id: 'u-sari', nama: 'Sari' }, 'Hapus barang di belanjaan', `${txt} · alasan: ${alasan}`, { alasan, perubahan: [{ label: `${nama} / strip`, field: 'jumlah', lama, baru }] });
    }
    const t1 = Math.max(today + 60000 * 40, Date.now() - 50 * 60000);
    const mk = async (actor: any, t: number, ls: [string, string, number][]) => {
      setClock(t);
      const lines = ls.map(([pid, un, q]) => { const u = units.find((x) => x.productId === pid && x.nama === un)!; return { key: u.id, productId: pid, nama: PRODUCTS.find((p) => p.id === pid)!.nama, unitNama: un, isiPcs: u.isiPcs, qty: q, hargaSatuan: u.hargaJual }; });
      const pc = priceCart(lines, 0, promos, null, t);
      return createSale({ items: pc.lines, diskonManual: 0, metodeBayar: 'tunai', dibayar: Math.ceil(pc.net / 5000) * 5000, actor });
    };
    const cAndi = await mk(kasir[1], t1 - 30 * 60000, [['p-anta', 'strip', 1]]);
    const a = await mk(kasir[0], t1, [['p-para', 'strip', 1], ['p-obh', 'botol', 1]]);
    const b = await mk(kasir[0], t1 + 4 * 60000, [['p-vitc', 'strip', 2]]);
    await put('sales', { ...(await db.sales.get(b.id)), tanpaStruk: true });
    setClock(t1 + 20 * 60000);
    await submitReport({ saleId: a.id, noStruk: a.noStruk, kasirId: a.kasirId, kasirNama: a.kasirNama, strukTotal: a.total, strukAt: a.createdAt, kategori: 'lebih', wa: '081200000099', fotoStruk: '', fotoBarang: '',
      productId: 'p-vitc', nama: b.items[0].nama, unitNama: 'strip', qty: 2, qtyPcs: 20, ed: b.items[0].batchAlloc[0]?.ed || null }, settings);
    setClock(t1 + 25 * 60000);
    await submitReport({ saleId: cAndi.id, noStruk: cAndi.noStruk, kasirId: cAndi.kasirId, kasirNama: cAndi.kasirNama, strukTotal: cAndi.total, strukAt: cAndi.createdAt, kategori: 'bayar_lebih', wa: '081200000098', fotoStruk: '', fotoBarang: '', bayar: cAndi.total + 2000 }, settings);
  } finally {
    setClock(null);
  }
  // Antasida sengaja punya dua tanggal kedaluwarsa, supaya kelihatan mana yang dijual lebih dulu.
  setClock(at(-1, 11));
  await createPurchase({ supplierId: 's-mitra', noFaktur: 'MF/XII/0512', tglFaktur: dd(-1), metode: 'tunai', actor: owner, items: [{ ...it('p-anta', 'strip', 10, 3, 3500, 740, 'ANT1228'), ed: '2028-12-20' }, { ...it('p-anta', 'strip', 10, 10.2, 3500, 330, 'ANT1127'), ed: '2027-11-12', qtyPcs: 102 }] });
  setClock(null);
  // Transaksi contoh dianggap sudah menerima struk, kecuali yang memang dicontohkan tanpa struk.
  for (const s of await db.sales.toArray()) if (!s.tanpaStruk) await put('sales', { ...s, cetak: 1 });
  // harga racikan default
  const r = await db.recipes.get('r-rac-a');
  const est = await recipeEstimate(r, 1);
  const unit = await db.productUnits.get('p-rac-a-bungkus');
  await put('productUnits', { ...unit, hargaJual: est.hargaDefault });
  await logActivity(null, 'Data contoh dibuat', `Tanggal ${todayYmd()}`);
}
