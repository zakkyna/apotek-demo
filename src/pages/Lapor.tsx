import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { Cross, Icon } from '../ui';
import { rp, ymd, tgl, jam } from '../lib/fmt';
import { checkCode, submitReport } from '../lib/fraud';

/** Kecilkan foto supaya hemat tempat. Bila kanvas tidak tersedia, simpan apa adanya (maks ~1,5 MB). */
async function readPhoto(f: File): Promise<string> {
  const raw: string = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); });
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = raw; });
    const sc = Math.min(1, 900 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
    const ctx = c.getContext('2d'); if (!ctx) throw new Error('no canvas');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.75);
  } catch { return raw.length < 2_000_000 ? raw : ''; }
}

function Photo({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="photo-in">{label}
      <input type="file" accept="image/*" capture="environment" onChange={async (e) => { const f = e.target.files?.[0]; if (f) onChange(await readPhoto(f)); }} />
      {value && <img src={value} alt="" />}
    </label>
  );
}

/** Halaman yang dibuka pelanggan dari QR di struk. Tidak perlu login. */
export function Lapor({ path, onBack }: { path: string; onBack: () => void }) {
  const [noPart, qs = ''] = path.replace(/^lapor\//, '').split('?');
  const noStruk = decodeURIComponent(noPart);
  const k = new URLSearchParams(qs).get('k') || '';
  const settings = useLiveQuery(() => db.settings.get('main'), []) || ({} as any);
  const sale = useLiveQuery(async () => (await db.sales.where('noStruk').equals(noStruk).first()) || null, [noStruk]);
  const products = useLiveQuery(() => db.products.filter((p) => p.aktif).toArray(), []) || [];
  const units = useLiveQuery(() => db.productUnits.toArray(), []) || [];
  const [kat, setKat] = useState<'' | 'lebih' | 'kurang' | 'bayar_lebih'>('');
  const [pid, setPid] = useState('');
  const [unitId, setUnitId] = useState('');
  const [qty, setQty] = useState(1);
  const [ed, setEd] = useState('');
  const [bayar, setBayar] = useState(0);
  const [wa, setWa] = useState('');
  const [fStruk, setFStruk] = useState('');
  const [fBarang, setFBarang] = useState('');
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const pUnits = useMemo(() => units.filter((u) => u.productId === pid).sort((a, b) => a.isiPcs - b.isiPcs), [units, pid]);
  const unit = pUnits.find((u) => u.id === unitId) || pUnits[0];

  const shell = (body: React.ReactNode) => (
    <div className="lapor">
      <div className="lapor-h"><span className="logo"><Cross /></span><b>{settings.namaApotek || 'Apotek'}</b></div>
      <p className="notice">Contoh tampilan. Di aplikasi sungguhan, halaman ini dibuka di HP pelanggan lewat server apotek, dan laporan langsung masuk ke pemilik.</p>
      <div className="card stack-f lapor-b">{body}</div>
      <div className="row"><button className="ghost" onClick={onBack}>Kembali ke aplikasi</button></div>
    </div>
  );

  if (sale === undefined) return shell(<p>Sebentar…</p>);
  if (!sale || checkCode(sale) !== k.toUpperCase()) return shell(<><h2>Struk tidak ditemukan</h2><p>Periksa lagi QR di struk Anda, atau tanyakan langsung ke kasir.</p></>);
  if (ymd(sale.createdAt) !== ymd(Date.now())) return shell(<><h2>Laporan sudah lewat waktunya</h2><p>Laporan hanya bisa dikirim di hari yang sama dengan struk. Struk ini tanggal {tgl(sale.createdAt)}.</p></>);
  if (sent) return shell(<><h2>Laporan terkirim</h2><p>Terima kasih. Laporan Anda diterima pemilik apotek, bukan kasir. Pemilik akan memeriksanya dan menghubungi Anda lewat WhatsApp.</p></>);

  const waOk = wa.replace(/\D/g, '').length >= 9;
  const valid = kat === 'lebih' ? !!pid && !!unit && qty > 0 && !!fStruk && !!fBarang && waOk : kat === 'bayar_lebih' ? bayar > sale.total && !!fStruk && waOk : false;
  const send = async () => {
    setErr(''); setBusy(true);
    try {
      const p = products.find((x) => x.id === pid);
      await submitReport({
        saleId: sale.id, noStruk: sale.noStruk, kasirId: sale.kasirId, kasirNama: sale.kasirNama, strukTotal: sale.total, strukAt: sale.createdAt,
        kategori: kat, wa: wa.replace(/\D/g, ''), fotoStruk: fStruk, fotoBarang: fBarang,
        ...(kat === 'lebih' ? { productId: pid, nama: p?.nama, unitNama: unit.nama, qty, qtyPcs: qty * unit.isiPcs, ed: ed || null } : { bayar }),
      }, settings);
      setSent(true);
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };

  return shell(<>
    <h2>Struk tidak sesuai?</h2>
    <p className="muted small">Struk {sale.noStruk} · {jam(sale.createdAt)} · total {rp(sale.total)}</p>
    <p>Apa yang tidak sesuai?</p>
    <div className="lapor-opts">
      <button className={kat === 'lebih' ? 'primary' : ''} onClick={() => setKat('lebih')}>Saya menerima barang lebih banyak dari yang tertulis di struk</button>
      <button className={kat === 'kurang' ? 'primary' : ''} onClick={() => setKat('kurang')}>Barang yang saya terima kurang dari struk</button>
      <button className={kat === 'bayar_lebih' ? 'primary' : ''} onClick={() => setKat('bayar_lebih')}>Saya membayar lebih dari total di struk</button>
    </div>
    {kat === 'kurang' && <p className="hint"><Icon name="info" size={20} /><span>Silakan kembali ke kasir dengan membawa struk ini. Kasir akan memberikan barang yang kurang.</span></p>}
    {kat === 'lebih' && <>
      <p className="muted small">Bila terbukti, Anda bisa mendapat voucher belanja. Pilih barang yang tidak tertulis di struk.</p>
      <label>Barang<select value={pid} onChange={(e) => { setPid(e.target.value); setUnitId(''); }}><option value="">Pilih barang</option>{products.map((p) => <option key={p.id} value={p.id}>{p.nama}</option>)}</select></label>
      {pid && <div className="form-grid">
        <label>Satuan<select value={unit?.id || ''} onChange={(e) => setUnitId(e.target.value)}>{pUnits.map((u) => <option key={u.id} value={u.id}>{u.nama}</option>)}</select></label>
        <label>Jumlah<input inputMode="numeric" value={qty || ''} onChange={(e) => setQty(Number(e.target.value.replace(/\D/g, '')) || 0)} /></label>
        <label>Tanggal kedaluwarsa (ED) di kemasan, bila terlihat<input type="date" value={ed} onChange={(e) => setEd(e.target.value)} /></label>
      </div>}
      <Photo label="Foto struk" value={fStruk} onChange={setFStruk} />
      <Photo label="Foto barang yang tidak tertulis di struk" value={fBarang} onChange={setFBarang} />
    </>}
    {kat === 'bayar_lebih' && <>
      <p className="muted small">Bila terbukti, selisihnya dikembalikan kepada Anda.</p>
      <label>Uang yang Anda bayarkan (Rp)<input inputMode="numeric" value={bayar ? bayar.toLocaleString('id-ID') : ''} onChange={(e) => setBayar(Number(e.target.value.replace(/\D/g, '')) || 0)} /></label>
      {bayar > 0 && bayar <= sale.total && <p className="small err">Jumlahnya harus lebih dari total di struk ({rp(sale.total)}).</p>}
      <Photo label="Foto struk" value={fStruk} onChange={setFStruk} />
    </>}
    {(kat === 'lebih' || kat === 'bayar_lebih') && <>
      <label>Nomor WhatsApp Anda<input inputMode="tel" placeholder="08…" value={wa} onChange={(e) => setWa(e.target.value)} /></label>
      {err && <p className="err">{err}</p>}
      <button className="primary" disabled={!valid || busy} onClick={send}>{busy ? 'Mengirim…' : 'Kirim laporan'}</button>
      <p className="muted small">Laporan hanya dibaca pemilik apotek.</p>
    </>}
  </>);
}
