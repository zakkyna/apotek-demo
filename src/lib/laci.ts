/*
 * Uang laci: satu angka yang berjalan terus dari hari ke hari.
 * Angkanya adalah saldo akun uang laci di jurnal, jadi penjualan tunai, pembatalan, dan barang yang dikembalikan ikut sendiri.
 * Tambah dan ambil uang tidak menyentuh penjualan. Setelah dihitung, angka berikutnya berlanjut dari uang yang benar-benar ada.
 */
import { db, put, uid, now } from '../db';
import { ACC, postJournal, logActivity, todayYmd, tx, type Actor } from './core';
import { canApprove, effectivePerms } from './perms';
import { rp, ymd, startOfDay } from './fmt';

export type GerakLaci = { jenis: 'tambah' | 'ambil'; jumlah: number; catatan?: string; biaya?: boolean };
export const NAMA_GERAK: Record<string, string> = { isi: 'Isi awal laci', tambah: 'Tambah uang', ambil: 'Ambil uang', hitung: 'Dihitung' };

/** Uang yang seharusnya ada di laci sampai waktu tertentu. */
export async function saldoLaci(sampai = now()) {
  let s = 0;
  for (const e of await db.journalEntries.toArray()) if (e.createdAt <= sampai) for (const l of e.lines) if (l.akun === ACC.KAS) s += l.debit - l.kredit;
  return s;
}
export const laciSiap = async () => (await db.cashMoves.where('jenis').equals('isi').count()) > 0;
export const hasilHitung = (selisih: number) => (selisih === 0 ? 'Pas' : selisih < 0 ? `Kurang ${rp(-selisih)}` : `Lebih ${rp(selisih)}`);

async function wajibPemilik(a: Actor) { if (!(await db.users.get(a.id))?.isOwner) throw new Error('Hanya pemilik yang bisa melakukan ini.'); }
const cekJumlah = (n: number, boleh0 = false) => { if (!Number.isInteger(n) || n < 0 || (!boleh0 && n === 0)) throw new Error('Isi jumlah uangnya.'); };

/** Sekali saja, oleh pemilik. Kelebihan catatan lama dipindah ke uang di luar laci supaya angkanya mulai dari uang yang nyata. */
export async function isiLaci(jumlah: number, actor: Actor) {
  return tx(async () => {
    await wajibPemilik(actor);
    cekJumlah(jumlah, true);
    if (await laciSiap()) throw new Error('Isi laci sudah pernah dicatat.');
    const beda = jumlah - (await saldoLaci());
    const m = await put('cashMoves', { id: uid(), jenis: 'isi', jumlah, userId: actor.id, userNama: actor.nama });
    await postJournal('laci', m.id, 'Isi awal laci', beda > 0
      ? [{ akun: ACC.KAS, debit: beda }, { akun: ACC.MODAL, kredit: beda }]
      : [{ akun: ACC.LUAR, debit: -beda }, { akun: ACC.KAS, kredit: -beda }]);
    await logActivity(actor, 'Isi awal laci', rp(jumlah));
    return m;
  });
}

/** Tambah atau ambil uang. Karyawan tanpa izin harus punya penyetuju; diperiksa di sini juga, bukan hanya di layar. */
export async function gerakLaci(g: GerakLaci, actor: Actor, penyetuju?: Actor | null) {
  return tx(async () => {
    cekJumlah(g.jumlah);
    if (!(await laciSiap())) throw new Error('Pemilik belum mengisi uang laci.');
    const [me, by, roles] = [await db.users.get(actor.id), penyetuju ? await db.users.get(penyetuju.id) : null, await db.roles.toArray()];
    if (!effectivePerms(me, roles).has('cash.move') && !(by && by.id !== actor.id && canApprove(by, 'cash.move', roles, todayYmd()))) throw new Error('Perlu disetujui dulu.');
    if (g.jenis === 'ambil' && g.jumlah > (await saldoLaci())) throw new Error('Uang di laci tidak sebanyak itu.');
    const biaya = g.jenis === 'ambil' && !!g.biaya && !!(me?.isOwner || by?.isOwner);
    const catatan = String(g.catatan || '').trim();
    const m = await put('cashMoves', { id: uid(), jenis: g.jenis, jumlah: g.jumlah, catatan, biaya, userId: actor.id, userNama: actor.nama, disetujuiId: by && by.id !== actor.id ? by.id : null, disetujuiNama: by && by.id !== actor.id ? by.nama : null });
    const ket = `${NAMA_GERAK[g.jenis]} laci${catatan ? `: ${catatan}` : ''}`;
    await postJournal('laci', m.id, ket, g.jenis === 'tambah'
      ? [{ akun: ACC.KAS, debit: g.jumlah }, { akun: ACC.LUAR, kredit: g.jumlah }]
      : [{ akun: biaya ? ACC.BEBAN : ACC.LUAR, debit: g.jumlah }, { akun: ACC.KAS, kredit: g.jumlah }]);
    await logActivity(actor, `${NAMA_GERAK[g.jenis]} laci`, `${rp(g.jumlah)}${catatan ? ` · ${catatan}` : ''}${biaya ? ' · biaya toko' : ''}`, m.disetujuiId ? { disetujuiId: m.disetujuiId, disetujuiNama: m.disetujuiNama } : {});
    return m;
  });
}

