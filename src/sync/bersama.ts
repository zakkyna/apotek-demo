/*
 * Demo bersama: link demo di Cloudflare Pages menyimpan data di D1 lewat API yang sama dengan server induk
 * (functions/api). Bila server menjawab mode 'demo', perangkat tersambung sendiri tanpa kode sambung dan memakai
 * mesin sinkron yang sama dengan mode server, jadi tetap bisa jualan offline. Tanpa server (mis. di frame
 * artifact) demo tetap menyimpan di browser saja, seperti dulu.
 */
import { api, type Health } from '../platform/api';
import { session } from '../platform/host';
import { mulaiDariAwal } from '../lib/setup';
import { pair } from './bootstrap';
import { pullOnce, startSync, onStoreGone } from './engine';
import { clientLog } from '../platform/clientLog';

/** true bila demo ini memakai data bersama di server. */
export let bersama = false;

/** Buang data di perangkat ini saja; perangkat tetap tersambung. */
async function kosongkanLokal() { await mulaiDariAwal(); session.seq = 0; }

export async function mulaiBersama() {
  if (typeof location === 'undefined' || !location.protocol.startsWith('http') || location.hostname.includes('claude')) return;
  let h: Health | null = null;
  try { h = await api<Health>('/api/health', { auth: false, timeoutMs: 4000 }); } catch { /* offline atau tanpa server */ }
  if (!h) {
    // Pernah tersambung: jualan offline, dikirim saat online lagi.
    if (session.token) { bersama = true; pasang(); }
    return;
  }
  if (h.mode !== 'demo') return;
  if (!session.token) {
    // Bergabung pertama kali. Server sudah berisi: data lama di browser ini dibuang supaya tidak bercampur.
    if (!h.empty) await kosongkanLokal();
    const err = await pair('', 'Browser demo');
    if (err) { clientLog('error', 'gagal bergabung ke demo bersama', { err }); return; }
  } else if (session.storeId !== h.storeId) await kosongkanLokal(); // data demo dikosongkan dari perangkat lain
  session.storeId = h.storeId;
  bersama = true;
  await pullOnce().catch((e) => clientLog('warn', 'tarik data pertama gagal, dicoba lagi saat sinkron', e));
  pasang();
}

function pasang() {
  onStoreGone(async () => { await kosongkanLokal(); session.storeId = null; location.hash = ''; location.reload(); });
  startSync();
}

/** Kosongkan data untuk semua orang. Server memeriksa bahwa akunnya pemilik atau superadmin dan PIN-nya benar. */
export async function kosongkanBersama(userId: string, pin: string) {
  const r = await api<{ storeId: string }>('/api/admin/reset', { body: { userId, pin } });
  await kosongkanLokal();
  session.storeId = r.storeId;
}
