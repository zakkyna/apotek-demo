import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put } from './db';
import { permName } from './lib/perms';
import { logActivity } from './lib/core';
import { approversOf, askApproval, cancelRequest, ambilPersetujuan } from './lib/izin';
import { cobaPin } from './lib/masuk';
import { PILIHAN, rentang, teksRentang, type Rentang } from './lib/rentang';

export type AppCtx = {
  user: any; perms: Set<string>; roles: any[]; settings: any; online: boolean;
  can: (p: string) => boolean;
  /** Minta izin: lewat permintaan ke yang berwenang, atau PIN-nya. Hasil = akun penyetuju atau null.
   *  kunci = tanda tindakan yang sama persis; persetujuan yang datang belakangan hanya berlaku untuk kunci itu. */
  approve: (perm: string, alasan: string, kunci?: string, data?: any) => Promise<any | null>;
  toast: (msg: string, kind?: 'ok' | 'err') => void;
  go: (page: string) => void;
  logout: () => void;
  /** Halaman sekarang, mis. "log/u-sari" (bagian setelah / dipakai halaman itu sendiri). */
  page?: string;
};
export const Ctx = createContext<AppCtx>(null as any);
export const useApp = () => useContext(Ctx);
/** PIN akun contoh, hanya ditampilkan selama belum diganti. */
const DEMO_PIN: Record<string, string> = { Rina: '909090', Dimas: '202020', Sari: '101010', Andi: '303030' };
export const demoPin = (u: any) => (u && DEMO_PIN[u.nama.split(' ')[0]] === u.pin ? u.pin : null);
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

