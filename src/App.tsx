import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, store, memoryOnly, deviceCode } from './db';
import { effectivePerms } from './lib/perms';
import { logActivity } from './lib/core';
import { IzinBar } from './pages/Izin';
import { Ctx, ApproveDialog, Icon, Cross, type AppCtx } from './ui';
import { Login } from './pages/Login';
import { Setup } from './pages/Setup';
import { Perawatan } from './pages/Perawatan';
import { Pos } from './pages/Pos';
import { History } from './pages/History';
import { Products } from './pages/Products';
import { Racikan } from './pages/Racikan';
import { Purchases } from './pages/Purchases';
import { Payables } from './pages/Payables';
import { Opname } from './pages/Opname';
import { Members } from './pages/Members';
import { Reports } from './pages/Reports';
import { Beranda } from './pages/Home';
import { Changes, Activity } from './pages/Logs';
import { Users } from './pages/Users';
import { Perangkat } from './pages/Perangkat';
import { Settings } from './pages/Settings';
import { Watch } from './pages/Watch';
import { Laci } from './pages/Laci';
import { Absen, AkhiriKerja, JamKerja, MulaiKerja } from './pages/Absen';
import { kerjaSekarang, selesaiKerja, tutupLewatJam } from './lib/absen';
import { Lapor } from './pages/Lapor';
import { SyncChip } from './pages/SyncPanel';
import { daftarPerangkat } from './lib/perangkat';
import { syncNow } from './sync/engine';
import { clientLog } from './platform/clientLog';
import { APP_MODE } from './platform/host';
import { bersama } from './sync/bersama';

type Page = { key: string; label: string; short: string; icon: string; group: string; ok: (c: (p: string) => boolean, u: any) => boolean; C: React.FC };
const PAGES: Page[] = [
  { key: 'beranda', label: 'Beranda', short: 'Beranda', icon: 'home', group: 'Jualan', ok: (c, u) => !!u?.isOwner || c('report.view'), C: Beranda },
  { key: 'kasir', label: 'Kasir', short: 'Kasir', icon: 'kasir', group: 'Jualan', ok: (c) => c('sale.create'), C: Pos },
  { key: 'transaksi', label: 'Riwayat jualan', short: 'Riwayat', icon: 'struk', group: 'Jualan', ok: (c) => c('sale.create'), C: History },
  { key: 'produk', label: 'Barang & stok', short: 'Barang', icon: 'barang', group: 'Barang', ok: (c) => c('product.manage') || c('price.change'), C: Products },
  { key: 'pembelian', label: 'Barang masuk', short: 'Masuk', icon: 'masuk', group: 'Barang', ok: (c) => c('purchase.create'), C: Purchases },
  { key: 'racikan', label: 'Racikan', short: 'Racikan', icon: 'racik', group: 'Barang', ok: (c) => c('recipe.manage') || c('recipe.produce'), C: Racikan },
  { key: 'opname', label: 'Stock opname', short: 'Opname', icon: 'hitung', group: 'Barang', ok: (c) => c('stock.opname') || c('stock.adjust'), C: Opname },
  { key: 'laporan', label: 'Laporan uang', short: 'Laporan', icon: 'laporan', group: 'Uang', ok: (c) => c('report.view'), C: Reports },
  { key: 'laci', label: 'Uang laci', short: 'Laci', icon: 'laci', group: 'Uang', ok: (c) => c('sale.create') || c('fraud.view'), C: Laci },
  { key: 'awas', label: 'Pengawasan', short: 'Awasi', icon: 'awas', group: 'Uang', ok: (c) => c('fraud.view'), C: Watch },
  { key: 'utang', label: 'Utang ke distributor', short: 'Utang', icon: 'utang', group: 'Uang', ok: (c) => c('payable.pay'), C: Payables },
  { key: 'member', label: 'Pelanggan & diskon', short: 'Pelanggan', icon: 'tag', group: 'Uang', ok: (c) => c('member.manage') || c('promo.manage'), C: Members },
  { key: 'absen', label: 'Absensi', short: 'Absensi', icon: 'jam', group: 'Toko', ok: (c) => c('user.manage'), C: Absen },
  { key: 'akun', label: 'Karyawan & izin', short: 'Karyawan', icon: 'kunci', group: 'Toko', ok: (c) => c('user.manage'), C: Users },
  { key: 'perangkat', label: 'Perangkat', short: 'Perangkat', icon: 'perangkat', group: 'Toko', ok: (_c, u) => !!u?.isOwner, C: Perangkat },
  { key: 'perubahan', label: 'Perubahan harga & data', short: 'Perubahan', icon: 'riwayat', group: 'Toko', ok: (c) => c('log.view'), C: Changes },
  { key: 'log', label: 'Aktivitas karyawan', short: 'Aktivitas', icon: 'catatan', group: 'Toko', ok: (c) => c('log.view'), C: Activity },
  { key: 'pengaturan', label: 'Pengaturan', short: 'Atur', icon: 'atur', group: 'Toko', ok: (_c, u) => !!u?.isOwner, C: Settings },
  { key: 'perawatan', label: 'Perawatan', short: 'Rawat', icon: 'atur', group: 'Pengembang', ok: (_c, u) => !!u?.isSuper, C: Perawatan },
];
const GROUPS = ['Jualan', 'Barang', 'Uang', 'Toko', 'Pengembang'];