/** Pemilik menandai uang yang diambil sebagai biaya toko (mengurangi untung) atau membatalkan tandanya. Omzet dan isi laci tidak berubah. */
export async function tandaiBiaya(id: string, biaya: boolean, actor: Actor) {
  return tx(async () => {
    await wajibPemilik(actor);
    const m = await db.cashMoves.get(id);
    if (!m || m.jenis !== 'ambil' || !!m.biaya === biaya) return;
    await put('cashMoves', { ...m, biaya });
    const ket = `${biaya ? 'Jadikan biaya toko' : 'Bukan biaya toko'}: ${m.catatan || 'uang laci'}`;
    await postJournal('laci', m.id, ket, biaya
      ? [{ akun: ACC.BEBAN, debit: m.jumlah }, { akun: ACC.LUAR, kredit: m.jumlah }]
      : [{ akun: ACC.LUAR, debit: m.jumlah }, { akun: ACC.BEBAN, kredit: m.jumlah }]);
    await logActivity(actor, biaya ? 'Tandai biaya toko' : 'Batal tandai biaya toko', `${rp(m.jumlah)}${m.catatan ? ` · ${m.catatan}` : ''}`);
  });
}

/** Karyawan yang boleh melayani pembeli. Lacinya satu, jadi merekalah yang memegangnya bersama. */
async function pemegang() {
  const roles = await db.roles.toArray();
  return new Set((await db.users.toArray()).filter((u) => !u.isOwner && effectivePerms(u, roles).has('sale.create')).map((u) => u.id));
}
/** Nama rekan yang masih bekerja di laci ini. Selama masih ada, yang pulang duluan tidak perlu menghitung. */
export async function rekanDiLaci(userId: string): Promise<string[]> {
  const boleh = await pemegang();
  return [...new Set((await db.shifts.where('status').equals('buka').toArray()).filter((s) => s.kasirId !== userId && boleh.has(s.kasirId)).map((s) => s.kasirNama as string))];
}

const terakhir = async () => (await db.cashMoves.toArray()).filter((m) => (m.jenis === 'hitung' && !m.diulang) || m.jenis === 'isi').sort((a, b) => b.createdAt - a.createdAt)[0] || null;

/**
 * Hitung uang laci. ulangId = hitungan sebelumnya yang salah ketik: dibatalkan dulu, supaya hasilnya tetap dibandingkan
 * dengan angka yang seharusnya. Hitungan lama tetap tersimpan dengan tanda "diulang".
 */
