import React, { useState } from 'react';
import { db, put, deviceCode, memoryOnly } from '../db';
import { useApp, actorOf, Confirm } from '../ui';
import { logActivity, diff } from '../lib/core';
import { connectBluetooth, connectUsb, disconnect, testPrint, support } from '../lib/printer';
import { resetDemo } from '../seed';
import { usePrinter, blockedMsg } from './Receipt';
import { APP_MODE } from '../platform/host';
import { SyncPanel } from './SyncPanel';
import { BUY_DEFAULT } from '../lib/buy';
import { DEFAULT_KALIMAT, paperUsed, resetPaper, paperLeft } from '../lib/fraud';

function NumField({ label, help, value, onChange }: { label: string; help?: string; value: any; onChange: (v: string) => void }) {
  return <label>{label}<input inputMode="numeric" placeholder="belum diatur" value={value ?? ''} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />{help && <small className="muted">{help}</small>}</label>;
}

export function Settings() {
  const { settings, user, toast } = useApp();
  const [s, setS] = useState({ ...settings });
  const [ask, setAsk] = useState(false);
  const printer = usePrinter();
  const [, bump] = useState(0);
  const f = s.fraud || {};
  const setF = (k: string, v: any) => setS({ ...s, fraud: { ...f, [k]: v } });
  const MAIN = { namaApotek: 'Nama apotek', alamat: 'Alamat', telepon: 'Telepon', footerStruk: 'Tulisan bawah struk', lebarKertas: 'Lebar kertas (mm)' };
  const FRAUD = { menitSusulan: 'Jarak transaksi susulan (menit)', voucherNilai: 'Nilai voucher', batasKlaimBulan: 'Batas klaim per WhatsApp per bulan', batasLaporWA: 'Batas sering melapor', strukPerGulungan: 'Struk per gulungan', peringatanSisaStruk: 'Peringatan sisa struk', linkLapor: 'Alamat halaman lapor', kalimatKompensasi: 'Kalimat kompensasi', bukaLaci: 'Laci terbuka otomatis' };
  const saveFraud = async () => { const ch = diff(settings.fraud, s.fraud, FRAUD); await put('settings', s); await logActivity(actorOf(user), 'Ubah pengaturan', 'pencegahan kecurangan', { perubahan: ch }); toast('Pengaturan tersimpan'); };
  const b = s.belanja || {};
  const setB = (k: string, v: any) => setS({ ...s, belanja: { ...b, [k]: v } });
  const BELANJA = { hariData: 'Hari data pemakaian', hariStok: 'Stok untuk berapa hari', edBulan: 'Pengingat kedaluwarsa (bulan)' };
  const saveBuy = async () => { const ch = diff(settings.belanja, s.belanja, BELANJA); await put('settings', s); await logActivity(actorOf(user), 'Ubah pengaturan', 'saran belanja & pengingat', { perubahan: ch }); toast('Pengaturan tersimpan'); };
  const save = async () => { const ch = diff(settings, s, MAIN); await put('settings', s); await logActivity(actorOf(user), 'Ubah pengaturan', 'data apotek / struk', { perubahan: ch }); toast('Pengaturan tersimpan'); };
  const conn = async (f: () => Promise<any>) => { try { await f(); toast('Printer terhubung'); } catch (e: any) { toast(blockedMsg(e), 'err'); } };
  return (
    <div className="page">
      <div className="page-h"><h1>Pengaturan</h1></div>
      <section className="card stack-f">
        <h3>Data apotek di struk</h3>
        <div className="form-grid">
          <label>Nama apotek<input value={s.namaApotek} onChange={(e) => setS({ ...s, namaApotek: e.target.value })} /></label>
          <label>Alamat<input value={s.alamat} onChange={(e) => setS({ ...s, alamat: e.target.value })} /></label>
          <label>Telepon<input value={s.telepon} onChange={(e) => setS({ ...s, telepon: e.target.value })} /></label>
          <label>Lebar kertas struk<select value={s.lebarKertas} onChange={(e) => setS({ ...s, lebarKertas: Number(e.target.value) })}><option value={58}>58 mm (32 karakter)</option><option value={80}>80 mm (48 karakter)</option></select></label>
        </div>
        <label>Tulisan di bawah struk<textarea rows={3} value={s.footerStruk} onChange={(e) => setS({ ...s, footerStruk: e.target.value })} /></label>
        <div className="row end"><button className="primary" onClick={save}>Simpan</button></div>
      </section>
      <section className="card stack-f">
        <h3>Printer thermal</h3>
        <p>Status: <b>{printer ? `terhubung (${printer.kind === 'bluetooth' ? 'Bluetooth' : 'USB'}: ${printer.name})` : 'belum terhubung'}</b></p>
        <p className="muted small">Nyalakan printer thermal, lalu tekan Hubungkan. Ini jalan di Chrome atau Edge (komputer dan Android), tidak di Safari iPhone. Di halaman pratinjau ini, akses printer diblokir. Untuk mencoba printer, buka aplikasi dari hosting sendiri.</p>
        <div className="row wrap">
          <button disabled={!support.bluetooth} onClick={() => conn(connectBluetooth)}>Hubungkan printer Bluetooth</button>
          <button disabled={!support.usb} onClick={() => conn(connectUsb)}>Hubungkan printer USB (kabel)</button>
          {printer && <><button onClick={() => testPrint(settings).catch((e) => toast(e.message, 'err'))}>Coba cetak</button><button className="ghost" onClick={disconnect}>Putuskan</button></>}
        </div>
      </section>
      <section className="card stack-f">
        <h3>Saran belanja dan pengingat</h3>
        <p className="muted small">Angka awal di data contoh hanya contoh. Sesuaikan dengan kebiasaan belanja apotek: berapa hari sekali barang dipesan dan berapa lama distributor mengirim.</p>
        <div className="form-grid">
          <NumField label="Lihat pemakaian berapa hari terakhir" help={`Kalau dikosongkan dipakai ${BUY_DEFAULT.hariData} hari`} value={b.hariData} onChange={(v) => setB('hariData', v)} />
          <NumField label="Stok harus cukup untuk berapa hari" help={`Termasuk lama pengiriman distributor. Kalau dikosongkan dipakai ${BUY_DEFAULT.hariStok} hari`} value={b.hariStok} onChange={(v) => setB('hariStok', v)} />
          <label>Ingatkan obat yang kedaluwarsa dalam<select value={b.edBulan ?? BUY_DEFAULT.edBulan} onChange={(e) => setB('edBulan', Number(e.target.value))}><option value={1}>1 bulan</option><option value={2}>2 bulan</option><option value={3}>3 bulan</option><option value={6}>6 bulan</option></select></label>
        </div>
        <div className="row end"><button className="primary" onClick={saveBuy}>Simpan</button></div>
      </section>
      <section className="card stack-f">
        <h3>Pencegahan kecurangan kasir</h3>
        <p className="muted small">Kotak yang dikosongkan berarti belum diatur, dan aturan yang memakainya tidak dijalankan. Angka awalnya sengaja kosong supaya Anda yang menentukan.</p>
        <div className="form-grid">
          <NumField label="Batas menit transaksi susulan" help="Dipakai untuk mencari transaksi susulan setelah struk" value={f.menitSusulan} onChange={(v) => setF('menitSusulan', v)} />
          <NumField label="Nilai voucher laporan barang lebih (Rp)" value={f.voucherNilai} onChange={(v) => setF('voucherNilai', v)} />
          <NumField label="Batas laporan per nomor WhatsApp per bulan" value={f.batasKlaimBulan} onChange={(v) => setF('batasKlaimBulan', v)} />
          <NumField label="Tandai nomor yang melapor sebanyak" help="Kali dalam sebulan, ditandai Sering melapor" value={f.batasLaporWA} onChange={(v) => setF('batasLaporWA', v)} />
          <NumField label="Jumlah struk per gulungan kertas" value={f.strukPerGulungan} onChange={(v) => setF('strukPerGulungan', v)} />
          <NumField label="Peringatan saat sisa struk tinggal" value={f.peringatanSisaStruk} onChange={(v) => setF('peringatanSisaStruk', v)} />
          <label>Alamat halaman lapor (server apotek)<input placeholder="belum diatur, demo memakai alamat aplikasi ini" value={f.linkLapor || ''} onChange={(e) => setF('linkLapor', e.target.value)} /></label>
          <label className="check"><input type="checkbox" checked={f.bukaLaci !== false} onChange={(e) => setF('bukaLaci', e.target.checked)} /> Buka laci kas lewat printer setelah transaksi tunai</label>
        </div>
        <label>Kalimat di struk (di atas QR)<textarea rows={2} value={f.kalimatKompensasi ?? DEFAULT_KALIMAT} onChange={(e) => setF('kalimatKompensasi', e.target.value)} /></label>
        <div className="row end"><button className="primary" onClick={saveFraud}>Simpan</button></div>
        <h4 style={{ margin: '8px 0 0' }}>Kertas struk di perangkat ini</h4>
        <p className="small">{paperUsed()} struk dicetak sejak gulungan terakhir diganti{paperLeft(settings) !== null ? `, perkiraan sisa ${paperLeft(settings)} struk` : ''}.</p>
        <div className="row"><button onClick={async () => { resetPaper(); bump((x) => x + 1); await logActivity(actorOf(user), 'Ganti gulungan struk', `perangkat ${deviceCode()}`); toast('Hitungan kertas diulang dari nol'); }}>Ganti gulungan</button></div>
      </section>
      <section className="card stack-f">
        <h3>Perangkat ini</h3>
        <p>Kode perangkat: <b>{deviceCode()}</b> (dipakai di nomor struk agar tidak bentrok antar kasir)</p>
        <p>Penyimpanan: {memoryOnly ? <b className="err">sementara, data hilang saat halaman ditutup</b> : <b>IndexedDB di perangkat, tetap ada saat offline</b>}{APP_MODE === 'app' && ', lalu dikirim ke server induk'}</p>
      </section>
      {APP_MODE === 'app' && <SyncPanel />}
      {APP_MODE === 'demo' && <section className="card stack-f">
        <h3>Data demo</h3>
        <p className="muted small">Kembalikan semua data ke contoh awal. Semua jualan dan perubahan selama mencoba akan hilang.</p>
        <div className="row"><button className="danger" onClick={() => setAsk(true)}>Kembalikan data contoh</button></div>
      </section>}
      {ask && <Confirm danger title="Kembalikan data contoh?" text="Semua data di perangkat ini diganti dengan data contoh awal." onNo={() => setAsk(false)} onYes={async () => { setAsk(false); await resetDemo(); location.hash = ''; location.reload(); }} />}
    </div>
  );
}