/**
 * Di layar HP, tiap baris tabel jadi satu baris daftar yang ringkas. Susunannya diatur lewat class di <th>:
 * "ti" = judul baris (bawaan: kolom pertama), "mv" = angka utama di kanan, "nl" = tanpa label, "hm" = tidak tampil di HP.
 * Baris dengan satu tombol Buka/Lihat/Ubah bisa ditekan di mana saja.
 */
function labelTables(root: ParentNode) {
  root.querySelectorAll('table').forEach((t) => {
    const tb = t as HTMLTableElement;
    if (tb.classList.contains('small') || tb.classList.contains('fin') || tb.classList.contains('keep')) return;
    const ths = Array.from(tb.tHead?.rows[0]?.cells || []);
    const heads = ths.map((c) => (c.textContent || '').trim());
    const cols = heads.length || (tb.tBodies[0]?.rows[0]?.cells.length || 0);
    tb.classList.toggle('cards', cols > 2);
    tb.classList.toggle('nohead', !heads.length);
    Array.from(tb.tBodies).forEach((b) => Array.from(b.rows).forEach((r) => {
      let i = 0;
      Array.from(r.cells).forEach((c) => {
        const l = c.colSpan > 1 ? '' : (heads[i] || '');
        if (c.getAttribute('data-label') !== l) c.setAttribute('data-label', l);
        for (const k of ['ti', 'mv', 'nl', 'hm']) { const on = !!ths[i]?.classList.contains(k) || (k === 'ti' && i === 0 && !ths.some((h) => h.classList.contains('ti'))); if (c.classList.contains(k) !== on) c.classList.toggle(k, on); }
        i += c.colSpan || 1;
      });
      const bs = r.querySelectorAll('button');
      const tap = bs.length === 1 && (bs[0].classList.contains('row-b') || /^(Buka|Lihat|Ubah)$/.test((bs[0].textContent || '').trim()));
      if (r.classList.contains('tap') !== tap) r.classList.toggle('tap', tap);
    }));
  });
}

