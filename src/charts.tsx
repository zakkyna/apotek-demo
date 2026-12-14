/** Grafik ringan tanpa pustaka tambahan: SVG dan HTML biasa, ikut tema terang/gelap. */
import React, { useEffect, useRef, useState } from 'react';
import { rp, tgl } from './lib/fmt';
import type { Day } from './lib/report';

export function rpShort(n: number) {
  const a = Math.abs(n), s = n < 0 ? '−' : '';
  const f = (x: number) => x.toLocaleString('id-ID', { maximumFractionDigits: x < 10 ? 1 : 0 });
  if (a >= 1e9) return `${s}${f(a / 1e9)} M`;
  if (a >= 1e6) return `${s}${f(a / 1e6)} jt`;
  if (a >= 1e3) return `${s}${f(a / 1e3)} rb`;
  return `${s}${Math.round(a)}`;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const set = () => setW(Math.max(260, Math.round(el.clientWidth)));
    set();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(set) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** Penjualan per hari (area) dan laba per hari (garis). Ketuk atau arahkan kursor untuk melihat angka harinya. */
export function SalesChart({ data, height = 280 }: { data: Day[]; height?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hi, setHi] = useState<number | null>(null);
  const padL = 46, padR = 10, padT = 12, padB = 26;
  const W = w, H = height, iw = W - padL - padR, ih = H - padT - padB;
  const max = niceMax(Math.max(...data.map((d) => Math.max(d.omzet, d.laba)), 0));
  const min = Math.min(0, ...data.map((d) => d.laba));
  const span = max - min || 1;
  const x = (i: number) => padL + (data.length <= 1 ? iw / 2 : (i * iw) / (data.length - 1));
  const y = (v: number) => padT + ih - ((v - min) / span) * ih;
  const line = (k: 'omzet' | 'laba') => data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[k]).toFixed(1)}`).join('');
  const area = data.length ? `${line('omzet')}L${x(data.length - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z` : '';
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => min + f * span);
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(iw / 70))));
  const pick = (cx: number) => {
    if (!data.length) return;
    const i = Math.round(((cx - padL) / iw) * (data.length - 1));
    setHi(Math.max(0, Math.min(data.length - 1, i)));
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); pick(((e.clientX - r.left) / r.width) * W); };
  const d = hi != null ? data[hi] : null;
  const total = data.reduce((a, x) => a + x.omzet, 0);
  return (
    <div className="chart" ref={ref}>
      <div className="legend"><span className="k k-omzet">Penjualan</span><span className="k k-laba">Untung kotor</span></div>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Grafik penjualan per hari, total ${rp(total)}`} onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHi(null)}>
        {ticks.map((t, i) => <g key={i}><line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className="grid-l" /><text x={padL - 6} y={y(t) + 4} className="ax" textAnchor="end">{rpShort(t)}</text></g>)}
        {data.map((dd, i) => (i % every === 0 || i === data.length - 1) && <text key={dd.d} x={x(i)} y={H - 6} className="ax" textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'}>{dd.d.slice(8, 10)}/{dd.d.slice(5, 7)}</text>)}
        <path d={area} className="area" />
        <path d={line('omzet')} className="ln ln-omzet" />
        <path d={line('laba')} className="ln ln-laba" />
        {d && hi != null && <g><line x1={x(hi)} x2={x(hi)} y1={padT} y2={padT + ih} className="cursor" /><circle cx={x(hi)} cy={y(d.omzet)} r={4.5} className="dot-omzet" /><circle cx={x(hi)} cy={y(d.laba)} r={4} className="dot-laba" /></g>}
      </svg>
      {d && hi != null && <div className="tip" style={{ left: Math.min(Math.max(x(hi), 90), W - 90) }}><b>{tgl(d.d)}</b><span><i className="k-omzet" />Penjualan {rp(d.omzet)}</span><span><i className="k-laba" />Untung kotor {rp(d.laba)}</span><span className="muted">{d.n} transaksi</span></div>}
    </div>
  );
}

