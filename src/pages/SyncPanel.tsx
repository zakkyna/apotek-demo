import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useApp, Confirm } from '../ui';
import { api } from '../platform/api';
import { desktop, serverUrl } from '../platform/host';
import { syncNow, syncState, onSync, type SyncState } from '../sync/engine';
import { pendingLogCount } from '../platform/clientLog';
import { resetLocal } from '../sync/bootstrap';
import { db, store } from '../db';

export function useSync(): SyncState {
  const [s, setS] = useState(syncState());
  useEffect(() => onSync(() => setS(syncState())), []);
  return s;
}

const ago = (t: number | null) => (t ? `${Math.max(0, Math.round((Date.now() - t) / 1000))} detik lalu` : 'belum pernah');

/** Penanda kecil di header: status sinkron perangkat ini. */
export function SyncChip() {
  const s = useSync();
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 10000); return () => clearInterval(t); }, []);
  if (s.errorCode && s.errorCode !== 'offline') return <span className="sync-chip bad" title={s.lastError || ''}>Sinkron gagal</span>;
  if (s.errorCode === 'offline' || (s.lastOk && Date.now() - s.lastOk > 60000)) return <span className="sync-chip wait" title="Data tersimpan di perangkat dan dikirim saat server terjangkau">{s.pending ? `${s.pending} menunggu kirim` : 'Server tidak terjangkau'}</span>;
  return <span className="sync-chip ok" title={`Sinkron terakhir ${ago(s.lastOk)}`}>{s.pending ? `Mengirim ${s.pending}…` : 'Tersinkron'}</span>;
}

