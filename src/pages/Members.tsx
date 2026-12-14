import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, put } from '../db';
import { useApp, actorOf, Modal, Badge, Empty, MoneyInput, Tabs, TopButton, RowActions } from '../ui';
import { tgl, ymd, addDays, rp } from '../lib/fmt';
import { logActivity, changeCollector } from '../lib/core';
import { promoActive } from '../lib/pricing';
import { findMember, normPhone } from '../lib/scan';
import { browserPrint } from '../lib/printer';
import { ScanBox } from '../scanner';
import { qrSvg, qrDataUrl } from './Receipt';

const HURUF = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Kode kartu acak, jadi tidak bisa ditebak dari nomor urut. */
export const kodeMember = () => 'MBR-' + [...crypto.getRandomValues(new Uint8Array(6))].map((x) => HURUF[x % HURUF.length]).join('');
const esc = (t: string) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function Members() {
  const { can, page } = useApp();
  const tabs = [can('member.manage') && ['member', 'Member'], can('member.manage') && ['tipe', 'Jenis member'], can('promo.manage') && ['promo', 'Promo']].filter(Boolean) as string[][];
  const sub = (page || '').split('/')[1];
  const [tab, setTab] = useState(tabs.some((t) => t[0] === sub) ? sub : tabs[0]?.[0] || 'member');
  return (
    <div className="page">
      <div className="page-h"><h1>Pelanggan &amp; diskon</h1><Tabs items={tabs as [string, string][]} value={tab} onChange={setTab} /></div>
      {tab === 'member' && <MemberList />}
      {tab === 'tipe' && <TypeList />}
      {tab === 'promo' && <PromoList />}
    </div>
  );
}

function MemberList() {
  const { user, toast } = useApp();
  const ms = useLiveQuery(() => db.members.toArray(), []) || [];
  const ts = useLiveQuery(() => db.memberTypes.toArray(), []) || [];
  const [ed, setEd] = useState<any>(null);
  const [q, setQ] = useState('');
  const [kartu, setKartu] = useState<any>(null);
  const buatKartu = async (m: any) => setKartu(m.kode ? m : await put('members', { ...m, kode: kodeMember() }));
  const save = async () => {
    if (!ed.nama?.trim() || !ed.memberTypeId) return toast('Isi nama dan jenis member', 'err');
    if (normPhone(ed.telepon).length < 8) return toast('Isi nomor HP yang lengkap', 'err');
    const sama = ms.find((m) => m.id !== ed.id && normPhone(m.telepon) === normPhone(ed.telepon));
    if (sama) return toast(`Nomor ini sudah dipakai ${sama.nama}`, 'err');
    const old = ed.id ? await db.members.get(ed.id) : null;
    const r = await put('members', { ...ed, nama: ed.nama.trim(), kode: ed.kode || kodeMember() });
    const col = changeCollector(actorOf(user));
    if (old) { await col.log('member', r.id, r.nama, 'tipe', ts.find((t) => t.id === old.memberTypeId)?.nama, ts.find((t) => t.id === r.memberTypeId)?.nama); await col.log('member', r.id, r.nama, 'nama', old.nama, r.nama); await col.log('member', r.id, r.nama, 'telepon', old.telepon, r.telepon); }
    await logActivity(actorOf(user), old ? 'Ubah member' : 'Tambah member', r.nama, { perubahan: col.list });
    toast('Member tersimpan'); setEd(null); if (!old) setKartu(r);
  };
  const tepat = findMember(q, ms);
  const list = ms.filter((m) => !q || m.id === tepat?.id || (m.nama + m.telepon).toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <div className="row"><div className="grow"><ScanBox label="Cari member" placeholder="Nama, nomor HP, atau scan kartu" value={q} onChange={setQ} /></div><TopButton primary label="Tambah member" short="Member" icon="plus" onClick={() => setEd({ nama: '', telepon: '', memberTypeId: ts[0]?.id })} /></div>
      <table><thead><tr><th>Nama</th><th className="nl">Telepon</th><th className="mv">Jenis member</th><th></th></tr></thead>
        <tbody>{list.map((m) => { const t = ts.find((x) => x.id === m.memberTypeId); return <tr key={m.id}><td>{m.nama}</td><td>{m.telepon}</td><td>{t?.nama} <Badge tone="blue">{t?.diskonPersen}%</Badge></td><td><RowActions title={m.nama} items={[{ label: 'Ubah', onClick: () => setEd({ ...m }) }, { label: 'Kartu member', onClick: () => buatKartu(m) }]} /></td></tr>; })}</tbody></table>
      {ed && <Modal title={ed.id ? 'Ubah member' : 'Tambah member'} onClose={() => setEd(null)}>
        <label>Nama<input value={ed.nama} onChange={(e) => setEd({ ...ed, nama: e.target.value })} autoFocus /></label>
        <label>Nomor HP<input value={ed.telepon} inputMode="tel" onChange={(e) => setEd({ ...ed, telepon: e.target.value })} /></label>
        <label>Jenis member<select value={ed.memberTypeId} onChange={(e) => setEd({ ...ed, memberTypeId: e.target.value })}>{ts.filter((t) => t.aktif).map((t) => <option key={t.id} value={t.id}>{t.nama} ({t.diskonPersen}%)</option>)}</select></label>
        <div className="row end"><button className="ghost" onClick={() => setEd(null)}>Batal</button><button className="primary" onClick={save}>Simpan</button></div>
      </Modal>}
      {kartu && <Modal title="Kartu member" onClose={() => setKartu(null)}>
        <div className="kartu"><span className="qr" role="img" aria-label="QR kartu member" dangerouslySetInnerHTML={{ __html: qrSvg(kartu.kode) }} /><div><b>{kartu.nama}</b><span>{ts.find((t) => t.id === kartu.memberTypeId)?.nama}</span><code>{kartu.kode}</code></div></div>
        <div className="row end"><button className="ghost" onClick={() => setKartu(null)}>Tutup</button><button className="primary" onClick={() => { if (!browserPrint(`<div style="text-align:center"><img src="${qrDataUrl(kartu.kode)}" style="width:150px"><br><b>${esc(kartu.nama)}</b><br>${esc(kartu.kode)}</div>`)) toast('Tidak bisa mencetak di sini. Buka aplikasi di Chrome.', 'err'); }}>Cetak kartu</button></div>
      </Modal>}
    </>
  );
}