const daftar = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} atau ${xs[xs.length - 1]}`);

/** Dua jalan minta izin: kirim permintaan dan tunggu disetujui dari layar lain, atau PIN langsung di sini. */
export function ApproveDialog({ perm, alasan, kunci, data, onDone }: { perm: string; alasan: string; kunci: string; data?: any; onDone: (u: any | null) => void }) {
  const { user } = useApp();
  const [users, setUsers] = useState<any[] | null>(null);
  const [cara, setCara] = useState<'kirim' | 'pin'>('kirim');
  const [uid, setUid] = useState('');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [reqId, setReqId] = useState('');
  const req = useLiveQuery(() => (reqId ? db.requests.get(reqId) : Promise.resolve(undefined)), [reqId]);
  const selesai = useRef(false);
  const done = (u: any | null) => { if (!selesai.current) { selesai.current = true; onDone(u); } };
  useEffect(() => {
    (async () => {
      // Sudah disetujui sebelumnya (mis. kasir menutup jendela ini sambil menunggu): langsung lanjut.
      const u = await ambilPersetujuan(perm, kunci, user.id);
      if (u) return done(u);
      const us = await approversOf(perm, user.id);
      setUsers(us); setUid(us[0]?.id ?? '');
      const lama = (await db.requests.where('dariId').equals(user.id).toArray()).find((r) => r.status === 'menunggu' && r.perm === perm && r.kunci === kunci);
      if (lama) setReqId(lama.id);
    })();
  }, [perm, kunci]);
  useEffect(() => {
    if (req?.status !== 'disetujui') return;
    // Permintaan yang membawa data sudah dicatat saat disetujui, jadi tidak perlu dikerjakan lagi.
    if (data) { put('requests', { ...req, ditutup: true }); done({ id: req.olehId, nama: req.olehNama, tercatat: true }); } else ambilPersetujuan(perm, kunci, user.id).then((u) => u && done(u));
  }, [req?.status]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const u = users?.find((x) => x.id === uid);
    if (!u) return;
    try { await cobaPin(u.username, pin); } catch (x: any) { setPin(''); return setErr(u.pin ? x.message.replace('Username atau PIN', 'PIN') : `${u.nama} belum membuat PIN`); }
    if (reqId) await cancelRequest(reqId);
    await logActivity({ id: u.id, nama: u.nama }, 'Persetujuan', `${user.nama} · ${permName(perm)} · ${alasan}`);
    done(u);
  };
  if (!users) return null;
  const nama = daftar(users.map((u) => u.nama.split(' ')[0]));
  const contoh = demoPin(users.find((x) => x.id === uid));
  const tunggu = req?.status === 'menunggu';
  return (
    <Modal title="Perlu izin" onClose={() => done(null)}>
      <p className="izin-t">{alasan}</p>
      {!users.length ? <p className="warn">Belum ada yang diberi wewenang menyetujui ini.</p> : cara === 'kirim' ? <>
        {req?.status === 'ditolak' && <p className="err">Ditolak {req.olehNama}</p>}
        {tunggu ? <div className="tunggu" role="status"><i /><div><b>Menunggu {nama}</b><span className="muted small">{kunci.startsWith('diskon|') ? 'Boleh ditutup. Begitu disetujui, diskonnya langsung dipakai.' : data ? 'Boleh ditutup. Begitu disetujui, langsung tercatat.' : 'Boleh ditutup. Kalau sudah disetujui, ulangi langkah ini.'}</span></div></div>
          : <button className="primary big-b" onClick={async () => setReqId((await askApproval(perm, alasan, kunci, actorOf(user), data)).id)}>Kirim permintaan ke {nama}</button>}
        <div className="row end">
          {tunggu && <button className="ghost" onClick={async () => { await cancelRequest(reqId); done(null); }}>Batalkan permintaan</button>}
          <button onClick={() => setCara('pin')}>Pakai PIN di sini</button>
        </div>
      </> : <form onSubmit={submit} className="stack-f">
        {users.length > 1 && <label>Siapa yang mengizinkan<select value={uid} onChange={(e) => setUid(e.target.value)}>{users.map((u) => <option key={u.id} value={u.id}>{u.nama}</option>)}</select></label>}
        <label>PIN {users.length === 1 ? users[0].nama : ''}<input type="password" inputMode="numeric" maxLength={6} autoFocus value={pin} onChange={(e) => { setPin(e.target.value); setErr(''); }} /></label>
        {err ? <p className="err">{err}</p> : contoh && <p className="muted small">PIN akun contoh: {contoh}</p>}
        <div className="row end"><button type="button" className="ghost" onClick={() => setCara('kirim')}>Kembali</button><button className="primary">Izinkan</button></div>
      </form>}
    </Modal>
  );
}

export function Confirm({ title, text, onYes, onNo, danger, needReason, yesLabel }: { title: string; text: string; onYes: (reason: string) => void; onNo: () => void; danger?: boolean; needReason?: boolean; yesLabel?: string }) {
  const [r, setR] = useState('');
  return (
    <Modal title={title} onClose={onNo}>
      <p>{text}</p>
      {needReason && <label>Alasan<input autoFocus value={r} onChange={(e) => setR(e.target.value)} /></label>}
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
/** Pilihan bagian halaman. Semua tab berbentuk tombol dan selalu kelihatan; bila tidak muat, turun ke baris berikutnya. */
export function Tabs({ items, value, onChange }: { items: readonly (readonly [string, string])[]; value: string; onChange: (k: any) => void }) {
  return <div className={'tabs n' + items.length} role="group" aria-label="Bagian halaman">{items.map(([k, l]) => <button key={k} className={value === k ? 'act' : ''} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}</div>;
}
/** Filter waktu yang sama di semua halaman: pilihan cepat, atau dari tanggal sampai tanggal. */
export function Waktu({ value, onChange, tanpa = [], children }: { value: Rentang; onChange: (r: Rentang) => void; tanpa?: string[]; children?: React.ReactNode }) {
  const m = useMobile();
  const items = PILIHAN.filter(([k]) => !tanpa.includes(k));
  const pilih = (k: string) => onChange(k === 'atur' ? rentang('atur', Date.now(), value.k === 'semua' ? undefined : value.from, value.k === 'semua' ? undefined : value.to) : rentang(k));
  return <div className="waktu">
    {m ? <select className="period" value={value.k} onChange={(e) => pilih(e.target.value)} aria-label="Pilih waktu">{items.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      : <div className="tabs kecil" role="group" aria-label="Pilih waktu">{items.map(([k, l]) => <button key={k} className={value.k === k ? 'act' : ''} aria-pressed={value.k === k} onClick={() => pilih(k)}>{l}</button>)}</div>}
    {value.k === 'atur' ? <div className="dates"><label className="mini">Dari<input type="date" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange(rentang('atur', Date.now(), e.target.value, value.to < e.target.value ? e.target.value : value.to))} /></label><label className="mini">Sampai<input type="date" value={value.to} min={value.from} onChange={(e) => e.target.value && onChange(rentang('atur', Date.now(), value.from > e.target.value ? e.target.value : value.from, e.target.value))} /></label></div>
      : <span className="per-t">{teksRentang(value)}</span>}
    {children}
  </div>;
}
/** Bagian halaman yang di HP bisa dilipat. */
export function Fold({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  const m = useMobile();
  if (!m) return <section className="card stack-f"><h3>{title}</h3>{children}</section>;
  return <details className="card fold" open={open}><summary>{title}<Icon name="bawah" size={18} /></summary><div className="stack-f">{children}</div></details>;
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
  laci: 'M3 5h18v14H3zM3 12h18M10 15.5h4M10 8.5h4',
  jam: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5.3l3.5 2',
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
  perangkat: 'M13 14H3V5h16v3.5M6 18h7M9.5 14v4M16 11h5v9h-5z',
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
