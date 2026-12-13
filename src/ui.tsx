import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { db } from './db';
import { effectivePerms, permName } from './lib/perms';
import { logActivity } from './lib/core';

export type AppCtx = {
  user: any; perms: Set<string>; roles: any[]; settings: any; online: boolean;
  can: (p: string) => boolean;
  /** Minta izin: kalau akun sekarang tidak punya, minta PIN akun lain yang punya. Hasil = akun penyetuju atau null. */
  approve: (perm: string, alasan: string) => Promise<any | null>;
  toast: (msg: string, kind?: 'ok' | 'err') => void;
  go: (page: string) => void;
  logout: () => void;
  /** Halaman sekarang, mis. "log/u-sari" (bagian setelah / dipakai halaman itu sendiri). */
  page?: string;
};
export const Ctx = createContext<AppCtx>(null as any);
export const useApp = () => useContext(Ctx);
export const actorOf = (u: any) => ({ id: u.id, nama: u.nama });

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <div className="modal-h"><h3>{title}</h3><button className="ghost icon" onClick={onClose} aria-label="Tutup"><Icon name="silang" /></button></div>
        <div className="modal-b">{children}</div>
      </div>
    </div>
  );
}

export function ApproveDialog({ perm, alasan, onDone }: { perm: string; alasan: string; onDone: (u: any | null) => void }) {
  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [uid, setUid] = useState('');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    (async () => {
      const rs = await db.roles.toArray();
      const us = (await db.users.toArray()).filter((u) => u.aktif && effectivePerms(u, rs).has(perm));
      setRoles(rs); setUsers(us); setUid(us[0]?.id ?? '');
    })();
  }, [perm]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const u = users.find((x) => x.id === uid);
    if (!u || u.pin !== pin) { setErr('PIN salah.'); return; }
    await logActivity({ id: u.id, nama: u.nama }, 'Persetujuan', `${permName(perm)} · ${alasan}`);
    onDone(u);
  };
  void roles;
  return (
    <Modal title="Butuh persetujuan" onClose={() => onDone(null)}>
      <form onSubmit={submit} className="stack-f">
        <p className="muted">{alasan}. Akun ini belum boleh melakukannya, jadi perlu PIN orang yang berhak ({permName(perm)}).</p>
        <label>Siapa yang menyetujui?<select value={uid} onChange={(e) => setUid(e.target.value)}>{users.map((u) => <option key={u.id} value={u.id}>{u.nama}</option>)}</select></label>
        <label>PIN<input type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => { setPin(e.target.value); setErr(''); }} /></label>
        {err && <p className="err">{err}</p>}
        <div className="row end"><button type="button" className="ghost" onClick={() => onDone(null)}>Batal</button><button className="primary">Setujui</button></div>
      </form>
    </Modal>
  );
}

export function Confirm({ title, text, onYes, onNo, danger, needReason, yesLabel }: { title: string; text: string; onYes: (reason: string) => void; onNo: () => void; danger?: boolean; needReason?: boolean; yesLabel?: string }) {
  const [r, setR] = useState('');
  return (
    <Modal title={title} onClose={onNo}>
      <p>{text}</p>
      {needReason && <label>Tulis alasannya (wajib)<input autoFocus value={r} onChange={(e) => setR(e.target.value)} /></label>}
      <div className="row end"><button className="ghost" onClick={onNo}>Batal</button><button className={danger ? 'danger' : 'primary'} disabled={needReason && !r.trim()} onClick={() => onYes(r.trim())}>{yesLabel || 'Ya, lanjutkan'}</button></div>
    </Modal>
  );
}

export function useAsync<T>(fn: () => Promise<T>, deps: any[]): T | undefined {
  const [v, setV] = useState<T>();
  useEffect(() => { let on = true; fn().then((x) => on && setV(x)); return () => { on = false; }; }, deps);
  return v;
}

export function Empty({ children, title }: { children?: React.ReactNode; title?: string }) {
  return <div className="empty">{title && <b>{title}</b>}{children && <span>{children}</span>}</div>;
}

