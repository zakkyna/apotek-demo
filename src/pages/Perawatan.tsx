import React, { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { version } from '../../package.json';
import { db, store, deviceCode, memoryOnly, TABLE_NAMES } from '../db';
import { useApp, actorOf, useAsync, Badge, Confirm, Empty, Icon } from '../ui';
import { jam, num, ymd } from '../lib/fmt';
import { download } from '../lib/report';
import { logActivity } from '../lib/core';
import { bacaCadangan, buatCadangan, periksaData, pulihkanCadangan } from '../lib/superadmin';
import { clearLogs, takeLogs } from '../platform/clientLog';
import { APP_MODE } from '../platform/host';
import { ResetData } from './Setup';
import { bersama } from '../sync/bersama';

const waktu = jam;
export const unduhCadangan = async (a: { id: string; nama: string }) => download(`apotek-${deviceCode()}-${ymd(Date.now())}.json`, await buatCadangan(a), 'application/json');

/** Perawatan: dibuka superadmin saat ada laporan error dari apotek. */
export function Perawatan() {
  const { user, toast, go } = useApp();
  const [v, setV] = useState(0);
  const [pulih, setPulih] = useState<ReturnType<typeof bacaCadangan> | null>(null);
  const [reset, setReset] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const ini = useLiveQuery(() => db.devices.get(deviceCode()), []);
  const cek = useAsync(periksaData, [v]);
  const isi = useAsync(async () => Promise.all(TABLE_NAMES.map(async (n: string) => [n, await (db as any)[n].count()] as [string, number])), [v]);
  const log = takeLogs(200).reverse();
  const galat = log.filter((l) => l.level === 'error').length;
  const pilih = async (f?: File) => { if (!f) return; try { setPulih(bacaCadangan(await f.text())); } catch (e: any) { toast(e.message, 'err'); } finally { if (file.current) file.current.value = ''; } };
  return (
    <div className="page">
      <div className="page-h"><h1>Perawatan</h1><div className="row"><button onClick={() => setV(v + 1)}>Periksa ulang</button></div></div>

      <section className="card"><div className="row"><h3 className="grow">Pemeriksaan data</h3>{cek && <Badge tone={cek.count ? 'red' : 'green'}>{cek.count ? `${cek.count} masalah` : 'Cocok semua'}</Badge>}</div>
        {!!cek?.count && <ul className="rw-l">{cek.problems.map((p, i) => { const { kind, ...d } = p; return <li key={i}><b>{kind.replace(/-/g, ' ')}</b><code>{JSON.stringify(d)}</code></li>; })}</ul>}
      </section>

      <section className="card"><div className="row wrap rw-h"><h3>Catatan error{galat > 0 && ` (${galat})`}</h3>
        {log.length > 0 && <><button onClick={() => navigator.clipboard.writeText(JSON.stringify(log, null, 1)).then(() => toast('Tersalin'), () => toast('Tidak bisa menyalin', 'err'))}>Salin semua</button>
          <button className="ghost" onClick={async () => { clearLogs(); setV(v + 1); await logActivity(actorOf(user), 'Kosongkan catatan error', `${log.length} catatan`); }}>Kosongkan</button></>}</div>
        {!log.length ? <Empty title="Tidak ada error" /> : <ul className="rw-l">{log.map((l, i) => <li key={i}><details><summary><Badge tone={l.level === 'error' ? 'red' : 'amber'}>{l.level}</Badge><span><b>{l.msg}</b><small className="muted">{waktu(l.at)}{l.detail?.page ? `, ${l.detail.page}` : ''}</small></span><Icon name="bawah" size={18} /></summary><pre>{JSON.stringify(l.detail ?? null, null, 1).replace(/\\n/g, '\n')}</pre></details></li>)}</ul>}
      </section>

      <section className="card"><h3>Cadangan data</h3>
        <div className="row wrap"><button className="primary" onClick={() => unduhCadangan(actorOf(user))}>Unduh cadangan</button>
          {APP_MODE === 'demo' && <button onClick={() => file.current?.click()}>Pulihkan dari file</button>}</div>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => pilih(e.target.files?.[0])} />
      </section>

      <section className="card"><h3>Akun</h3><div className="row"><button onClick={() => go('akun')}>Reset PIN pemilik atau karyawan</button></div></section>

      {APP_MODE === 'demo' && user.isSuper && <section className="card"><h3>Reset data</h3>
        <p className="muted small">{bersama ? 'Mengosongkan data untuk semua orang yang membuka link demo ini, lalu mulai lagi dari persiapan.' : 'Mengosongkan data di perangkat ini, lalu mulai lagi dari persiapan.'}</p>
        <div className="row"><button className="danger" onClick={() => setReset(true)}>Reset data</button></div></section>}

      <section className="card"><h3>Perangkat ini</h3>
        <dl className="rw-d"><dt>Versi</dt><dd>{version}</dd><dt>Nama</dt><dd>{ini?.nama}</dd><dt>Kode</dt><dd>{deviceCode()}</dd><dt>Penyimpanan</dt><dd>{memoryOnly ? 'sementara, hilang saat ditutup' : 'tetap'}</dd><dt>Browser</dt><dd>{navigator.userAgent}</dd>
          <dt>Isi data</dt><dd>{isi?.filter(([, n]) => n).map(([t, n]) => `${t} ${num(n)}`).join(', ') || 'kosong'}</dd></dl>
      </section>
      {reset && <ResetData user={user} onBatal={() => setReset(false)} />}
      {pulih && <Confirm danger title="Ganti semua data di perangkat ini?" text={`Data sekarang diganti cadangan dari perangkat ${pulih.perangkat}, ${waktu(pulih.dibuatAt)}: ${num(pulih.tabel.products?.length || 0)} barang, ${num(pulih.tabel.sales?.length || 0)} jualan. Tidak bisa dibatalkan.`} yesLabel="Ganti semua"
        onNo={() => setPulih(null)} onYes={async () => { const d = pulih; setPulih(null); try { await pulihkanCadangan(d, actorOf(user)); store.del('strukTerpakai'); setV(v + 1); toast('Data sudah dipulihkan'); } catch (e: any) { toast(e.message, 'err'); } }} />}
    </div>
  );
}
