import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ambilPersetujuan } from '../lib/izin';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, store } from '../db';
import { useApp, actorOf, Modal, MoneyInput, Icon, Gol, TopButton } from '../ui';
import { ScanBox } from '../scanner';
import { rp, num, ymd, tgl, daysUntil } from '../lib/fmt';
import { codesOf, findMember, findUnit, normCode, sepertiKode } from '../lib/scan';
import { priceCart, promoActive, type CartLine } from '../lib/pricing';
import { createSale, METODE, logActivity } from '../lib/core';
import { currentShift, ensureShift, setOpeningCash, closeShift } from '../lib/fraud';
import { jam } from '../lib/fmt';
import { ReceiptModal, usePrinter } from './Receipt';
import { KodeBaru } from './BarangForm';

export function useCatalog() {
  const products = useLiveQuery(() => db.products.filter((p) => p.aktif).toArray(), []) || [];
  const units = useLiveQuery(() => db.productUnits.toArray(), []) || [];
  const batches = useLiveQuery(() => db.stockBatches.filter((b) => b.qtyPcs > 0).toArray(), []) || [];
  return useMemo(() => {
    const today = ymd(Date.now());
    const byProd: Record<string, any[]> = {};
    for (const b of batches) (byProd[b.productId] ||= []).push(b);
    for (const k in byProd) byProd[k].sort((a, b) => (a.ed < b.ed ? -1 : a.ed > b.ed ? 1 : a.createdAt - b.createdAt));
    const stock = (pid: string) => (byProd[pid] || []).filter((b) => b.ed >= today).reduce((s, b) => s + b.qtyPcs, 0);
    const cost = (pid: string, pcs: number) => {
      let need = pcs, c = 0;
      for (const b of (byProd[pid] || []).filter((x) => x.ed >= today)) { if (need <= 0) break; const t = Math.min(need, b.qtyPcs); c += t * b.hargaBeliPerPcs; need -= t; }
      return c;
    };
    const unitsOf = (pid: string) => units.filter((u) => u.productId === pid).sort((a, b) => a.isiPcs - b.isiPcs);
    return { products, units, byProd, stock, cost, unitsOf };
  }, [products, units, batches]);
}

/** Tampilkan stok pcs sebagai satuan terbesar + sisa, mis. "2 box 3 strip 4 pcs". */
export function stockText(pcs: number, us: any[]) {
  if (!us.length) return num(pcs);
  const sorted = [...us].sort((a, b) => b.isiPcs - a.isiPcs);
  let r = pcs; const parts: string[] = [];
  for (const u of sorted) { const n = Math.floor(r / u.isiPcs); if (n) { parts.push(`${n} ${u.nama}`); r -= n * u.isiPcs; } }
  return parts.join(' ') || '0';
}

export function Pos() {
  const { user } = useApp();
  const shift = useLiveQuery(async () => (await currentShift(user.id)) || null, [user.id]);
  // Sesudah tutup shift, pengingat uang awal baru muncul lagi saat mulai jualan berikutnya.
  const sudahTutup = useLiveQuery(() => db.shifts.where('kasirId').equals(user.id).filter((s) => s.status === 'tutup' && ymd(s.tutupAt) === ymd(Date.now())).count(), [user.id]);
  return <PosMain shift={shift} ingatkan={shift ? shift.modalAwal === null : shift === null && sudahTutup === 0} />;
}

/** Isian uang laci: kosong berarti belum diisi, 0 berarti lacinya memang kosong. */
function CashInput({ value, onChange, autoFocus }: { value: number | null; onChange: (n: number | null) => void; autoFocus?: boolean }) {
  return <input inputMode="numeric" autoFocus={autoFocus} placeholder="Rp" value={value === null ? '' : value.toLocaleString('id-ID')} onChange={(e) => { const t = e.target.value.replace(/\D/g, ''); onChange(t === '' ? null : Number(t)); }} />;
}

function OpeningCash({ onClose }: { onClose: () => void }) {
  const { user, toast } = useApp();
  const [m, setM] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (m === null) return; setBusy(true);
    try { await setOpeningCash(actorOf(user), m); toast('Uang awal laci tersimpan'); onClose(); } catch (er: any) { toast(er.message, 'err'); setBusy(false); }
  };
  return (
    <Modal title="Uang awal laci" onClose={onClose}>
      <form onSubmit={save}>
        <label>Uang di laci sebelum mulai jualan<CashInput autoFocus value={m} onChange={setM} /></label>
        <div className="row end"><button type="button" className="ghost" onClick={onClose}>Nanti</button><button className="primary" disabled={m === null || busy}>Simpan</button></div>
      </form>
    </Modal>
  );
}

