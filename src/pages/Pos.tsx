import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put } from '../db';
import { useApp, actorOf, Modal, MoneyInput, Badge, Icon, Hint } from '../ui';
import { rp, num, ymd, tgl } from '../lib/fmt';
import { priceCart, promoActive, type CartLine } from '../lib/pricing';
import { createSale, METODE, logActivity } from '../lib/core';
import { currentShift, openShift, closeShift } from '../lib/fraud';
import { jam } from '../lib/fmt';
import { ReceiptModal } from './Receipt';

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
  if (shift === undefined) return <p className="pad">Sebentar…</p>;
  if (!shift) return <ShiftOpen />;
  return <PosMain shift={shift} />;
}

/** Sebelum jualan, kasir membuka shift dengan menghitung uang di laci. */
function ShiftOpen() {
  const { user, toast } = useApp();
  const [m, setM] = useState(0);
  const [busy, setBusy] = useState(false);
  return (
    <div className="page narrow">
      <section className="card stack-f shift-open">
        <h2>Buka shift dulu</h2>
        <p>Hitung uang tunai yang ada di laci sekarang, lalu tulis jumlahnya. Ini jadi modal awal shift {user.nama}.</p>
        <label>Uang di laci saat mulai (Rp)<MoneyInput autoFocus value={m} onChange={setM} placeholder="0" /></label>
        <div className="row end"><button className="primary grow" disabled={busy} onClick={async () => { setBusy(true); await openShift(actorOf(user), m); toast('Shift dibuka. Selamat bekerja.'); }}>Mulai jualan</button></div>
        <p className="muted small">Saat selesai, tekan Tutup shift lalu hitung lagi uang di laci. Angka dari sistem tidak ditampilkan ke kasir; selisihnya hanya dilihat pemilik.</p>
      </section>
    </div>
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
      <p>{what}</p>
      <p className="muted small">Cukup pilih atau tulis alasannya. Barang, jumlah, alasan, nama kasir, jam dan perangkat tercatat di Catatan aktivitas.</p>
      <p className="small" style={{ margin: '8px 0 4px' }}>Alasannya?</p>
      <div className="chips">{ALASAN.map((x) => <button key={x} className={a === x ? 'primary' : ''} onClick={() => setA(x)}>{x}</button>)}</div>
      <label>Atau tulis alasan lain<input value={ALASAN.includes(a) ? '' : a} onChange={(e) => setA(e.target.value)} /></label>
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button><button className="primary" disabled={!a.trim()} onClick={() => onOk(a.trim())}>Lanjut</button></div>
    </Modal>
  );
}