/** Kartu di Pengaturan: status sinkron, kode sambung, perangkat, backup, pemeriksaan data, log. */
export function SyncPanel() {
  const { user, toast } = useApp();
  const s = useSync();
  const [info, setInfo] = useState<any>(null);
  const [integ, setInteg] = useState<any>(null);
  const [logs, setLogs] = useState<any[] | null>(null);
  const [allowLan, setAllowLan] = useState<boolean | null>(null);
  const [printers, setPrinters] = useState<{ name: string; isDefault: boolean }[]>([]);
  const [askReset, setAskReset] = useState(false);
  const owner = !!user?.isOwner;
  const nama = new Map((useLiveQuery(() => db.devices.toArray(), []) || []).map((d) => [d.id, d.nama]));

  const load = async () => {
    if (!owner) return;
    try { setInfo(await api('/api/admin/info')); } catch (e: any) { setInfo({ error: e.message }); }
    if (desktop) { setAllowLan(await desktop.getAllowLan()); setPrinters(await desktop.listPrinters()); }
  };
  useEffect(() => { load(); }, []);

  return (
    <>
      <section className="card stack-f">
        <h3>Sinkron dan server</h3>
        <dl className="kv">
          <dt>Server</dt><dd>{serverUrl()} {info?.mode && `(${({ desktop: 'desktop di PC ini', lan: 'mini server di apotek', cloud: 'cloud' } as any)[info.mode]})`}</dd>
          <dt>Sinkron terakhir</dt><dd>{ago(s.lastOk)}{s.running ? ' · sedang berjalan' : ''}</dd>
          <dt>Menunggu dikirim</dt><dd>{s.pending} baris data, {pendingLogCount()} catatan log</dd>
          {s.lastError && <><dt>Kesalahan</dt><dd className="err">{s.lastError}</dd></>}
        </dl>
        <div className="row wrap"><button onClick={() => syncNow().then(() => toast('Sinkron selesai'))}>Sinkron sekarang</button>
          <button className="ghost danger" onClick={() => setAskReset(true)}>Putuskan perangkat ini</button></div>
      </section>
      {owner && info && !info.error && (
        <>
          <section className="card stack-f">
            <h3>Sambungkan perangkat lain</h3>
            <p>Kode sambung: <b className="code-box">{info.pairKey}</b></p>
            {desktop && info.mode === 'desktop' && (
              <label className="check"><input type="checkbox" checked={!!allowLan} onChange={async (e) => {
                const r = await desktop.setAllowLan(e.target.checked);
                if (!r.ok) toast(r.error || 'Gagal mengubah', 'err'); else { setAllowLan(e.target.checked); setTimeout(load, 800); }
              }} /> Izinkan HP dan PDA di Wi-Fi apotek tersambung ke PC ini</label>
            )}
            {(info.mode !== 'desktop' || allowLan) && info.lanUrls?.length > 0 && <p className="small">Di HP/PDA, buka Chrome ke: {info.lanUrls.map((u: string) => <b key={u} style={{ marginRight: 8 }}>{u}</b>)}</p>}
            {info.mode !== 'cloud' && <p className="muted small">Alamat lokal tanpa HTTPS: kasir di HP tetap bisa jualan, tapi printer Bluetooth dan mode offline di browser HP butuh HTTPS. Lihat spec bagian sinkron.</p>}
            <div className="tbl-wrap"><table><thead><tr><th>Perangkat</th><th>Kode</th><th>Terakhir aktif</th><th></th></tr></thead>
              <tbody>{info.devices.map((d: any) => <tr key={d.code} className={d.revoked ? 'muted' : ''}><td>{nama.get(d.code) || d.name}</td><td>{d.code}</td><td>{new Date(d.lastSeen).toLocaleString('id-ID')}</td>
                <td>{d.code === store.get('deviceCode') ? <span className="muted small">perangkat ini</span> : !d.revoked && <button className="ghost" onClick={async () => { await api('/api/admin/devices/revoke', { body: { code: d.code } }); load(); }}>Cabut</button>}</td></tr>)}</tbody></table></div>
            {info.license?.license && <p className="small">Lisensi {info.license.license.id} · {info.license.license.customer}{info.license.license.maxDevices ? ` · maks ${info.license.license.maxDevices} perangkat` : ''}{info.license.license.expires ? ` · berlaku sampai ${info.license.license.expires}` : ''}</p>}
          </section>
          <section className="card stack-f">
            <h3>Backup data</h3>
            <p className="muted small">Server membuat backup otomatis tiap hari dan menyimpan 14 salinan terakhir{info.dataDir ? ` di ${info.dataDir}` : ''}. Simpan juga salinan di flashdisk atau Google Drive.</p>
            <p className="small">{info.backups.length ? `Backup terbaru: ${info.backups[0].file}` : 'Belum ada backup.'}</p>
            <div className="row wrap">
              <button onClick={async () => { await api('/api/admin/backup', { body: {} }); toast('Backup dibuat'); load(); }}>Buat backup sekarang</button>
              {desktop ? <button onClick={async () => { const r = await desktop.saveBackup(); r.ok ? toast('Backup disimpan: ' + r.file) : r.error && toast(r.error, 'err'); }}>Simpan backup ke…</button>
                : <button onClick={() => downloadBackup().catch((e) => toast(e.message, 'err'))}>Unduh backup</button>}
              {desktop && <button className="ghost" onClick={() => desktop.openDataFolder()}>Buka folder data</button>}
            </div>
          </section>
          <section className="card stack-f">
            <h3>Pemeriksaan data dan log</h3>
            <p className="muted small">Server memeriksa tiap hari: jurnal seimbang, sisa stok sama dengan mutasinya, setiap penjualan punya jurnal. Masalah yang ditemukan dicatat di log server.</p>
            <div className="row wrap">
              <button onClick={async () => setInteg(await api('/api/admin/integrity'))}>Periksa sekarang</button>
              <button onClick={async () => setLogs((await api('/api/admin/logs?n=50')).rows)}>Lihat log perangkat</button>
            </div>
            {integ && (integ.ok ? <p className="small"><b>Semua cocok.</b></p> : <ul className="small">{integ.problems.slice(0, 20).map((p: any, i: number) => <li key={i}>{p.kind}: {JSON.stringify(p)}</li>)}</ul>)}
            {info.flags?.length > 0 && <p className="small err">{info.flags.length} catatan perlu dicek (mis. stok minus karena dua kasir offline menjual barang terakhir).</p>}
            {logs && (logs.length ? <div className="tbl-wrap"><table className="small"><tbody>{logs.map((l) => <tr key={l.id}><td>{new Date(l.at).toLocaleString('id-ID')}</td><td>{l.device}</td><td>{l.level}</td><td>{l.msg}</td></tr>)}</tbody></table></div> : <p className="small">Belum ada log dari perangkat.</p>)}
          </section>
          {desktop && (
            <section className="card stack-f">
              <h3>Printer Windows / macOS (driver)</h3>
              <p className="muted small">Untuk printer thermal yang sudah terpasang dengan driver di PC ini. Struk dicetak tanpa dialog ke printer yang dipilih.</p>
              <label>Printer struk<select defaultValue={localStorage.getItem('apotek.desktopPrinter') || ''} onChange={(e) => localStorage.setItem('apotek.desktopPrinter', e.target.value)}>
                <option value="">(pakai Bluetooth/USB di atas)</option>{printers.map((p) => <option key={p.name} value={p.name}>{p.name}{p.isDefault ? ' (bawaan)' : ''}</option>)}</select></label>
            </section>
          )}
        </>
      )}
      {owner && info?.error && <section className="card"><p className="err">Info server tidak bisa dibuka: {info.error}</p></section>}
      {askReset && <Confirm danger title="Putuskan perangkat ini?" text="Data di perangkat ini dihapus dan perangkat harus disambungkan ulang. Data yang belum terkirim akan hilang. Data di server tidak terhapus." onNo={() => setAskReset(false)} onYes={async () => { await resetLocal(); location.reload(); }} />}
    </>
  );
}

async function downloadBackup() {
  const { session } = await import('../platform/host');
  const r = await fetch(serverUrl() + '/api/admin/backup/download', { headers: { authorization: 'Bearer ' + session.token } });
  if (!r.ok) throw new Error('Gagal mengunduh backup');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await r.blob());
  a.download = `apotek-backup-${new Date().toISOString().slice(0, 10)}.db`;
  a.click();
}