type Removal = { kind: 'kurang' | 'hapus' | 'kosong'; key?: string; toQty?: number };
const ALASAN = ['Pelanggan batal', 'Salah pilih barang', 'Salah jumlah', 'Ganti satuan'];

function RemoveDialog({ r, cart, onOk, onClose }: { r: Removal; cart: CartLine[]; onOk: (alasan: string) => void; onClose: () => void }) {
  const [a, setA] = useState('');
  const l = cart.find((x) => x.key === r.key);
  const title = r.kind === 'kosong' ? 'Kosongkan belanjaan' : r.kind === 'hapus' ? 'Hapus barang' : 'Kurangi jumlah';
  const what = r.kind === 'kosong' ? `Semua ${cart.length} barang di belanjaan akan dihapus.` : r.kind === 'hapus' ? `${l?.nama} (${l?.qty} ${l?.unitNama}) dihapus dari belanjaan.` : `${l?.nama} dikurangi dari ${l?.qty} jadi ${r.toQty} ${l?.unitNama}.`;
  return (
    <Modal title={title} onClose={onClose}>
      <p>{what} Kenapa?</p>
      <div className="chips">{ALASAN.map((x) => <button key={x} onClick={() => onOk(x)}>{x}</button>)}</div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); a.trim() && onOk(a.trim()); }}><input className="grow" placeholder="Alasan lain" aria-label="Alasan lain" value={a} onChange={(e) => setA(e.target.value)} /><button disabled={!a.trim()}>Pakai</button></form>
    </Modal>
  );
}

function CloseShift({ shift, onClose }: { shift: any; onClose: () => void }) {
  const { user, toast } = useApp();
  const butuhAwal = shift.modalAwal === null;
  const [awal, setAwal] = useState<number | null>(null);
  const [m, setM] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (m === null || (butuhAwal && awal === null)) return; setBusy(true);
    try {
      if (butuhAwal) await setOpeningCash(actorOf(user), awal!);
      await closeShift(shift, m, actorOf(user)); toast('Shift ditutup'); onClose();
    } catch (er: any) { toast(er.message, 'err'); setBusy(false); }
  };
  return (
    <Modal title="Tutup shift" onClose={onClose}>
      <form className="stack-f" onSubmit={save}>
        {butuhAwal && <label>Uang di laci sebelum mulai jualan<CashInput autoFocus value={awal} onChange={setAwal} /></label>}
        <label>Uang di laci sekarang<CashInput autoFocus={!butuhAwal} value={m} onChange={setM} /></label>
        <div className="row end"><button type="button" className="ghost" onClick={onClose}>Batal</button><button className="primary" disabled={busy || m === null || (butuhAwal && awal === null)}>Tutup shift</button></div>
      </form>
    </Modal>
  );
}