function CloseShift({ shift, onClose }: { shift: any; onClose: () => void }) {
  const { user, toast } = useApp();
  const [m, setM] = useState(0);
  const [typed, setTyped] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Tutup shift" onClose={onClose}>
      <p>Hitung semua uang tunai di laci, lalu tulis jumlahnya. Shift dimulai {jam(shift.mulaiAt)}.</p>
      <p className="muted small">Angka dari sistem sengaja tidak ditampilkan. Hasil hitung dan selisihnya hanya dilihat pemilik.</p>
      <label>Uang di laci sekarang (Rp)<MoneyInput autoFocus value={m} onChange={(n) => { setM(n); setTyped(true); }} placeholder="0" /></label>
      <div className="row end"><button className="ghost" onClick={onClose}>Batal</button>
        <button className="primary" disabled={!typed || busy} onClick={async () => { setBusy(true); await closeShift(shift, m, actorOf(user)); toast('Shift ditutup. Hasil hitung sudah dicatat.'); onClose(); }}>Simpan hasil hitung</button></div>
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

function PosMain({ shift }: { shift: any }) {
  const { user, can, approve, toast } = useApp();
  const cat = useCatalog();
  const promos = useLiveQuery(() => db.promos.toArray(), []) || [];
  const members = useLiveQuery(() => db.members.toArray(), []) || [];
  const mtypes = useLiveQuery(() => db.memberTypes.toArray(), []) || [];
  const [q, setQ] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [memberId, setMemberId] = useState<string | null>(null);
  const [manualPromo, setManualPromo] = useState<string | null>(null);
  const [diskonManual, setDiskonManual] = useState(0);
  const [approver, setApprover] = useState<any>(null);
  const [pay, setPay] = useState(false);
  const [done, setDone] = useState<any>(null);
  const [memberPick, setMemberPick] = useState(false);
  const [discDlg, setDiscDlg] = useState(false);
  const [cam, setCam] = useState(false);
  const [check, setCheck] = useState<any>(null);
  const [showCart, setShowCart] = useState(false);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [closing, setClosing] = useState(false);
  const inp = useRef<HTMLInputElement>(null);

  const member = members.find((m) => m.id === memberId);
  const mtype = member ? mtypes.find((t) => t.id === member.memberTypeId) : null;
  const priced = priceCart(cart, mtype?.diskonPersen || 0, promos, manualPromo);
  const total = Math.max(0, priced.net - diskonManual);
  const belowCost = priced.lines.filter((l) => {
    const share = priced.net ? (diskonManual * l.net) / priced.net : 0;
    return l.net - share < cat.cost(l.productId, l.qty * l.isiPcs);
  });

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s ? cat.products.filter((p) => p.nama.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s) || cat.unitsOf(p.id).some((u) => u.barcode === s)) : cat.products;
    return list.slice(0, 40);
  }, [q, cat]);

  const add = (u: any) => {
    const p = cat.products.find((x) => x.id === u.productId);
    if (!p) return;
    const inCartPcs = cart.filter((l) => l.productId === p.id).reduce((s, l) => s + l.qty * l.isiPcs, 0);
    if (inCartPcs + u.isiPcs > cat.stock(p.id)) { toast(`Stok ${p.nama} tidak cukup`, 'err'); return; }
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
    if (qty * l.isiPcs + other > cat.stock(l.productId)) { toast('Stok tidak cukup', 'err'); return; }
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
  const scan = (code: string) => {
    const u = cat.units.find((x) => x.barcode && x.barcode === code.trim());
    if (u) { check ? setCheck(u) : add(u); setQ(''); return true; }
    return false;
  };
  const onEnter = () => {
    if (scan(q)) return;
    if (results.length === 1) { const us = cat.unitsOf(results[0].id); if (us.length) { add(us[0]); setQ(''); } }
  };
  const reset = () => { setCart([]); setMemberId(null); setManualPromo(null); setDiskonManual(0); setApprover(null); setPay(false); setShowCart(false); setTimeout(() => inp.current?.focus(), 50); };

  const openPay = async () => {
    if (!cart.length) return;
    if (belowCost.length) {
      const a = await approve('sale.discount', `Harga akhir ${belowCost.map((l) => l.nama).join(', ')} di bawah modal`);
      if (!a) return;
      setApprover(a);
    }
    setPay(true);
  };

  useEffect(() => { inp.current?.focus(); }, []);

  return (
    <div className="pos">
      <section className="pos-l">
        <div className="shift-bar"><span className="small muted">Shift {user.nama} sejak {jam(shift.mulaiAt)}</span><button className="ghost" onClick={() => (cart.length ? toast('Selesaikan atau kosongkan belanjaan dulu sebelum tutup shift', 'err') : setClosing(true))}>Tutup shift</button></div>
        <div className="searchbar">
          <input ref={inp} className="search" placeholder="Scan barcode, atau ketik nama obat" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onEnter()} aria-label="Cari obat" />
          <button onClick={() => setCam(true)} title="Scan barcode pakai kamera HP" aria-label="Scan pakai kamera"><Icon name="scan" /><span>Kamera</span></button>
          <button className={check ? 'primary' : ''} onClick={() => setCheck(check ? null : {})} title="Lihat harga tanpa memasukkan ke belanjaan" aria-label="Cek harga"><Icon name="tag" /><span>Cek harga</span></button>
        </div>
        {check ? <Hint>Mode cek harga sedang aktif. Scan atau ketuk obat untuk melihat harganya. Barang tidak masuk ke belanjaan. Ketuk "Cek harga" lagi untuk kembali jualan.</Hint>
          : !cart.length && !q && <Hint>Ketuk harga di kotak obat (strip, box, atau pcs) untuk memasukkannya ke belanjaan. Bisa juga scan barcode atau ketik nama obat.</Hint>}
        {q && !results.length && <p className="empty"><b>Obat "{q}" tidak ditemukan</b>Coba ketik sebagian nama saja, misalnya "para" untuk Paracetamol.</p>}
        <div className="grid">
          {results.map((p) => {
            const us = cat.unitsOf(p.id);
            const st = cat.stock(p.id);
            const ed = (cat.byProd[p.id] || []).find((b) => b.ed >= ymd(Date.now()))?.ed;
            return (
              <div key={p.id} className={'card prod' + (st <= 0 ? ' out' : '')}>
                <div className="prod-h"><b>{p.nama}</b>{p.tipe === 'racikan' && <Badge tone="blue">Racikan</Badge>}{p.golongan === 'Keras' && <Badge tone="red">Obat keras</Badge>}</div>
                <small className="muted">{st > 0 ? <>Sisa {stockText(st, us)}{ed ? ` · ED ${tgl(ed)}` : ''}</> : 'Stok habis'}</small>
                <div className="units">
                  {us.map((u) => (
                    <button key={u.id} disabled={!check && st < u.isiPcs} onClick={() => (check ? setCheck(u) : add(u))}>
                      <span>{u.nama}</span><b>{rp(u.hargaJual)}</b>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className={'pos-r' + (showCart ? ' open' : '')}>
        <div className="slip">
        <div className="cart-h" onClick={() => setShowCart((v) => !v)}>
          <div><b>Belanjaan</b><div className="muted small">{cart.length ? `${cart.reduce((a, l) => a + l.qty, 0)} barang` : 'masih kosong'}</div></div>
          <b className="peek">{rp(total)}</b>
          {!showCart && cart.length > 0 ? <button className="primary peek peek-pay" onClick={(e) => { e.stopPropagation(); openPay(); }}>Bayar</button> : <span className="peek small muted">{showCart ? 'Tutup' : 'Lihat'}</span>}
        </div>
        <div className="cart-list">
          {!cart.length && <div className="empty"><b>Belum ada barang</b><span>Barang yang dipilih akan muncul di sini, seperti di struk.</span></div>}
          {priced.lines.map((l) => (
            <div key={l.key} className="line">
              <div className="line-t"><b>{l.nama}</b><small className="muted">{l.unitNama} · {rp(l.hargaSatuan)}</small></div>
              <div className="line-q">
                <button onClick={() => setQty(l.key, l.qty - 1)} aria-label={l.qty <= 1 ? 'Hapus dari belanjaan' : 'Kurangi'}>{l.qty <= 1 ? <Icon name="silang" size={18} /> : '−'}</button>
                <QtyInput value={l.qty} onCommit={(n) => setQty(l.key, n)} />
                <button onClick={() => setQty(l.key, l.qty + 1)} aria-label="Tambah">+</button>
                <span className="amt">{rp(l.net)}</span>
              </div>
              {(l.diskonPromo > 0 || l.diskonMember > 0) && <small className="disc">{l.diskonPromo > 0 && `${l.promoNama} −${rp(l.diskonPromo)} `}{l.diskonMember > 0 && `Potongan member −${rp(l.diskonMember)}`}</small>}
            </div>
          ))}
        </div>
        <div className="cart-f">
          <div className="cart-opts">
            <button className={member ? 'on' : ''} onClick={() => (member ? setMemberId(null) : setMemberPick(true))} title={member ? 'Ketuk untuk melepas member' : 'Pilih pelanggan member'}>{member ? `${member.nama} · ${mtype?.diskonPersen}% (lepas)` : 'Pelanggan member?'}</button>
            <button className={manualPromo || diskonManual ? 'on' : ''} onClick={() => setDiscDlg(true)}>{manualPromo || diskonManual ? 'Diskon dipakai' : 'Beri diskon'}</button>
          </div>
          <dl className="sum">
            <dt>Harga barang</dt><dd>{rp(priced.subtotal)}</dd>
            {priced.diskonPromo > 0 && <><dt>Promo</dt><dd>−{rp(priced.diskonPromo)}</dd></>}
            {priced.diskonMember > 0 && <><dt>Potongan member</dt><dd>−{rp(priced.diskonMember)}</dd></>}
            {diskonManual > 0 && <><dt>Diskon tambahan</dt><dd>−{rp(diskonManual)}</dd></>}
            <dt className="tot">Total bayar</dt><dd className="tot">{rp(total)}</dd>
          </dl>
          {belowCost.length > 0 && <p className="warn">Setelah diskon, harga {belowCost.map((l) => l.nama).join(', ')} jadi di bawah modal. Saat bayar akan diminta persetujuan apoteker atau pemilik.</p>}
          <div className="row">
            <button className="ghost" onClick={() => setRemoval({ kind: 'kosong' })} disabled={!cart.length}>Kosongkan</button>
            <button className="primary grow pay-btn" onClick={openPay} disabled={!cart.length}>Bayar {rp(total)}</button>
          </div>
        </div>
        </div>
      </section>

      {memberPick && <MemberPicker members={members} mtypes={mtypes} onPick={(id) => { setMemberId(id); setMemberPick(false); }} onClose={() => setMemberPick(false)} />}
      {discDlg && <DiscountDialog promos={promos.filter((p) => p.butuhIzin && promoActive(p))} current={{ manualPromo, diskonManual }} max={priced.net}
        onClose={() => setDiscDlg(false)}
        onApply={async (pid, d) => {
          if (pid || d) { const a = can('sale.discount') ? user : await approve('sale.discount', 'Diskon manual / promo khusus'); if (!a) return; setApprover(a); }
          setManualPromo(pid); setDiskonManual(d); setDiscDlg(false);
        }} />}
      {pay && <PayDialog total={total} onClose={() => setPay(false)} onPay={async (metode, dibayar, ref) => {
        try {
          const sale = await createSale({ items: priced.lines, memberId, memberNama: member?.nama, memberTypeNama: mtype?.nama, diskonManual, metodeBayar: metode, dibayar, refBayar: ref, actor: actorOf(user), approvedBy: approver && approver.id !== user.id ? actorOf(approver) : null, shiftId: shift.id });
          reset(); setDone(sale);
        } catch (e: any) { toast(e.message, 'err'); }
      }} />}
      {done && <ReceiptModal sale={done} auto onClose={() => { setDone(null); inp.current?.focus(); }} />}
      {cam && <CameraScan onCode={(c) => { setCam(false); if (!scan(c)) toast(`Barcode ${c} tidak dikenal`, 'err'); }} onClose={() => setCam(false)} />}
      {check && check.id && <PriceCheck unit={check} cat={cat} promos={promos} mtypes={mtypes} onClose={() => setCheck({})} onAdd={(u: any) => { setCheck(null); add(u); }} />}
      {removal && <RemoveDialog r={removal} cart={cart} onClose={() => setRemoval(null)} onOk={(a) => doRemoval(removal, a)} />}
      {closing && <CloseShift shift={shift} onClose={() => setClosing(false)} />}
    </div>
  );
}

function MemberPicker({ members, mtypes, onPick, onClose }: any) {
  const [s, setS] = useState('');
  const list = members.filter((m: any) => (m.nama + ' ' + (m.telepon || '')).toLowerCase().includes(s.toLowerCase()));
  return (
    <Modal title="Pilih pelanggan member" onClose={onClose}>
      <input autoFocus placeholder="Cari nama atau nomor HP" value={s} onChange={(e) => setS(e.target.value)} />
      <div className="list">
        {list.map((m: any) => { const t = mtypes.find((x: any) => x.id === m.memberTypeId); return (
          <button key={m.id} className="list-i" onClick={() => onPick(m.id)}><b>{m.nama}</b><small>{t?.nama} · potongan {t?.diskonPersen}% · {m.telepon}</small></button>
        ); })}
      </div>
    </Modal>
  );
}

function DiscountDialog({ promos, current, max, onApply, onClose }: any) {
  const [pid, setPid] = useState<string | null>(current.manualPromo);
  const [d, setD] = useState<number>(current.diskonManual);
  return (
    <Modal title="Beri diskon" onClose={onClose}>
      <p className="muted small">Kalau akun ini belum boleh memberi diskon, nanti diminta PIN apoteker atau pemilik.</p>
      <label>Promo khusus
        <select value={pid || ''} onChange={(e) => setPid(e.target.value || null)}>
          <option value="">Tanpa promo khusus</option>
          {promos.map((p: any) => <option key={p.id} value={p.id}>{p.nama}</option>)}
        </select>
      </label>
      <label>Potongan harga (Rp) untuk seluruh belanjaan<MoneyInput value={d} onChange={(n) => setD(Math.min(n, max))} /></label>
      <div className="row end"><button className="ghost" onClick={() => onApply(null, 0)}>Tanpa diskon</button><button className="primary" onClick={() => onApply(pid, d)}>Pakai diskon ini</button></div>
    </Modal>
  );
}

const METODE_INFO: Record<string, string> = { tunai: 'Uang kertas / koin', qris_mandiri: 'Scan di aplikasi QRIS', edc_bri: 'Gesek kartu di mesin BRI', edc_bca: 'Gesek kartu di mesin BCA' };

function PayDialog({ total, onPay, onClose }: { total: number; onPay: (m: string, d: number, r: string) => Promise<void>; onClose: () => void }) {
  const [m, setM] = useState('tunai');
  const [d, setD] = useState(0);
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const quick = Array.from(new Set([Math.ceil(total / 5000) * 5000, Math.ceil(total / 10000) * 10000, Math.ceil(total / 50000) * 50000, Math.ceil(total / 100000) * 100000])).filter((x) => x > total).slice(0, 3);
  const ok = m !== 'tunai' || d >= total;
  return (
    <Modal title="Pembayaran" onClose={onClose}>
      <div className="total-box"><span>Yang harus dibayar</span><b>{rp(total)}</b></div>
      <p className="muted small" style={{ margin: '0 0 4px' }}>Pelanggan bayar pakai apa?</p>
      <div className="methods">{METODE.map((x) => <button key={x.kode} className={m === x.kode ? 'primary' : ''} aria-pressed={m === x.kode} onClick={() => setM(x.kode)}>{x.nama}<small>{METODE_INFO[x.kode]}</small></button>)}</div>
      {m === 'tunai' ? (
        <>
          <div className="quick">
            <button onClick={() => setD(total)}>Uang pas</button>
            {quick.map((x) => <button key={x} onClick={() => setD(x)}>{rp(x)}</button>)}
          </div>
          <label>Atau ketik uang yang diterima<MoneyInput autoFocus value={d} onChange={setD} placeholder="0" /></label>
          {d > 0 && (d >= total ? <p className="change">Kembalian {rp(d - total)}</p> : <p className="change short">Uangnya masih kurang {rp(total - d)}</p>)}
        </>
      ) : (
        <>
          <p className="hint" style={{ display: 'block' }}>Proses pembayarannya di {m.startsWith('qris') ? 'aplikasi QRIS' : 'mesin EDC'} seperti biasa. Kalau sudah berhasil, tekan Simpan di bawah. Nomor dari struk mesin boleh dicatat supaya mudah dicocokkan dengan rekening.</p>
          <label>Nomor di struk mesin (boleh dikosongkan)<input autoFocus value={ref} onChange={(e) => setRef(e.target.value)} /></label>
        </>
      )}
      <div className="row end"><button className="ghost" onClick={onClose}>Kembali</button>
        <button className="primary pay-btn grow" disabled={!ok || busy} onClick={async () => { setBusy(true); await onPay(m, m === 'tunai' ? d : total, ref); setBusy(false); }}>{busy ? 'Menyimpan…' : 'Simpan & cetak struk'}</button></div>
    </Modal>
  );
}

function PriceCheck({ unit, cat, promos, mtypes, onClose, onAdd }: any) {
  const { user } = useApp();
  const p = cat.products.find((x: any) => x.id === unit.productId);
  // Cek harga ikut tercatat: sering cek harga tanpa penjualan bisa jadi petunjuk di Pengawasan kasir.
  useEffect(() => { if (p) logActivity(actorOf(user), 'Cek harga', p.nama); }, [unit.productId]);
  const us = cat.unitsOf(unit.productId);
  const line = (u: any) => ({ key: u.id, productId: u.productId, nama: p?.nama, unitNama: u.nama, isiPcs: u.isiPcs, qty: 1, hargaSatuan: u.hargaJual });
  const now = priceCart(us.map(line), 0, promos, null);
  const active = promos.filter((x: any) => !x.butuhIzin && promoActive(x) && (x.cakupan === 'semua' || (x.produkIds || []).includes(unit.productId)));
  const mt = mtypes.filter((t: any) => t.aktif !== false);
  const st = cat.stock(unit.productId);
  return (
    <Modal title="Cek harga" onClose={onClose} wide>
      <h3 style={{ marginTop: 0 }}>{p?.nama}</h3>
      <p className="muted small">Harga di bawah ini dari sistem. Kasir tidak bisa mengubahnya.</p>
      <table className="keep price-tbl"><thead><tr><th>Satuan</th><th>Harga</th><th></th></tr></thead>
        <tbody>{us.map((u: any, i: number) => { const l = now.lines[i]; return (
          <tr key={u.id} className={u.id === unit.id ? 'hl' : ''}>
            <td><b>{u.nama}</b><br /><small className="muted">isi {u.isiPcs} pcs</small></td>
            <td>{l.diskonPromo > 0 ? <><s className="muted">{rp(u.hargaJual)}</s><br /><b>{rp(l.net)}</b></> : <b>{rp(u.hargaJual)}</b>}</td>
            <td><button className="primary" disabled={st < u.isiPcs} onClick={() => onAdd(u)}>Masukkan ke keranjang</button></td>
          </tr>); })}</tbody></table>
      {active.length > 0 ? active.map((x: any) => <p key={x.id} className="small"><Badge tone="green">Promo</Badge> {x.nama}, berlaku {x.mulai ? tgl(x.mulai) : 'sekarang'} sampai {x.selesai ? tgl(x.selesai) : 'dihentikan'}</p>) : <p className="small muted">Tidak ada promo untuk obat ini.</p>}
      {mt.length > 0 && <>
        <h4 style={{ margin: '14px 0 4px' }}>Harga untuk member</h4>
        <table className="keep"><thead><tr><th>Member</th>{us.map((u: any) => <th key={u.id}>{u.nama}</th>)}</tr></thead>
          <tbody>{mt.map((t: any) => { const pc = priceCart(us.map(line), t.diskonPersen || 0, promos, null); return <tr key={t.id}><td>{t.nama} ({t.diskonPersen}%)</td>{pc.lines.map((l: any) => <td key={l.key}>{rp(l.net)}</td>)}</tr>; })}</tbody></table>
      </>}
      <p className="muted small">Sisa stok {stockText(st, us)}</p>
    </Modal>
  );
}

export function CameraScan({ onCode, onClose }: { onCode: (c: string) => void; onClose: () => void }) {
  const v = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  const [manual, setManual] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null, stop = false;
    (async () => {
      try {
        const BD = (window as any).BarcodeDetector;
        if (!BD) throw new Error('Browser ini belum mendukung scan kamera (BarcodeDetector). Pakai Chrome di Android, atau scanner PDA.');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        v.current!.srcObject = stream; await v.current!.play();
        const det = new BD({ formats: ['ean_13', 'ean_8', 'code_128', 'qr_code', 'upc_a'] });
        const loop = async () => {
          if (stop) return;
          try { const r = await det.detect(v.current); if (r.length) { onCode(r[0].rawValue); return; } } catch { /* frame belum siap */ }
          requestAnimationFrame(loop);
        };
        loop();
      } catch (e: any) { setErr(/Permission|NotAllowed|policy/i.test(String(e?.name) + e?.message) ? 'Kamera tidak bisa dibuka di halaman ini. Buka aplikasi langsung di Chrome, atau ketik angka barcodenya di bawah.' : e.message); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <Modal title="Scan barcode pakai kamera" onClose={onClose}>
      {!err && <video ref={v} className="cam" muted playsInline />}
      {err && <p className="warn">{err}</p>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); manual && onCode(manual); }}>
        <input placeholder="Atau ketik angka barcode" value={manual} onChange={(e) => setManual(e.target.value)} /><button className="primary">Cari</button>
      </form>
    </Modal>
  );
}
