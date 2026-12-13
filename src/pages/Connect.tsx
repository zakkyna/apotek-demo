import React, { useEffect, useState } from 'react';
import { Cross } from '../ui';
import { store } from '../db';
import { api, type LicenseStatus } from '../platform/api';
import { serverUrl } from '../platform/host';
import { evaluate, pair, resetLocal, type Gate } from '../sync/bootstrap';
import { startSync } from '../sync/engine';
import { clientLog } from '../platform/clientLog';

/** Layar sebelum aplikasi: cek server, aktivasi lisensi, sambung perangkat. Lalu tampilkan children. */
export function Boot({ children }: { children: React.ReactNode }) {
  const [gate, setGate] = useState<Gate | null>(null);
  const run = async () => {
    setGate(null);
    try { const g = await evaluate(); setGate(g); if (g.kind === 'ready') startSync(); }
    catch (e: any) { clientLog('error', 'gagal memulai', e); setGate({ kind: 'unreachable', message: e.message }); }
  };
  useEffect(() => { run(); }, []);

  if (!gate) return <Shell><p>Menghubungi server apotek…</p></Shell>;
  if (gate.kind === 'ready') return <>{children}</>;
  if (gate.kind === 'unreachable') return (
    <Shell>
      <h2>Server apotek tidak terjangkau</h2>
      <p>Alamat: <b>{serverUrl() || '(belum diatur)'}</b></p>
      <p className="muted small">{gate.message} Pastikan komputer server menyala dan perangkat ini satu Wi-Fi dengannya, atau internet tersambung untuk versi cloud.</p>
      <ServerUrlField />
      <div className="row"><button className="primary" onClick={run}>Coba lagi</button></div>
    </Shell>
  );
  if (gate.kind === 'license') return <Activate status={gate.status} onDone={run} />;
  if (gate.kind === 'pair') return <Pair error={gate.error} onDone={run} />;
  return (
    <Shell>
      <h2>Perangkat ini tercatat di toko lain</h2>
      <p className="muted small">Data di perangkat ini berasal dari server lain. Hapus data perangkat ini lalu sambungkan ulang. Data di server tidak ikut terhapus.</p>
      <div className="row"><button className="danger" onClick={async () => { await resetLocal(); run(); }}>Hapus data perangkat ini</button></div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="login"><div className="login-card stack-f"><div className="brand big"><span className="logo"><Cross /></span><div><b>Apotek</b><small>Kasir dan catatan apotek</small></div></div>{children}</div></div>;
}

function Activate({ status, onDone }: { status: LicenseStatus; onDone: () => void }) {
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr('');
    try { await api('/api/license/activate', { body: { key }, auth: false }); onDone(); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };
  return (
    <Shell>
      <h2>Aktifkan aplikasi</h2>
      <p>{status.message}</p>
      <p>Kode perangkat ini:</p>
      <p className="code-box"><b>{status.device}</b> <button className="ghost" onClick={() => navigator.clipboard?.writeText(status.device || '')}>Salin</button></p>
      <p className="muted small">Kirim kode di atas ke penyedia aplikasi. Anda akan menerima kunci lisensi untuk perangkat ini saja. Tempel kuncinya di bawah.</p>
      <label>Kunci lisensi<textarea rows={4} value={key} onChange={(e) => setKey(e.target.value)} placeholder="Tempel kunci lisensi di sini" /></label>
      {err && <p className="err">{err}</p>}
      <div className="row"><button className="primary" disabled={!key.trim() || busy} onClick={go}>{busy ? 'Memeriksa…' : 'Aktifkan'}</button></div>
    </Shell>
  );
}

function Pair({ error, onDone }: { error?: string; onDone: () => void }) {
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState(error || '');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr('');
    const e = await pair(key, name || 'Perangkat kasir');
    setBusy(false);
    if (e) setErr(e); else onDone();
  };
  return (
    <Shell>
      <h2>Sambungkan perangkat ini</h2>
      <p className="muted small">Minta pemilik apotek membuka Pengaturan → Sinkron dan server di perangkat utama, lalu ketik kode sambung yang tertera di sana.</p>
      <label>Kode sambung<input autoFocus value={key} maxLength={9} placeholder="XXXX-XXXX" onChange={(e) => setKey(e.target.value.toUpperCase())} /></label>
      <label>Nama perangkat<input value={name} placeholder="mis. HP kasir 2" onChange={(e) => setName(e.target.value)} /></label>
      {err && <p className="err">{err}</p>}
      <div className="row"><button className="primary" disabled={key.replace(/[^A-Z0-9]/g, '').length < 8 || busy} onClick={go}>{busy ? 'Menyambungkan…' : 'Sambungkan'}</button></div>
    </Shell>
  );
}

function ServerUrlField() {
  const [v, setV] = useState(serverUrl());
  return (
    <label>Alamat server (bila berbeda)
      <div className="row"><input value={v} onChange={(e) => setV(e.target.value)} placeholder="http://192.168.1.10:5180" />
        <button onClick={() => { v.trim() ? store.set('apotek.server', v.trim()) : store.del('apotek.server'); location.reload(); }}>Simpan</button></div>
    </label>
  );
}