/** Jumlah di belanjaan: menambah langsung, mengurangi lewat alasan + izin. */
function QtyInput({ value, onCommit }: { value: number; onCommit: (n: number) => void }) {
  const [t, setT] = useState(String(value));
  useEffect(() => setT(String(value)), [value]);
  const commit = () => { const n = Number(t.replace(/\D/g, '')) || 0; if (n !== value) onCommit(n); else setT(String(value)); };
  return <input inputMode="numeric" value={t} onChange={(e) => setT(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label="Jumlah" />;
}

/** Belanjaan disimpan per akun, jadi tidak hilang saat halaman dimuat ulang atau kasir keluar sebentar menunggu izin. */
/** Diskon yang sedang dimintakan izin, supaya bisa langsung dipakai begitu disetujui. */
type Diminta = { pid: string | null; d: number; why: string; kunci: string } | null;
type Simpanan = { cart: CartLine[]; memberId: string | null; memberCara: string | null; manualPromo: string | null; diskonManual: number; alasanDiskon: string; approver: { id: string; nama: string } | null; diminta: Diminta };
const KOSONG: Simpanan = { cart: [], memberId: null, memberCara: null, manualPromo: null, diskonManual: 0, alasanDiskon: '', approver: null, diminta: null };
const bacaSimpanan = (uid: string): Simpanan => { try { return { ...KOSONG, ...JSON.parse(store.get('belanja:' + uid) || '{}') }; } catch { return KOSONG; } };
const isiCart = (c: CartLine[]) => c.map((l) => `${l.key}x${l.qty}`).sort().join(',');

/** Ambil dari tanggal kedaluwarsa mana saja, hanya ditunjukkan bila barangnya punya lebih dari satu tanggal. */
function ambilDari(lines: CartLine[], cat: any): Record<string, { ed: string; pcs: number }[]> {
  const today = ymd(Date.now()), sisa: Record<string, number> = {}, out: Record<string, { ed: string; pcs: number }[]> = {};
  for (const l of lines) {
    const bs = (cat.byProd[l.productId] || []).filter((b: any) => b.ed >= today);
    if (new Set(bs.map((b: any) => b.ed)).size < 2) continue;
    let need = l.qty * l.isiPcs; const r: { ed: string; pcs: number }[] = [];
    for (const b of bs) {
      const ada = sisa[b.id] ?? b.qtyPcs, t = Math.min(need, ada); if (t <= 0) continue;
      sisa[b.id] = ada - t; need -= t;
      const x = r.find((y) => y.ed === b.ed); if (x) x.pcs += t; else r.push({ ed: b.ed, pcs: t });
    }
    out[l.key] = r;
  }
  return out;
}

function PosMain({ shift, ingatkan }: { shift: any; ingatkan: boolean }) {
  const { user, can, approve, toast, settings } = useApp();
  const cat = useCatalog();
  const promos = useLiveQuery(() => db.promos.toArray(), []) || [];
  const members = useLiveQuery(() => db.members.toArray(), []) || [];
  const mtypes = useLiveQuery(() => db.memberTypes.toArray(), []) || [];
  const [q, setQ] = useState('');
  const awal = useMemo(() => bacaSimpanan(user.id), [user.id]);
  const [cart, setCart] = useState<CartLine[]>(awal.cart);
  const [memberId, setMemberId] = useState<string | null>(awal.memberId);
  const [memberCara, setMemberCara] = useState<string | null>(awal.memberCara);
  const [manualPromo, setManualPromo] = useState<string | null>(awal.manualPromo);
  const [diskonManual, setDiskonManual] = useState(awal.diskonManual);
  const [alasanDiskon, setAlasanDiskon] = useState(awal.alasanDiskon);
  const [approver, setApprover] = useState<any>(awal.approver);
  const [diminta, setDiminta] = useState<Diminta>(awal.diminta);
  const [pay, setPay] = useState(false);
  const [done, setDone] = useState<any>(null);
  const [memberPick, setMemberPick] = useState(false);
  const [discDlg, setDiscDlg] = useState(false);
  const [kode, setKode] = useState('');
  const [showCart, setShowCart] = useState(false);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [closing, setClosing] = useState(false);
  const [opening, setOpening] = useState(false);
  useEffect(() => { store.set('belanja:' + user.id, JSON.stringify({ cart, memberId, memberCara, manualPromo, diskonManual, alasanDiskon, approver: approver ? { id: approver.id, nama: approver.nama } : null, diminta })); }, [cart, memberId, memberCara, manualPromo, diskonManual, alasanDiskon, approver, diminta]);
  // Transaksi berdiskon yang struknya belum diberikan ditagih lagi, walau aplikasinya sempat ditutup.
  const tertunda = useLiveQuery(() => db.sales.where('createdAt').above(Date.now() - 2 * 86400000).filter((x) => x.kasirId === user.id && x.strukWajib && x.status === 'selesai' && !(x.cetak > 0) && !x.cetakBrowser && !x.tanpaStruk).first(), [user.id]);
  useEffect(() => { if (tertunda && !done) setDone(tertunda); }, [tertunda?.id]);
  const inp = useRef<HTMLInputElement>(null);

  const member = members.find((m) => m.id === memberId);
  const mtype = member ? mtypes.find((t) => t.id === member.memberTypeId) : null;
  const priced = priceCart(cart, mtype?.diskonPersen || 0, promos, manualPromo);
  const total = Math.max(0, priced.net - diskonManual);
  const belowCost = priced.lines.filter((l) => {
    const share = priced.net ? (diskonManual * l.net) / priced.net : 0;
    return l.net - share < cat.cost(l.productId, l.qty * l.isiPcs);
  });

  const ambil = ambilDari(cart, cat);
  const minHuruf = settings.kasirMinHuruf ?? 3;
  const cukup = q.trim().length >= minHuruf;
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < minHuruf) return [];
    const n = normCode(s).toLowerCase();
    const list = s ? cat.products.filter((p) => p.nama.toLowerCase().includes(s) || (p.sku || '').toLowerCase().includes(s) || cat.unitsOf(p.id).some((u) => codesOf(u).some((c) => normCode(c).toLowerCase() === n))) : cat.products;
    return list.slice(0, 40);
  }, [q, cat, minHuruf]);
  const angka = sepertiKode(q);

  // Izin diskon hanya untuk isi belanjaan yang disetujui. Begitu isinya berubah, diskonnya gugur.
  const isiAwal = useRef(isiCart(cart));
  useEffect(() => {
    const k = isiCart(cart);
    if (k === isiAwal.current) return;
    isiAwal.current = k;
    if (manualPromo || diskonManual) { setManualPromo(null); setDiskonManual(0); setAlasanDiskon(''); if (cart.length) toast('Belanjaan berubah, diskon dihapus', 'err'); }
    setApprover(null);
  }, [cart]);

  const pasangDiskon = (pid: string | null, d: number, why: string, a: any) => { setApprover(a); setManualPromo(pid); setDiskonManual(d); setAlasanDiskon(why); setDiminta(null); setDiscDlg(false); };
  // Disetujui setelah kasir menutup jendela izin: diskonnya langsung terpasang, asal belanjaannya masih sama.
  const setuju = useLiveQuery(() => (diminta ? db.requests.where('dariId').equals(user.id).filter((r) => r.status === 'disetujui' && r.kunci === diminta.kunci && !r.dipakaiAt).first() : undefined), [diminta?.kunci, user.id]);
  useEffect(() => {
    if (!setuju || !diminta || discDlg || !diminta.kunci.startsWith(`diskon|${isiCart(cart)}|`)) return;
    ambilPersetujuan('sale.discount', diminta.kunci, user.id).then((a) => { if (a) { pasangDiskon(diminta.pid, diminta.d, diminta.why, a); toast(`Diskon disetujui ${a.nama}, sudah dipakai`); } });
  }, [setuju?.id, discDlg, cart]);

  const add = (u: any) => {
    const p = cat.products.find((x) => x.id === u.productId);
    if (!p) return;
    const inCartPcs = cart.filter((l) => l.productId === p.id).reduce((s, l) => s + l.qty * l.isiPcs, 0);
    if (inCartPcs + u.isiPcs > cat.stock(p.id)) { toast(`Stok ${p.nama} habis`, 'err'); return; }
    setCart((c) => {
      const i = c.findIndex((l) => l.key === u.id);
      if (i >= 0) return c.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l));
      return [...c, { key: u.id, productId: p.id, nama: p.nama, unitNama: u.nama, isiPcs: u.isiPcs, qty: 1, hargaSatuan: u.hargaJual }];
    });
  };
  const setQty = (key: string, qty: number) => {
    const l = cart.find((x) => x.key === key)!;
    if (qty < l.qty) { setRemoval({ kind: qty <= 0 ? 'hapus' : 'kurang', key, toQty: Math.max(0, qty) }); return; }
    const other = cart.filter((x) => x.productId === l.productId && x.key !== key).reduce((s, x) => s + x.qty * x.isiPcs, 0);
    if (qty * l.isiPcs + other > cat.stock(l.productId)) { toast(`Stok ${l.nama} tidak cukup`, 'err'); return; }
    setCart((c) => (qty <= 0 ? c.filter((x) => x.key !== key) : c.map((x) => (x.key === key ? { ...x, qty } : x))));
  };
  const doRemoval = async (r: Removal, alasan: string) => {
    setRemoval(null);
    const l = cart.find((x) => x.key === r.key);
    const desc = r.kind === 'kosong' ? `Kosongkan: ${cart.map((x) => `${x.qty} ${x.unitNama} ${x.nama}`).join(', ')}` : r.kind === 'hapus' ? `Hapus ${l.qty} ${l.unitNama} ${l.nama}` : `Kurangi ${l.nama} ${l.qty} → ${r.toQty} ${l.unitNama}`;
    const lines = r.kind === 'kosong' ? cart : [l];
    const perubahan = lines.map((x) => ({ label: `${x.nama} / ${x.unitNama}`, field: 'jumlah', lama: x.qty, baru: r.kind === 'kurang' ? r.toQty : 0 }));
    await logActivity(actorOf(user), 'Hapus barang di belanjaan', `${desc} · alasan: ${alasan}`, { perubahan, alasan, shiftId: shift?.id ?? null });
    if (r.kind === 'kosong') reset();
    else setCart((c) => (r.toQty! <= 0 ? c.filter((x) => x.key !== r.key) : c.map((x) => (x.key === r.key ? { ...x, qty: r.toQty! } : x))));
  };
  /** Enter dari keyboard, alat scan, atau hasil kamera. Kode yang tidak dikenal tetap ada di kotak supaya bisa didaftarkan. */
  const onCode = (code: string) => {
    const u = findUnit(code, cat.units);
    if (u && cat.products.some((p) => p.id === u.productId)) { add(u); setQ(''); return; }
    if (results.length === 1 && q.trim() === code) { const us = cat.unitsOf(results[0].id); if (us.length) { add(us[0]); setQ(''); } }
  };
  const reset = () => { isiAwal.current = ''; setCart([]); setMemberId(null); setMemberCara(null); setManualPromo(null); setDiskonManual(0); setAlasanDiskon(''); setApprover(null); setPay(false); setShowCart(false); setTimeout(() => inp.current?.focus(), 50); };

  const openPay = async () => {
    if (!cart.length) return;
    if (belowCost.length) {
      if (!approver) {
        const a = await approve('sale.discount', `Harga terlalu rendah: ${belowCost.map((l) => `${l.nama} ${rp(l.net)}`).join(', ')}`, `rendah|${isiCart(cart)}|${memberId || ''}`);
        if (!a) return;
        setApprover(a);
      }
    }
    setPay(true);
  };

  useEffect(() => { inp.current?.focus(); }, []);

  return (
    <div className="pos">
      <section className="pos-l">
        {shift && <div className="shift-bar"><span className="small muted">Mulai {jam(shift.mulaiAt)}</span><TopButton label="Tutup shift" short="Tutup shift" onClick={() => (cart.length ? toast('Selesaikan belanjaan dulu', 'err') : setClosing(true))} /></div>}
        {ingatkan && <button className="cash-note" onClick={() => setOpening(true)}><span>Uang awal laci belum diisi</span><b>Isi</b></button>}
        <ScanBox big grab autoFocus inputRef={inp} label="Cari obat" placeholder="Scan atau ketik nama obat" value={q} onChange={setQ} onCode={onCode} />
        {!cukup && <p className="cari-k">{q.trim() ? `Ketik ${minHuruf - q.trim().length} huruf lagi` : 'Scan barcodenya, atau ketik nama obat'}</p>}
        {cukup && q.trim() && !results.length && <div className="empty"><b>{angka ? `Kode ${q.trim()} belum terdaftar` : `"${q.trim()}" tidak ditemukan`}</b>{angka && <button className="primary" onClick={() => setKode(q.trim())}>Daftarkan kode ini</button>}</div>}
        {results.length > 0 && <div className="grid">
          {results.map((p) => {
            const us = cat.unitsOf(p.id);
            const st = cat.stock(p.id);
            const ed = (cat.byProd[p.id] || []).find((b) => b.ed >= ymd(Date.now()))?.ed;
            return (
              <div key={p.id} className={'card prod' + (st <= 0 ? ' out' : '')}>
                <div className="prod-h"><b>{p.nama}</b><Gol g={p.golongan} /></div>
                <div className="prod-m">{st > 0 ? <><span>Sisa {stockText(st, us)}</span>{ed && daysUntil(ed) <= 90 && <span className="warn-c">Kedaluwarsa {tgl(ed)}</span>}</> : <span>Stok habis</span>}{p.tipe === 'racikan' && <span>Racikan</span>}</div>
                <div className="units">
                  {us.map((u) => { const n = cart.find((l) => l.key === u.id)?.qty; return (
                    <button key={u.id} className={n ? 'in' : ''} disabled={st < u.isiPcs} onClick={() => add(u)} aria-label={`Tambah 1 ${u.nama} ${p.nama}, ${rp(u.hargaJual)}${n ? `, sudah ${n}` : ''}`}>
                      <span>{u.nama}</span><b>{rp(u.hargaJual)}</b><i className="add" aria-hidden="true">{n || <Icon name="plus" size={14} />}</i>
                    </button>); })}
                </div>
              </div>
            );
          })}
        </div>}
      </section>

      <section className={'pos-r' + (showCart ? ' open' : '')}>
        <div className="slip">
        <div className="cart-h" onClick={() => setShowCart((v) => !v)}>
          <div><b>Belanjaan</b><div className="muted small">{cart.length ? `${cart.reduce((a, l) => a + l.qty, 0)} barang` : 'Kosong'}</div></div>
          <b className="peek">{rp(total)}</b>
          {!showCart && cart.length > 0 ? <button className="primary peek peek-pay" onClick={(e) => { e.stopPropagation(); openPay(); }}>Bayar</button> : <span className="peek small muted">{showCart ? 'Tutup' : 'Lihat'}</span>}
        </div>
        <div className="cart-list">
          {!cart.length && <div className="empty"><b>Pilih obat dulu</b></div>}
          {priced.lines.map((l) => (
            <div key={l.key} className="line">
              <div className="line-t"><b>{l.nama}</b><small className="muted">{rp(l.hargaSatuan)} / {l.unitNama}</small></div>
              <div className="line-q">
                <button onClick={() => setQty(l.key, l.qty - 1)} aria-label={l.qty <= 1 ? 'Hapus dari belanjaan' : 'Kurangi'}>{l.qty <= 1 ? <Icon name="silang" size={18} /> : '−'}</button>
                <QtyInput value={l.qty} onCommit={(n) => setQty(l.key, n)} />
                <button onClick={() => setQty(l.key, l.qty + 1)} aria-label="Tambah">+</button>
                <span className="amt">{rp(l.net)}</span>
              </div>
              {ambil[l.key]?.length > 0 && <small className="ambil">Ambil kedaluwarsa {ambil[l.key].map((x) => `${tgl(x.ed)}: ${stockText(x.pcs, cat.unitsOf(l.productId))}`).join(', lalu ')}</small>}
              {(l.diskonPromo > 0 || l.diskonMember > 0) && <small className="disc">{l.diskonPromo > 0 && `${l.promoNama} −${rp(l.diskonPromo)} `}{l.diskonMember > 0 && `Potongan member −${rp(l.diskonMember)}`}</small>}
            </div>
          ))}
        </div>
        <div className="cart-f">
          <div className="cart-opts">
            <button className={member ? 'on' : ''} onClick={() => { if (member) { setMemberId(null); setMemberCara(null); } else setMemberPick(true); }} >{member ? <>{member.nama}, {mtype?.diskonPersen}% <Icon name="silang" size={16} /></> : 'Punya member?'}</button>
            <button className={manualPromo || diskonManual ? 'on' : ''} disabled={!cart.length} onClick={() => setDiscDlg(true)}>{manualPromo || diskonManual ? 'Diskon dipakai' : 'Beri diskon'}</button>
          </div>
          <dl className="sum">
            <dt>Harga barang</dt><dd>{rp(priced.subtotal)}</dd>
            {priced.diskonPromo > 0 && <><dt>Promo</dt><dd>−{rp(priced.diskonPromo)}</dd></>}
            {priced.diskonMember > 0 && <><dt>Potongan member</dt><dd>−{rp(priced.diskonMember)}</dd></>}
            {diskonManual > 0 && <><dt>Diskon tambahan</dt><dd>−{rp(diskonManual)}</dd></>}
            <dt className="tot">Total bayar</dt><dd className="tot">{rp(total)}</dd>
          </dl>
          {belowCost.length > 0 && <p className="warn">Harga {belowCost.map((l) => l.nama).join(', ')} terlalu rendah, perlu izin.</p>}
          <div className="row">
            <button className="ghost" onClick={() => setRemoval({ kind: 'kosong' })} disabled={!cart.length}>Kosongkan</button>
            <button className="primary grow pay-btn" onClick={openPay} disabled={!cart.length}>Bayar {rp(total)}</button>
          </div>
        </div>
        </div>
      </section>

      {memberPick && <MemberFind members={members} mtypes={mtypes} onPick={(id, cara) => { setMemberId(id); setMemberCara(cara); setMemberPick(false); }} onClose={() => setMemberPick(false)} />}
      {discDlg && <DiscountDialog promos={promos.filter((p) => p.butuhIzin && promoActive(p))} current={{ manualPromo, diskonManual, alasanDiskon }} max={priced.net}
        onClose={() => setDiscDlg(false)}
        onApply={async (pid, d, why) => {
          if (pid || d) {
            const nm = promos.find((p) => p.id === pid)?.nama;
            const kunci = `diskon|${isiCart(cart)}|${pid || ''}|${d}`;
            if (!can('sale.discount')) setDiminta({ pid, d, why, kunci });
            const a = await approve('sale.discount', `${[nm, d ? `Potongan ${rp(d)}` : ''].filter(Boolean).join(' dan ')} untuk belanja ${rp(priced.net)}: ${cart.map((l) => `${l.qty} ${l.unitNama} ${l.nama}`).join(', ')}. Alasan: ${why}`, kunci);
            if (!a) return;
            pasangDiskon(pid, d, why, a);
          } else pasangDiskon(null, 0, '', null);
        }} />}
      {pay && <PayDialog total={total} onClose={() => setPay(false)} onPay={async (metode, dibayar, ref) => {
        try {
          const sh = await ensureShift(actorOf(user));
          const sale = await createSale({ items: priced.lines, memberId, memberNama: member?.nama, memberTypeNama: mtype?.nama, memberCara, alasanDiskon, diskonManual, metodeBayar: metode, dibayar, refBayar: ref, actor: actorOf(user), approvedBy: approver && approver.id !== user.id ? actorOf(approver) : null, shiftId: sh.id });
          reset(); setDone(sale);
        } catch (e: any) { toast(e.message, 'err'); }
      }} />}
      {done && <ReceiptModal sale={done} auto onClose={() => { setDone(null); inp.current?.focus(); }} />}
      {kode && <KodeBaru code={kode} cat={cat} onClose={() => setKode('')} onDone={(u) => { setKode(''); setQ(''); if (u) add(u); else toast('Barang tersimpan. Isi stoknya dulu lewat Terima barang', 'err'); }} />}
      {removal && <RemoveDialog r={removal} cart={cart} onClose={() => setRemoval(null)} onOk={(a) => doRemoval(removal, a)} />}
      {opening && <OpeningCash onClose={() => setOpening(false)} />}
      {closing && shift && <CloseShift shift={shift} onClose={() => setClosing(false)} />}
    </div>
  );
}