export async function hitungLaci(jumlah: number, tujuan: 'tutup' | 'mendadak', actor: Actor, ulangId?: string | null) {
  return tx(async () => {
    cekJumlah(jumlah, true);
    if (!(await laciSiap())) throw new Error('Pemilik belum mengisi uang laci.');
    const akhir = await terakhir();
    let lama: any = null;
    if (ulangId) {
      lama = await db.cashMoves.get(ulangId);
      if (!lama || lama.diulang || akhir?.id !== ulangId || lama.userId !== actor.id) throw new Error('Hitungan ini tidak bisa diulang.');
      if (lama.selisih) await selisihJurnal(lama.id, -lama.selisih, 'Hitung ulang laci');
      await put('cashMoves', { ...lama, diulang: true });
    }
    const seharusnya = await saldoLaci();
    const selisih = jumlah - seharusnya;
    const sejak = lama ? lama.sejak : akhir?.createdAt ?? 0;
    // Selisih ditanggung satu giliran: semua yang jualan tunai atau bekerja di laci ini sejak hitungan terakhir.
    const boleh = await pemegang();
    const kasir = [...new Set([
      ...(await db.sales.where('createdAt').above(sejak).toArray()).filter((s) => s.createdAt <= now() && s.metodeBayar === 'tunai'),
      ...(await db.shifts.toArray()).filter((s) => boleh.has(s.kasirId) && s.mulaiAt <= now() && (s.status === 'buka' || s.tutupAt > sejak)),
    ].map((s) => s.kasirNama))];
    const m = await put('cashMoves', { id: uid(), jenis: 'hitung', tujuan, jumlah, seharusnya, selisih, sejak, kasir, ulangDari: lama?.id || null, userId: actor.id, userNama: actor.nama });
    if (selisih) await selisihJurnal(m.id, selisih, 'Selisih uang laci');
    for (const r of await db.cashMoves.where('jenis').equals('minta').toArray()) if (r.status === 'menunggu') await put('cashMoves', { ...r, status: 'selesai', hitungId: m.id });
    await logActivity(actor, 'Hitung uang laci', `${rp(jumlah)} · ${hasilHitung(selisih)}${lama ? ` · mengulang hitungan ${rp(lama.jumlah)}` : ''}`);
    return m;
  });
}
const selisihJurnal = (id: string, selisih: number, ket: string) => postJournal('laci', id, ket, selisih < 0
  ? [{ akun: ACC.SELISIH_KAS, debit: -selisih }, { akun: ACC.KAS, kredit: -selisih }]
  : [{ akun: ACC.KAS, debit: selisih }, { akun: ACC.SELISIH_KAS, kredit: selisih }]);

/** Hitung mendadak: muncul di layar semua yang jualan sampai ada yang menghitung. */
export async function mintaHitung(actor: Actor) {
  return tx(async () => {
    await wajibPemilik(actor);
    if (!(await laciSiap())) throw new Error('Isi uang laci dulu.');
    const ada = (await db.cashMoves.where('jenis').equals('minta').toArray()).find((r) => r.status === 'menunggu');
    if (ada) return ada;
    const m = await put('cashMoves', { id: uid(), jenis: 'minta', status: 'menunggu', userId: actor.id, userNama: actor.nama });
    await logActivity(actor, 'Minta hitung uang laci');
    return m;
  });
}
export async function batalMinta(id: string, actor: Actor) {
  const r = await db.cashMoves.get(id);
  if (r?.status !== 'menunggu') return;
  await put('cashMoves', { ...r, status: 'batal' });
  await logActivity(actor, 'Batal minta hitung uang laci');
}

export type StatusLaci = { siap: boolean; seharusnya: number; terakhir: any; minta: any; ingat: 'isi' | 'minta' | 'kemarin' | null };
/** Keadaan laci sekarang, termasuk pengingat mana yang perlu ditampilkan. */
export async function statusLaci(): Promise<StatusLaci> {
  const t = now(), semua = await db.cashMoves.toArray();
  const siap = semua.some((m) => m.jenis === 'isi');
  const akhir = await terakhir();
  const minta = semua.find((m) => m.jenis === 'minta' && m.status === 'menunggu') || null;
  let ingat: StatusLaci['ingat'] = null;
  if (!siap) ingat = 'isi';
  else if (minta) ingat = 'minta';
  else {
    const tunai = (await db.sales.where('createdAt').above(akhir.createdAt).toArray()).filter((s) => s.metodeBayar === 'tunai' && s.createdAt <= t);
    if (tunai.some((s) => ymd(s.createdAt) < ymd(t))) ingat = 'kemarin';
  }
  return { siap, seharusnya: await saldoLaci(t), terakhir: akhir, minta, ingat };
}
export const hariIniLaci = (m: any) => startOfDay(m.createdAt) === startOfDay(now());
