import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deviceCode, memoryOnly } from '../db';
import { useApp, actorOf, Confirm, Fold, Icon } from '../ui';
import { jamKerja } from '../lib/absen';
import { logActivity, saveSettings } from '../lib/core';
import { connectBluetooth, connectUsb, disconnect, testPrint, support } from '../lib/printer';
import { ResetData } from './Setup';
import { unduhCadangan } from './Perawatan';
import { usePrinter, blockedMsg } from './Receipt';
import { APP_MODE } from '../platform/host';
import { SyncPanel } from './SyncPanel';
import { bersama } from '../sync/bersama';
import { BUY_DEFAULT } from '../lib/buy';
import { DEFAULT_KALIMAT, paperUsed, resetPaper, paperLeft } from '../lib/fraud';

function NumField({ label, kosong, value, onChange }: { label: string; kosong?: string; value: any; onChange: (v: string) => void }) {
  return <label>{label}<input inputMode="numeric" placeholder={kosong || 'belum diatur'} value={value ?? ''} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} /></label>;
}

/** Isian baru dibuat setelah data termuat, supaya tidak pernah mulai dari kosong. */
export function Settings() {
  const { settings } = useApp();
  return settings.id ? <SettingsForm /> : <p className="pad">Sebentar…</p>;
}

function SettingsForm() {
  const { settings, user, toast, go } = useApp();
  const ini = useLiveQuery(() => db.devices.get(deviceCode()), []);
  const [s, setS] = useState({ ...settings });
  const [ask, setAsk] = useState(false);
  const printer = usePrinter();
  const [, bump] = useState(0);
  const f = s.fraud || {};
  const setF = (k: string, v: any) => setS({ ...s, fraud: { ...f, [k]: v } });
  const MAIN = { namaApotek: 'Nama apotek', alamat: 'Alamat', telepon: 'Telepon', footerStruk: 'Tulisan bawah struk', lebarKertas: 'Lebar kertas (mm)' };
  const FRAUD = { menitSusulan: 'Jarak transaksi susulan (menit)', voucherNilai: 'Nilai voucher', batasKlaimBulan: 'Batas klaim per WhatsApp per bulan', batasLaporWA: 'Batas sering melapor', strukPerGulungan: 'Struk per gulungan', peringatanSisaStruk: 'Peringatan sisa struk', linkLapor: 'Alamat halaman lapor', kalimatKompensasi: 'Kalimat kompensasi', bukaLaci: 'Laci terbuka otomatis' };
  const saveFraud = async () => { await saveSettings({ fraud: s.fraud || {} }, actorOf(user), 'aturan kasir', FRAUD); toast('Tersimpan'); };
  const b = s.belanja || {};
  const setB = (k: string, v: any) => setS({ ...s, belanja: { ...b, [k]: v } });
  const BELANJA = { hariData: 'Hari data pemakaian', hariStok: 'Stok untuk berapa hari', edBulan: 'Pengingat kedaluwarsa (bulan)' };
  const saveBuy = async () => { await saveSettings({ belanja: s.belanja || {} }, actorOf(user), 'saran belanja', BELANJA); toast('Tersimpan'); };
  const jk = s.jamKerja || [];
  const setJk = (i: number, k: string, v: string) => setS({ ...s, jamKerja: jk.map((j: any, n: number) => (n === i ? { ...j, [k]: v } : j)) });
  const saveJam = async () => {
    if (jamKerja(s).length !== jk.length) return toast('Jam selesai harus setelah jam mulai', 'err');
    const t = (x: any[]) => (x || []).map((j) => `${j.mulai}-${j.selesai}`).join(', ') || 'kosong';
    await saveSettings({ jamKerja: jk }, actorOf(user), `jam kerja ${t(jk)}`, {}); toast('Tersimpan');
  };
  const saveCari = async () => { await saveSettings({ kasirMinHuruf: Math.min(5, Number(s.kasirMinHuruf ?? 3)) }, actorOf(user), 'layar kasir', { kasirMinHuruf: 'Obat muncul setelah (huruf)' }); toast('Tersimpan'); };
  const save = async () => {
    if (!s.namaApotek?.trim()) return toast('Isi nama apotek', 'err');
    await saveSettings(Object.fromEntries(Object.keys(MAIN).map((k) => [k, s[k]])), actorOf(user), 'data apotek', MAIN); toast('Tersimpan');
  };
  const conn = async (f: () => Promise<any>) => { try { await f(); toast('Printer terhubung'); } catch (e: any) { toast(blockedMsg(e), 'err'); } };
  return (
    <div className="page">
      <div className="page-h"><h1>Pengaturan</h1></div>
      <Fold title="Data apotek">
        <div className="form-grid">
          <label>Nama apotek<input value={s.namaApotek} onChange={(e) => setS({ ...s, namaApotek: e.target.value })} /></label>
          <label>Alamat<input value={s.alamat} onChange={(e) => setS({ ...s, alamat: e.target.value })} /></label>
          <label>Telepon<input value={s.telepon} onChange={(e) => setS({ ...s, telepon: e.target.value })} /></label>
          <label>Ukuran kertas struk<select value={s.lebarKertas} onChange={(e) => setS({ ...s, lebarKertas: Number(e.target.value) })}><option value={58}>Kecil (58 mm)</option><option value={80}>Besar (80 mm)</option></select></label>
        </div>
        <label>Tulisan di bawah struk<textarea rows={3} value={s.footerStruk} onChange={(e) => setS({ ...s, footerStruk: e.target.value })} /></label>
        <div className="row end"><button className="primary" onClick={save}>Simpan</button></div>
      </Fold>
      <Fold title="Printer struk">
        <p>{printer ? <>Terhubung ke <b>{printer.name}</b></> : 'Belum terhubung'}</p>
        <div className="row wrap">
          <button disabled={!support.bluetooth} onClick={() => conn(connectBluetooth)}>Hubungkan lewat Bluetooth</button>
          <button disabled={!support.usb} onClick={() => conn(connectUsb)}>Hubungkan lewat kabel USB</button>
          {printer && <><button onClick={() => testPrint(settings).catch((e) => toast(e.message, 'err'))}>Coba cetak</button><button className="ghost" onClick={disconnect}>Putuskan</button></>}
        </div>
      </Fold>
      <Fold title="Layar kasir">
        <label>Daftar obat muncul setelah mengetik<select value={s.kasirMinHuruf ?? 3} onChange={(e) => setS({ ...s, kasirMinHuruf: Number(e.target.value) })}><option value={0}>Langsung tampil semua</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} huruf</option>)}</select></label>
        <div className="row end"><button className="primary" onClick={saveCari}>Simpan</button></div>
      </Fold>
      <Fold title="Jam kerja">
        <div className="jam-l">{jk.map((j: any, i: number) => <div key={i} className="jam-i"><label>Mulai<input type="time" value={j.mulai} onChange={(e) => setJk(i, 'mulai', e.target.value)} /></label><label>Selesai<input type="time" value={j.selesai} onChange={(e) => setJk(i, 'selesai', e.target.value)} /></label><button className="ghost icon" aria-label="Hapus jam kerja" onClick={() => setS({ ...s, jamKerja: jk.filter((_: any, k: number) => k !== i) })}><Icon name="silang" size={18} /></button></div>)}</div>
        <p className="muted small">Yang lupa menekan Akhiri kerja dicatat selesai {jk.length ? 'di jam selesainya' : 'di akhir hari'} dan diberi tanda Tidak diakhiri.</p>
        <div className="row end">{jk.length < 4 && <button onClick={() => setS({ ...s, jamKerja: [...jk, { mulai: '08:00', selesai: '16:00' }] })}>Tambah jam kerja</button>}<button className="primary" onClick={saveJam}>Simpan</button></div>
      </Fold>
      <Fold title="Saran belanja">
        <div className="form-grid">
          <NumField label="Lihat penjualan berapa hari terakhir" kosong={`${BUY_DEFAULT.hariData}`} value={b.hariData} onChange={(v) => setB('hariData', v)} />
          <NumField label="Stok harus cukup untuk berapa hari" kosong={`${BUY_DEFAULT.hariStok}`} value={b.hariStok} onChange={(v) => setB('hariStok', v)} />
          <label>Ingatkan sebelum kedaluwarsa<select value={b.edBulan ?? BUY_DEFAULT.edBulan} onChange={(e) => setB('edBulan', Number(e.target.value))}><option value={1}>1 bulan</option><option value={2}>2 bulan</option><option value={3}>3 bulan</option><option value={6}>6 bulan</option></select></label>
        </div>
        <div className="row end"><button className="primary" onClick={saveBuy}>Simpan</button></div>
      </Fold>
      <Fold title="Aturan kasir">
        <div className="form-grid">
          <NumField label="Tandai transaksi yang menyusul dalam (menit)" value={f.menitSusulan} onChange={(v) => setF('menitSusulan', v)} />
          <NumField label="Voucher untuk pelapor (Rp)" value={f.voucherNilai} onChange={(v) => setF('voucherNilai', v)} />
          <NumField label="Laporan per nomor WhatsApp, paling banyak sebulan" value={f.batasKlaimBulan} onChange={(v) => setF('batasKlaimBulan', v)} />
          <NumField label="Tandai sering melapor mulai (kali sebulan)" value={f.batasLaporWA} onChange={(v) => setF('batasLaporWA', v)} />
          <NumField label="Satu gulung kertas cukup untuk (struk)" value={f.strukPerGulungan} onChange={(v) => setF('strukPerGulungan', v)} />
          <NumField label="Ingatkan saat kertas tinggal (struk)" value={f.peringatanSisaStruk} onChange={(v) => setF('peringatanSisaStruk', v)} />
          <label>Alamat web laporan pelanggan<input placeholder="boleh kosong" value={f.linkLapor || ''} onChange={(e) => setF('linkLapor', e.target.value)} /></label>
          <label className="check"><input type="checkbox" checked={f.bukaLaci !== false} onChange={(e) => setF('bukaLaci', e.target.checked)} /> Laci terbuka sendiri saat bayar tunai</label>
        </div>
        <label>Ajakan melapor di struk<textarea rows={2} value={f.kalimatKompensasi ?? DEFAULT_KALIMAT} onChange={(e) => setF('kalimatKompensasi', e.target.value)} /></label>
        <div className="row end"><button className="primary" onClick={saveFraud}>Simpan</button></div>
        <h4 style={{ margin: '8px 0 0' }}>Kertas struk</h4>
        <p>{paperUsed()} struk tercetak{paperLeft(settings) !== null ? `, sisa sekitar ${paperLeft(settings)}` : ''}</p>
        <div className="row"><button onClick={async () => { resetPaper(); bump((x) => x + 1); await logActivity(actorOf(user), 'Ganti gulungan struk', `perangkat ${deviceCode()}`); toast('Gulungan baru dicatat'); }}>Sudah ganti gulungan</button></div>
      </Fold>
      <Fold title="Perangkat ini">
        <p>Nama: <b>{ini?.nama}</b><br />Kode di nomor struk: <b>{deviceCode()}</b></p>
        {memoryOnly && <p className="err">Data hilang saat halaman ditutup</p>}
        <div className="row wrap"><button onClick={() => go('perangkat')}>Lihat semua perangkat</button><button onClick={() => unduhCadangan(actorOf(user))}>Unduh data untuk teknisi</button></div>
      </Fold>
      {APP_MODE === 'app' && <SyncPanel />}
      {APP_MODE === 'demo' && (!bersama || user.isOwner || user.isSuper) && <Fold title="Reset data">
        <div className="row"><button className="danger" onClick={() => setAsk(true)}>Reset data</button></div>
      </Fold>}
      {ask && <ResetData user={user} onBatal={() => setAsk(false)} />}
    </div>
  );
}