/** Member ditunjukkan pembelinya: kartu di-scan atau nomor HP lengkap disebut. Tidak ada daftar yang bisa dipilih. */
function MemberFind({ members, mtypes, onPick, onClose }: { members: any[]; mtypes: any[]; onPick: (id: string, cara: string) => void; onClose: () => void }) {
  const [s, setS] = useState('');
  const [cari, setCari] = useState('');
  const x = findMember(cari, members);
  const t = x && mtypes.find((y) => y.id === x.memberTypeId);
  const cek = (v: string) => setCari(v);
  return (
    <Modal title="Member" onClose={onClose}>
      <label>Scan kartu atau ketik nomor HP pembeli
        <ScanBox autoFocus inputMode="tel" label="Kartu atau nomor HP member" placeholder="0812…" value={s} onChange={(v) => { setS(v); setCari(''); }} onCode={cek} />
      </label>
      {cari && (x ? <div className="temu"><b>{x.nama}</b><span>{t?.nama}, diskon {t?.diskonPersen}%</span></div> : <p className="err">Belum terdaftar. Pastikan nomornya lengkap.</p>)}
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button>
        {x ? <button className="primary" autoFocus onClick={() => onPick(x.id, x.kode && cari.trim().toUpperCase() === String(x.kode).toUpperCase() ? 'kartu' : 'nomor HP')}>Pakai</button> : <button className="primary" disabled={!s.trim()} onClick={() => cek(s)}>Cari</button>}</div>
    </Modal>
  );
}