/** Penjualan beberapa hari sebagai batang. Angkanya tertulis di atas batang, jadi tidak perlu diketuk. Hari terakhir = hari ini. */
export function DayBars({ data }: { data: Day[] }) {
  const max = Math.max(1, ...data.map((d) => d.omzet));
  return <ol className="day-bars">{data.map((d, i) => { const ini = i === data.length - 1; return <li key={d.d} className={ini ? 'now' : ''}>
    <div><b>{rpShort(d.omzet)}</b><i style={{ height: `calc((100% - 24px) * ${Math.max(0.01, d.omzet / max)})` }} /></div>
    <span>{ini ? 'Hari ini' : new Date(d.d + 'T00:00:00').toLocaleDateString('id-ID', { weekday: 'short' })}</span></li>; })}</ol>;
}

/** Transaksi per jam, untuk melihat jam ramai (berguna saat mengatur jadwal kasir). */
export function HourChart({ hours, from = 7, to = 22 }: { hours: number[]; from?: number; to?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const hs = hours.slice(from, to + 1);
  const max = Math.max(1, ...hs);
  const H = 120, padB = 18, gap = 3, bw = (w - gap * (hs.length - 1)) / hs.length;
  const peak = hs.indexOf(Math.max(...hs));
  return (
    <div className="chart" ref={ref}>
      <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label={`Jam paling ramai pukul ${from + peak}.00`}>
        {hs.map((v, i) => { const h = Math.max(v ? 3 : 1, ((H - padB - 4) * v) / max); return <g key={i}><rect x={i * (bw + gap)} y={H - padB - h} width={bw} height={h} className={i === peak && v ? 'bar peak' : 'bar'}><title>{`${from + i}.00: ${v} transaksi`}</title></rect>{(i % 3 === 0 || i === hs.length - 1) && <text x={i * (bw + gap) + bw / 2} y={H - 4} className="ax" textAnchor="middle">{from + i}</text>}</g>; })}
      </svg>
    </div>
  );
}

/** Batang mendatar dengan label dan nilai, mudah dibaca di HP. */
export function HBars({ items, fmt = rp, tone = 'c1' }: { items: { label: string; value: number; sub?: string }[]; fmt?: (n: number) => string; tone?: 'c1' | 'c2' | 'c3' }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="muted small">Belum ada data di periode ini.</p>;
  return (
    <ul className="hbars">
      {items.map((it) => <li key={it.label}><div className="hb-t"><span>{it.label}</span><b>{fmt(it.value)}</b></div><div className="hb-track"><i className={tone} style={{ width: `${Math.max(2, (it.value / max) * 100)}%` }} /></div>{it.sub && <small className="muted">{it.sub}</small>}</li>)}
    </ul>
  );
}

/** Satu batang bertumpuk untuk komposisi (mis. cara bayar), dengan keterangan di bawahnya. */
export function StackBar({ items }: { items: { label: string; value: number; sub?: string }[] }) {
  const total = items.reduce((a, i) => a + i.value, 0);
  const tones = ['c1', 'c2', 'c3', 'c4', 'c5'];
  if (!total) return <p className="muted small">Belum ada data di periode ini.</p>;
  return (
    <div className="stack">
      <div className="stack-bar" role="img" aria-label={items.map((i) => `${i.label} ${Math.round((i.value / total) * 100)} persen`).join(', ')}>{items.map((it, k) => it.value > 0 && <i key={it.label} className={tones[k % 5]} style={{ width: `${(it.value / total) * 100}%` }} />)}</div>
      <ul className="stack-k">{items.map((it, k) => <li key={it.label}><i className={tones[k % 5]} /><span className="grow">{it.label}</span><b>{Math.round((it.value / total) * 100)}%</b><small className="muted">{it.sub}</small></li>)}</ul>
    </div>
  );
}

/** Tanda naik/turun dibanding periode sebelumnya. */
export function Delta({ v, invert }: { v: number | null; invert?: boolean }) {
  if (v == null || !isFinite(v)) return <span className="delta flat">belum ada pembanding</span>;
  const up = v >= 0, good = invert ? !up : up;
  return <span className={'delta ' + (Math.abs(v) < 0.5 ? 'flat' : good ? 'up' : 'down')}>{up ? '+' : '−'}{Math.abs(v).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%</span>;
}