const HP = '(max-width: 860px)';
/** True di layar HP. Dipakai bila susunannya memang berbeda, bukan sekadar ukurannya. */
export function useMobile() {
  const [m, setM] = useState(() => matchMedia(HP).matches);
  useEffect(() => { const q = matchMedia(HP); const h = () => setM(q.matches); q.addEventListener('change', h); return () => q.removeEventListener('change', h); }, []);
  return m;
}
/** Isi yang di HP pindah ke kanan bar atas. */
function TopSlot({ children }: { children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setEl(document.getElementById('top-slot')), []);
  return el ? createPortal(children, el) : null;
}
/** Satu aksi halaman: tombol biasa di layar lebar, tombol pendek di bar atas di HP. */
export function TopButton({ label, short, icon, primary, onClick }: { label: string; short: string; icon?: string; primary?: boolean; onClick: () => void }) {
  const m = useMobile();
  if (!m) return <button className={primary ? 'primary' : 'ghost'} onClick={onClick}>{label}</button>;
  return <TopSlot><button className={'top-b' + (primary ? ' pri' : '')} onClick={onClick} aria-label={label}>{icon && <Icon name={icon} size={18} />}{short}</button></TopSlot>;
}
export type Act = { label: string; onClick: () => void; danger?: boolean; title?: string };
function Sheet({ title, items, onClose }: { title: string; items: Act[]; onClose: () => void }) {
  return createPortal(<Modal title={title} onClose={onClose}><div className="sheet-l">{items.map((x) => <button key={x.label} className={x.danger ? 'danger-t' : ''} onClick={() => { onClose(); x.onClick(); }}>{x.label}</button>)}</div></Modal>, document.body);
}
/** Aksi tambahan halaman: berjajar di layar lebar, menu titik tiga di HP. */
export function More({ items, title = 'Pilihan lain' }: { items: Act[]; title?: string }) {
  const m = useMobile();
  const [open, setOpen] = useState(false);
  if (!m) return <>{items.map((x) => <button key={x.label} title={x.title} onClick={x.onClick}>{x.label}</button>)}</>;
  return <><TopSlot><button className="ghost icon more-b" onClick={() => setOpen(true)} aria-label={title}><Icon name="titik" /></button></TopSlot>{open && <Sheet title={title} items={items} onClose={() => setOpen(false)} />}</>;
}
/** Aksi satu baris tabel: berjajar di layar lebar; di HP seluruh baris ditekan lalu muncul pilihannya. */
export function RowActions({ title, items }: { title: string; items: Act[] }) {
  const m = useMobile();
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  if (!m) return <div className="actions">{items.map((x) => <button key={x.label} onClick={x.onClick}>{x.label}</button>)}</div>;
  return <><button className="row-b" onClick={() => (items.length === 1 ? items[0].onClick() : setOpen(true))}>{items.length === 1 ? items[0].label : 'Pilihan'}</button>{open && <Sheet title={title} items={items} onClose={() => setOpen(false)} />}</>;
}
/** Tab satu baris. Bila tidak muat, bisa digeser dan ada tanda panah di sisi yang masih ada isinya. */
export function Tabs({ items, value, onChange }: { items: readonly (readonly [string, string])[]; value: string; onChange: (k: any) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ l: false, r: false });
  const look = () => { const e = ref.current; if (e) setEdge({ l: e.scrollLeft > 4, r: e.scrollLeft + e.clientWidth < e.scrollWidth - 4 }); };
  useEffect(() => {
    const e = ref.current; if (!e) return;
    const a = e.querySelector<HTMLElement>('.act');
    if (a) e.scrollLeft = a.offsetLeft - (e.clientWidth - a.offsetWidth) / 2;
    look();
    const ro = new ResizeObserver(look); ro.observe(e);
    return () => ro.disconnect();
  }, [value, items.length]);
  const geser = (d: number) => ref.current?.scrollBy({ left: d * ref.current.clientWidth * 0.7, behavior: 'smooth' });
  return <div className={'tabs-w' + (edge.l ? ' more-l' : '') + (edge.r ? ' more-r' : '')}>
    <div className="tabs" ref={ref} onScroll={look}>{items.map(([k, l]) => <button key={k} className={value === k ? 'act' : ''} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}</div>
    {edge.l && <button className="tab-go l" tabIndex={-1} aria-hidden="true" onClick={() => geser(-1)}><Icon name="kiri" size={18} /></button>}
    {edge.r && <button className="tab-go r" tabIndex={-1} aria-hidden="true" onClick={() => geser(1)}><Icon name="kanan" size={18} /></button>}
  </div>;
}
/** Pilihan periode: tombol berjajar di layar lebar, satu dropdown di HP. */
export function Period({ items, value, onChange }: { items: readonly (readonly [string, string])[]; value: string; onChange: (k: any) => void }) {
  const m = useMobile();
  if (m) return <select className="period" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Pilih periode">{items.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>;
  return <div className="seg" role="group" aria-label="Pilih periode">{items.map(([k, l]) => <button key={k} className={value === k ? 'act' : ''} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}</div>;
}
/** Bagian halaman yang di HP bisa dilipat. */
export function Fold({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  const m = useMobile();
  if (!m) return <section className="card stack-f"><h3>{title}</h3>{children}</section>;
  return <details className="card fold" open={open}><summary>{title}<Icon name="bawah" size={18} /></summary><div className="stack-f">{children}</div></details>;
}

/** Petunjuk singkat. Di HP disembunyikan di balik tombol i di bar atas, kecuali diberi "show". */
export function Hint({ children, show }: { children: React.ReactNode; show?: boolean }) {
  return <p className={'hint' + (show ? '' : ' info-src')}><Icon name="info" size={20} /><span>{children}</span></p>;
}

const ICONS: Record<string, string> = {
  home: 'M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-5.5h4V20',
  kasir: 'M3 4h2l2.2 10.5a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2M9.5 20a1 1 0 1 0 0 .01M17.5 20a1 1 0 1 0 0 .01',
  struk: 'M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21zM9 8h6M9 12h6M9 16h3',
  barang: 'M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5zM3.5 7.5 12 12l8.5-4.5M12 12v9',
  racik: 'M4 10h16l-1.5 6.5A4 4 0 0 1 14.6 20H9.4a4 4 0 0 1-3.9-3.5zM14 10l5-7M8 14h8',
  masuk: 'M2 6h11v10H2zM13 9.5h4.5L21 13v3h-8M6 19a1.8 1.8 0 1 0 0-.01M17 19a1.8 1.8 0 1 0 0-.01',
  utang: 'M3 7h18v12H3zM3 7l2.5-3h13L21 7M16 13h2.5',
  hitung: 'M8 4h8v3H8zM6 5.5H4.5V21h15V5.5H18M8 12l2 2 4-4M8 17h8',
  orang: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6 6 0 0 1 3.5 6',
  laporan: 'M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6',
  riwayat: 'M3.5 12a8.5 8.5 0 1 0 2.5-6M3 4v4h4M12 8v4.5l3 2',
  catatan: 'M5 3h10l4 4v14H5zM15 3v4h4M8.5 11h7M8.5 15h7',
  kunci: 'M14.5 9.5a5 5 0 1 1-1.5-3.5l7 7v3h-3v-2h-2v-2h-2M8 15.5a.6.6 0 1 0 0 .01',
  atur: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13a7.6 7.6 0 0 0 0-2l2-1.5-2-3.5-2.4 1a7.5 7.5 0 0 0-1.7-1L15 3.5h-4l-.3 2.5a7.5 7.5 0 0 0-1.7 1l-2.4-1-2 3.5 2 1.5a7.6 7.6 0 0 0 0 2l-2 1.5 2 3.5 2.4-1a7.5 7.5 0 0 0 1.7 1l.3 2.5h4l.3-2.5a7.5 7.5 0 0 0 1.7-1l2.4 1 2-3.5z',
  grafik: 'M3 20h18M4 16l5-6 4 3 7-8M17 5h3v3',
  kamera: 'M4 8h3l1.5-2.5h7L17 8h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  lain: 'M5 12a1 1 0 1 0 0 .01M12 12a1 1 0 1 0 0 .01M19 12a1 1 0 1 0 0 .01',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.5v.01',
  awan: 'M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18zM4 4l16 16',
  scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10',
  tag: 'M3 12V4h8l10 10-8 8zM7.5 8a.6.6 0 1 0 0 .01',
  plus: 'M12 5v14M5 12h14',
  keluar: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  cek: 'M5 12.5 10 17l9-10',
  silang: 'M6 6l12 12M18 6 6 18',
  titik: 'M12 5a1 1 0 1 0 0 .01M12 12a1 1 0 1 0 0 .01M12 19a1 1 0 1 0 0 .01',
  kiri: 'M14.5 6l-6 6 6 6',
  kanan: 'M9.5 6l6 6-6 6',
  bawah: 'M6 9.5l6 6 6-6',
  awas: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
};
export function Icon({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name] || ICONS.info} />
    </svg>
  );
}
export function Cross({ size = 20 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5z" fill="currentColor" /></svg>;
}

/** Tanda golongan obat seperti di kemasan: hijau bebas, biru bebas terbatas, merah K obat keras. */
export function Gol({ g }: { g?: string }) {
  const t = g === 'Bebas' ? 'g' : g === 'Bebas terbatas' ? 'b' : g === 'Keras' ? 'r' : null;
  if (!t) return null;
  return <svg className="gol" viewBox="0 0 20 20" role="img" aria-label={g === 'Keras' ? 'Obat keras' : `Obat ${g!.toLowerCase()}`}><title>{g === 'Keras' ? 'Obat keras' : `Obat ${g!.toLowerCase()}`}</title><circle cx="10" cy="10" r="8.8" className={t} />{t === 'r' && <path d="M7.4 5.4v9.2M13 5.4 7.6 10.2 13.2 14.6" />}</svg>;
}

export function Badge({ tone, children }: { tone?: 'red' | 'amber' | 'green' | 'blue' | 'gray'; children: React.ReactNode }) {
  return <span className={'badge ' + (tone || 'gray')}>{children}</span>;
}

export function MoneyInput({ value, onChange, ...rest }: { value: number; onChange: (n: number) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return <input inputMode="numeric" {...rest} value={value ? value.toLocaleString('id-ID') : ''} onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '')) || 0)} />;
}