export default function App() {
  useEffect(() => {
    let raf = 0;
    const run = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => labelTables(document)); };
    run();
    const mo = new MutationObserver(run);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  const [userId, setUserId] = useState<string | null>(() => store.get('sessionUser'));
  const user = useLiveQuery(() => (userId ? db.users.get(userId) : Promise.resolve(null)), [userId]);
  const roles = useLiveQuery(() => db.roles.toArray(), []) || [];
  const set0 = useLiveQuery(async () => ((await db.settings.get('main')) as any) || null, []);
  const settings = useMemo(() => set0 || ({} as any), [set0]);
  const [online, setOnline] = useState(navigator.onLine);
  const [page, setPage] = useState(() => location.hash.replace('#', '') || '');
  const [toastMsg, setToast] = useState<{ m: string; k: string } | null>(null);
  const [appr, setAppr] = useState<{ perm: string; alasan: string; kunci: string; data?: any; res: (u: any) => void } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [akhiri, setAkhiri] = useState(false);
  const kerja = useLiveQuery(async () => ({ id: userId, s: userId ? (await kerjaSekarang(userId)) || null : null }), [userId]);
  const tRef = useRef<any>();

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    const h = () => setPage(location.hash.replace('#', ''));
    window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('hashchange', h);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('hashchange', h); };
  }, []);

  const perms = useMemo(() => effectivePerms(user, roles), [user, roles]);
  const can = useCallback((p: string) => perms.has(p), [perms]);
  const toast = useCallback((m: string, k: 'ok' | 'err' = 'ok') => { setToast({ m, k }); clearTimeout(tRef.current); tRef.current = setTimeout(() => setToast(null), 3500); }, []);
  const go = useCallback((p: string) => { try { location.hash = p; } catch { /* frame */ } setPage(p); setMenuOpen(false); }, []);
  const approve = useCallback((perm: string, alasan: string, kunci?: string, data?: any) => {
    if (perms.has(perm)) return Promise.resolve(user);
    return new Promise<any>((res) => setAppr({ perm, alasan, kunci: kunci || alasan, data, res }));
  }, [perms, user]);
  const logout = useCallback(async () => {
    if (user) await logActivity({ id: user.id, nama: user.nama }, 'Keluar', `Perangkat ${deviceCode()}`);
    store.del('sessionUser'); setUserId(null); setMenuOpen(false); setAkhiri(false);
  }, [user]);

  // Perangkat terdaftar sendiri begitu apoteknya ada. Di aplikasi terpasang, daftar dari server ditarik dulu supaya nomornya tidak kembar.
  useEffect(() => {
    if (!settings.id) return;
    (APP_MODE === 'app' || bersama ? syncNow() : Promise.resolve()).then(() => daftarPerangkat()).catch((e) => clientLog('error', 'gagal mendaftarkan perangkat', e));
  }, [settings.id]);

  // Yang lupa menekan Akhiri kerja ditutup sendiri begitu harinya habis.
  useEffect(() => {
    if (!settings.id) return;
    const cek = () => { tutupLewatJam(settings).catch(() => {}); };
    cek(); const i = setInterval(cek, 30000);
    return () => clearInterval(i);
  }, [settings]);

  // Halaman lapor dari QR struk: dibuka pelanggan, tanpa login.
  if (page.startsWith('lapor/')) return <Lapor path={page} onBack={() => go('')} />;
  // Data masih kosong: superadmin menyiapkan apoteknya dulu. Sebelum authenticator terpasang belum ada yang bisa masuk. Aplikasi terpasang mendapat datanya dari server induk.
  if (APP_MODE === 'demo') {
    if (set0 === undefined || (userId && user === undefined)) return null;
    if (!set0 || set0.setup?.langkah <= 3 || (set0.setup && user?.isSuper)) return <Setup settings={set0} onMasuk={setUserId} onSelesai={() => { store.del('sessionUser'); setUserId(null); go(''); }} />;
  }
  if (!userId || user === null) return <Login onLogin={(id) => { store.set('sessionUser', id); setUserId(id); }} online={online} />;
  if (user === undefined) return <p className="pad">Sebentar…</p>;

  const visible = PAGES.filter((p) => p.ok(can, user));
  const cur = visible.find((p) => p.key === page.split('/')[0]) || visible[0];
  const ctx: AppCtx = { user, perms, roles, settings, online, can, approve, toast, go, logout, page };
  const bottomKeys = user.isOwner ? ['beranda', 'kasir', 'laporan', 'produk'] : ['beranda', 'kasir', 'transaksi', 'produk'];
  const bottom = visible.filter((p) => bottomKeys.includes(p.key)).slice(0, 4);
  const nama = user.nama.replace(/\s*\(.*\)\s*$/, '');
  // Karyawan bekerja dulu baru bisa memakai aplikasinya. Pemilik dan superadmin tidak diabsen.
  const kerjaku = kerja?.id === userId ? kerja.s : undefined;
  const belum = !user.isOwner && kerjaku === null && !akhiri;
  const kunci = belum ? { inert: '' } : {}; // menu di belakang popup tidak bisa dicapai, termasuk lewat keyboard
  const mulaiAkhiri = () => {
    if (JSON.parse(store.get('belanja:' + user.id) || '{}').cart?.length) { toast('Selesaikan belanjaan dulu', 'err'); return go('kasir'); }
    setAkhiri(true);
  };
  const peran = user.isSuper ? 'Pengembang' : user.isOwner ? 'Pemilik' : (user.roles || []).map((r: string) => roles.find((x) => x.kode === r)?.nama || r).join(' + ');

  return (
    <Ctx.Provider value={ctx}>
      <div className="shell">
        <header className="top" {...kunci}>
          <div className={'brand' + (menuOpen || (cur && cur.key !== 'beranda') ? ' lg' : '')}><span className="logo"><Cross /></span><b>{settings.namaApotek || 'Apotek'}</b></div>
          <div className="top-t" role="heading" aria-level={1}>{menuOpen ? 'Menu lainnya' : cur?.key === 'beranda' ? '' : cur?.label}</div>
          <div id="top-slot" />
          {(APP_MODE === 'app' || bersama) && <SyncChip />}
          <span className="who">{nama}<small>{peran}</small></span>
          {user.isOwner ? <button className="ghost out-b" onClick={logout} title="Keluar dari akun ini"><Icon name="keluar" size={20} /><span className="hide-s">Keluar</span></button>
            : kerjaku && <JamKerja mulai={kerjaku.mulaiAt} onAkhiri={mulaiAkhiri} />}
        </header>
        {!online && <div className="offline-bar" role="status"><Icon name="awan" size={26} /><div><b>Tidak ada internet</b>Tetap bisa jualan.</div></div>}
        <IzinBar />
        {memoryOnly && <div className="notice">Data hilang saat halaman ditutup.</div>}
        <div className="body" {...kunci}>
          <nav className={'side' + (menuOpen ? ' open' : '')} aria-label="Menu utama">
            <div className="me"><span><b>{nama}</b><small>{peran}</small></span>{user.isOwner && <button onClick={logout}><Icon name="keluar" size={18} />Keluar</button>}</div>
            {GROUPS.map((g) => {
              const items = visible.filter((p) => p.group === g);
              if (!items.length) return null;
              return <React.Fragment key={g}><p className={'nav-h' + (items.every((p) => bottom.includes(p)) ? ' in-bot' : '')}>{g}</p>{items.map((p) => <button key={p.key} className={(p === cur ? 'act' : '') + (bottom.includes(p) ? ' in-bot' : '')} aria-current={p === cur ? 'page' : undefined} onClick={() => go(p.key)}><Icon name={p.icon} size={20} />{p.label}</button>)}</React.Fragment>;
            })}
            {!user.isOwner && <button className="ganti" onClick={logout}><Icon name="keluar" size={20} />Ganti akun</button>}
          </nav>
          <main className="main" onClick={() => menuOpen && setMenuOpen(false)}>{!user.isOwner && !kerjaku ? null : cur ? <cur.C /> : <p className="pad">Akun ini belum punya izin. Minta pemilik apotek mengaturnya.</p>}</main>
        </div>
        <nav className="bottom" aria-label="Menu cepat" {...kunci}>
          {bottom.map((p) => <button key={p.key} className={p === cur && !menuOpen ? 'act' : ''} onClick={() => go(p.key)}><Icon name={p.icon} />{p.short}</button>)}
          <button className={menuOpen || (cur && !bottom.includes(cur)) ? 'act' : ''} aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}><Icon name="lain" />Lainnya</button>
        </nav>
        {belum && <MulaiKerja />}
        {akhiri && kerjaku && <AkhiriKerja mulai={kerjaku.mulaiAt} onClose={() => setAkhiri(false)} onSelesai={async () => { await selesaiKerja(user.id); await logout(); }} />}
        {toastMsg && <div className={'toast ' + toastMsg.k} role="status">{toastMsg.m}</div>}
        {appr && <ApproveDialog perm={appr.perm} alasan={appr.alasan} kunci={appr.kunci} data={appr.data} onDone={(u) => { appr.res(u); setAppr(null); }} />}
      </div>
    </Ctx.Provider>
  );
}