function TypeList() {
  const { user, toast } = useApp();
  const ts = useLiveQuery(() => db.memberTypes.toArray(), []) || [];
  const ms = useLiveQuery(() => db.members.toArray(), []) || [];
  const [ed, setEd] = useState<any>(null);
  const save = async () => {
    const pct = Number(ed.diskonPersen);
    if (!ed.nama?.trim() || !(pct >= 0 && pct <= 100)) return toast('Isi nama dan diskon 0 sampai 100', 'err');
    const old = ed.id ? await db.memberTypes.get(ed.id) : null;
    const r = await put('memberTypes', { ...ed, diskonPersen: pct });
    const a = actorOf(user);
    const col = changeCollector(a);
    if (old) { await col.log('tipe member', r.id, r.nama, 'nama', old.nama, r.nama); await col.log('tipe member', r.id, r.nama, 'diskon %', old.diskonPersen, r.diskonPersen); await col.log('tipe member', r.id, r.nama, 'aktif', old.aktif ? 'ya' : 'tidak', r.aktif ? 'ya' : 'tidak'); }
    else await col.log('tipe member', r.id, r.nama, 'dibuat', null, `${r.diskonPersen}%`);
    await logActivity(a, old ? 'Ubah tipe member' : 'Tambah tipe member', `${r.nama} ${r.diskonPersen}%`, { perubahan: col.list });
    toast('Jenis member tersimpan'); setEd(null);
  };
  return (
    <>
      <div className="row end"><TopButton primary label="Tambah jenis member" short="Jenis" icon="plus" onClick={() => setEd({ nama: '', diskonPersen: 5, aktif: true })} /></div>
      <table><thead><tr><th>Jenis member</th><th className="mv">Diskon</th><th>Jumlah pelanggan</th><th className="nl">Status</th><th></th></tr></thead>
        <tbody>{ts.map((t) => <tr key={t.id}><td>{t.nama}</td><td>{t.diskonPersen}%</td><td>{ms.filter((m) => m.memberTypeId === t.id).length}</td><td>{t.aktif ? <Badge tone="green">Aktif</Badge> : <Badge>Tidak dipakai</Badge>}</td><td><button className="ghost" onClick={() => setEd({ ...t })}>Ubah</button></td></tr>)}</tbody></table>
      {ed && <Modal title={ed.id ? 'Ubah jenis member' : 'Tambah jenis member'} onClose={() => setEd(null)}>
        <label>Nama jenis member<input value={ed.nama} onChange={(e) => setEd({ ...ed, nama: e.target.value })} autoFocus placeholder="misalnya Mitra Faskes" /></label>
        <label>Diskon (%)<input type="number" min={0} max={100} value={ed.diskonPersen} onChange={(e) => setEd({ ...ed, diskonPersen: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={ed.aktif} onChange={(e) => setEd({ ...ed, aktif: e.target.checked })} /> Aktif</label>
        <div className="row end"><button className="ghost" onClick={() => setEd(null)}>Batal</button><button className="primary" onClick={save}>Simpan</button></div>
      </Modal>}
    </>
  );
}

function PromoList() {
  const { user, toast } = useApp();
  const ps = useLiveQuery(() => db.promos.toArray(), []) || [];
  const prods = useLiveQuery(() => db.products.toArray(), []) || [];
  const [ed, setEd] = useState<any>(null);
  const save = async () => {
    if (!ed.nama?.trim() || !(Number(ed.nilai) > 0)) return toast('Isi nama dan besar promo', 'err');
    if (ed.cakupan === 'produk' && !ed.produkIds.length) return toast('Pilih barangnya', 'err');
    const old = ed.id ? await db.promos.get(ed.id) : null;
    const r = await put('promos', { ...ed, nilai: Number(ed.nilai) });
    const a = actorOf(user);
    const col = changeCollector(a);
    if (old) for (const f of ['nama', 'nilai', 'mulai', 'selesai', 'bolehGabungMember', 'butuhIzin', 'aktif']) await col.log('promo', r.id, r.nama, f, String(old[f]), String(r[f]));
    else await col.log('promo', r.id, r.nama, 'dibuat', null, `${r.nilai}${r.tipe === 'persen' ? '%' : ' rupiah'}`);
    await logActivity(a, old ? 'Ubah promo' : 'Tambah promo', r.nama, { perubahan: col.list });
    toast('Promo tersimpan'); setEd(null);
  };
  const fresh = () => ({ nama: '', tipe: 'persen', nilai: 10, cakupan: 'semua', produkIds: [], mulai: ymd(Date.now()), selesai: addDays(Date.now(), 30), bolehGabungMember: false, butuhIzin: false, aktif: true });
  return (
    <>
      <div className="row end"><TopButton primary label="Tambah promo" short="Promo" icon="plus" onClick={() => setEd(fresh())} /></div>
      <div className="scroll"><table><thead><tr><th>Promo</th><th className="mv">Besarnya</th><th className="nl">Tanggal berlaku</th><th>Untuk</th><th className="nl">Aturan</th><th></th></tr></thead>
        <tbody>{ps.map((p) => <tr key={p.id}><td>{p.nama} {promoActive(p) ? <Badge tone="green">Aktif</Badge> : <Badge>Tidak aktif</Badge>}</td><td>{p.tipe === 'persen' ? `${p.nilai}%` : rp(p.nilai) + '/satuan'}</td><td>{tgl(p.mulai)} – {tgl(p.selesai)}</td>
          <td>{p.cakupan === 'semua' ? 'Semua barang' : p.produkIds.map((id: string) => prods.find((x) => x.id === id)?.nama).join(', ')}</td>
          <td>{p.bolehGabungMember ? <Badge tone="blue">Bisa dengan diskon member</Badge> : null} {p.butuhIzin && <Badge tone="amber">Perlu izin</Badge>}</td>
          <td><button className="ghost" onClick={() => setEd({ ...p })}>Ubah</button></td></tr>)}</tbody></table></div>
      {ed && <Modal title={ed.id ? 'Ubah promo' : 'Tambah promo'} onClose={() => setEd(null)} wide>
        <div className="form-grid">
          <label>Nama promo<input value={ed.nama} onChange={(e) => setEd({ ...ed, nama: e.target.value })} autoFocus /></label>
          <label>Bentuk potongan<select value={ed.tipe} onChange={(e) => setEd({ ...ed, tipe: e.target.value })}><option value="persen">Persen (%)</option><option value="nominal">Potongan rupiah per satuan</option></select></label>
          <label>Besarnya{ed.tipe === 'persen' ? <input type="number" min={1} max={100} value={ed.nilai} onChange={(e) => setEd({ ...ed, nilai: e.target.value })} /> : <MoneyInput value={Number(ed.nilai)} onChange={(n) => setEd({ ...ed, nilai: n })} />}</label>
          <label>Mulai<input type="date" value={ed.mulai} onChange={(e) => setEd({ ...ed, mulai: e.target.value })} /></label>
          <label>Sampai<input type="date" value={ed.selesai} onChange={(e) => setEd({ ...ed, selesai: e.target.value })} /></label>
          <label>Berlaku untuk<select value={ed.cakupan} onChange={(e) => setEd({ ...ed, cakupan: e.target.value })}><option value="semua">Semua barang</option><option value="produk">Barang tertentu saja</option></select></label>
        </div>
        {ed.cakupan === 'produk' && <div className="wrap row">{prods.map((p) => <label key={p.id} className="check"><input type="checkbox" checked={ed.produkIds.includes(p.id)} onChange={(e) => setEd({ ...ed, produkIds: e.target.checked ? [...ed.produkIds, p.id] : ed.produkIds.filter((x: string) => x !== p.id) })} /> {p.nama}</label>)}</div>}
        <label className="check"><input type="checkbox" checked={ed.bolehGabungMember} onChange={(e) => setEd({ ...ed, bolehGabungMember: e.target.checked })} /> Bisa dipakai bersama diskon member</label>
        <label className="check"><input type="checkbox" checked={ed.butuhIzin} onChange={(e) => setEd({ ...ed, butuhIzin: e.target.checked })} /> Kasir harus minta izin</label>
        <label className="check"><input type="checkbox" checked={ed.aktif} onChange={(e) => setEd({ ...ed, aktif: e.target.checked })} /> Aktif</label>
        <div className="row end"><button className="ghost" onClick={() => setEd(null)}>Batal</button><button className="primary" onClick={save}>Simpan</button></div>
      </Modal>}
    </>
  );
}