const ALASAN_DISKON = ['Pelanggan langganan', 'Beli banyak', 'Kemasan rusak', 'Hampir kedaluwarsa'];
function DiscountDialog({ promos, current, max, onApply, onClose }: { promos: any[]; current: any; max: number; onApply: (pid: string | null, d: number, alasan: string) => void; onClose: () => void }) {
  const { can } = useApp();
  const [pid, setPid] = useState<string | null>(current.manualPromo);
  const [d, setD] = useState<number>(current.diskonManual);
  const [why, setWhy] = useState<string>(current.alasanDiskon || '');
  const ada = !!(pid || d);
  return (
    <Modal title="Beri diskon" onClose={onClose}>
      {promos.length > 0 && <label>Promo
        <select value={pid || ''} onChange={(e) => setPid(e.target.value || null)}>
          <option value="">Tanpa promo</option>
          {promos.map((p: any) => <option key={p.id} value={p.id}>{p.nama}</option>)}
        </select>
      </label>}
      <label>Potongan harga (Rp)<MoneyInput value={d} onChange={(n) => setD(Math.min(n, max))} /></label>
      <span className="lbl">Alasan</span>
      <div className="chips">{ALASAN_DISKON.map((x) => <button key={x} className={why === x ? 'act' : ''} aria-pressed={why === x} onClick={() => setWhy(x)}>{x}</button>)}</div>
      <input placeholder="Alasan lain" aria-label="Alasan lain" value={ALASAN_DISKON.includes(why) ? '' : why} onChange={(e) => setWhy(e.target.value)} />
      <div className="row end">{(current.manualPromo || current.diskonManual > 0) && <button className="ghost" onClick={() => onApply(null, 0, '')}>Hapus diskon</button>}<button className="primary" disabled={!ada || !why.trim()} onClick={() => onApply(pid, d, why.trim())}>{can('sale.discount') ? 'Pakai' : 'Minta izin'}</button></div>
    </Modal>
  );
}

const METODE_INFO: Record<string, string> = { edc_bri: 'Kartu di mesin BRI', edc_bca: 'Kartu di mesin BCA' };

function PayDialog({ total, onPay, onClose }: { total: number; onPay: (m: string, d: number, r: string) => Promise<void>; onClose: () => void }) {
  const [m, setM] = useState('tunai');
  const [d, setD] = useState(0);
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const printer = usePrinter();
  const quick = Array.from(new Set([Math.ceil(total / 5000) * 5000, Math.ceil(total / 10000) * 10000, Math.ceil(total / 50000) * 50000, Math.ceil(total / 100000) * 100000])).filter((x) => x > total).slice(0, 3);
  const ok = m !== 'tunai' || d >= total;
  return (
    <Modal title="Bayar" onClose={onClose}>
      <div className="etiket total-box"><span>Total</span><b>{rp(total)}</b></div>
      <div className="methods">{METODE.map((x) => <button key={x.kode} className={m === x.kode ? 'primary' : ''} aria-pressed={m === x.kode} onClick={() => setM(x.kode)}>{x.nama}{METODE_INFO[x.kode] && <small>{METODE_INFO[x.kode]}</small>}</button>)}</div>
      {m === 'tunai' ? (
        <>
          <label>Uang yang diterima<MoneyInput autoFocus value={d} onChange={setD} placeholder="Rp" /></label>
          <div className="quick">
            <button onClick={() => setD(total)}>Uang pas</button>
            {quick.map((x) => <button key={x} onClick={() => setD(x)}>{rp(x)}</button>)}
          </div>
          {d > 0 && (d >= total ? <p className="change">Kembalian {rp(d - total)}</p> : <p className="change short">Kurang {rp(total - d)}</p>)}
        </>
      ) : (
        <>
          <p>Pastikan pembayaran sudah berhasil.</p>
          <label>Nomor bukti bayar (boleh kosong)<input value={ref} onChange={(e) => setRef(e.target.value)} /></label>
        </>
      )}
      <div className="row end"><button className="ghost" onClick={onClose}>Kembali</button>
        <button className="primary pay-btn grow" disabled={!ok || busy} onClick={async () => { setBusy(true); await onPay(m, m === 'tunai' ? d : total, ref); setBusy(false); }}>{busy ? 'Sebentar…' : printer ? 'Selesai & cetak struk' : 'Selesai'}</button></div>
    </Modal>
  );
}
