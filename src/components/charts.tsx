'use client';

import { useEffect, useRef, useState } from 'react';
import type { KeywordRow } from '@/lib/types';

/**
 * Small SVG charts in the style of the original Grafdoer dashboard: thin marks, a 2px gap
 * between bars, recessive axes, hover tooltips with exact values.
 */

const nf = new Intl.NumberFormat('en-IN');
const short = (v: number) => (Math.abs(v) >= 1e5 ? `${+(v / 1000).toFixed(0)}K` : Math.abs(v) >= 1e3 ? `${+(v / 1000).toFixed(1)}K` : nf.format(Math.round(v * 100) / 100));

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

type TipRow = [string, string?];
function useTip() {
  const [tip, setTip] = useState<{ x: number; y: number; rows: TipRow[] } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const show = (e: React.MouseEvent, rows: TipRow[]) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, rows });
  };
  const hide = () => setTip(null);
  const el = tip && (
    <div className="ctip" style={{ left: Math.min(tip.x + 12, (box.current?.clientWidth ?? 300) - 170), top: Math.max(0, tip.y - 10) }}>
      {tip.rows.map(([a, b], i) => (b === undefined ? <b key={i}>{a}</b> : <div key={i}><span>{a}</span> <b>{b}</b></div>))}
    </div>
  );
  return { box, show, hide, el };
}

// ---------------------------------------------------------------- diverging change bars
export interface ChangeItem { label: string; pct: number; good: boolean | null; detail?: string }

export function ChangeChart({ items }: { items: ChangeItem[] }) {
  const [ref, W0] = useWidth<HTMLDivElement>();
  const { box, show, hide, el } = useTip();
  const W = Math.max(300, W0 || 720);
  const rows = [...items].sort((a, b) => (b.good ? 1 : -1) * Math.abs(b.pct) - (a.good ? 1 : -1) * Math.abs(a.pct));
  const bh = 22, gap = 8, H = rows.length * (bh + gap);
  const lw = Math.min(190, W * 0.4);
  const ext = Math.max(1, ...rows.map((r) => Math.abs(r.pct)));
  const x0 = lw + (W - lw) / 2;
  const scale = ((W - lw) / 2 - 92) / ext;
  return (
    <div ref={(n) => { ref.current = n; box.current = n; }} className="cchart">
      {(
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMinYMin meet" role="img" aria-label="Change for each number versus the previous period">
          <line x1={x0} x2={x0} y1={0} y2={H} className="c-ref" />
          {rows.map((r, i) => {
            const y = i * (bh + gap);
            const signed = r.good === false ? -Math.abs(r.pct) : Math.abs(r.pct);
            const w = Math.max(2, Math.abs(signed) * scale);
            const xb = signed >= 0 ? x0 : x0 - w;
            return (
              <g key={r.label} onMouseMove={(e) => show(e, [[r.label], ['Change', `${r.pct > 0 ? '+' : ''}${r.pct.toFixed(1)}%`], ...(r.detail ? [['', r.detail] as TipRow] : []), ['Verdict', r.good ? 'better' : r.good === false ? 'worse' : 'same']])} onMouseLeave={hide}>
                <rect x={0} y={y - gap / 2} width={W} height={bh + gap} fill="transparent" />
                <text x={lw - 10} y={y + bh / 2} dy="0.35em" textAnchor="end" className="c-dark">{r.label}</text>
                <rect x={xb} y={y} width={w} height={bh} rx={4} className={r.good ? 'c-good' : r.good === false ? 'c-bad' : 'c-muted'} />
                <text x={signed >= 0 ? xb + w + 6 : xb - 6} y={y + bh / 2} dy="0.35em" textAnchor={signed >= 0 ? 'start' : 'end'} className="c-val">
                  {r.good ? '▲ ' : r.good === false ? '▼ ' : ''}{Math.abs(r.pct).toFixed(1)}%{r.good ? ' better' : r.good === false ? ' worse' : ''}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      {el}
    </div>
  );
}

// ---------------------------------------------------------------- previous vs now grouped bars
export interface PairItem { label: string; previous: number; current: number }

export function PrevNowChart({ items, prevLabel, curLabel }: { items: PairItem[]; prevLabel: string; curLabel: string }) {
  const [ref, W0] = useWidth<HTMLDivElement>();
  const { box, show, hide, el } = useTip();
  const W = Math.max(280, W0 || 720), H = 230, mt = 22, mb = 28;
  const max = Math.max(1, ...items.flatMap((r) => [r.previous, r.current]));
  const y = (v: number) => H - mb - Math.sqrt(v / max) * (H - mb - mt);
  const band = W / items.length;
  const bw = Math.min(56, band * 0.3);
  return (
    <div>
      <div className="c-legend">
        <span><i style={{ background: 'var(--series-prev)' }} />{prevLabel}</span>
        <span><i style={{ background: 'var(--series-1)' }} />{curLabel}</span>
      </div>
      <div ref={(n) => { ref.current = n; box.current = n; }} className="cchart">
        {(
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMinYMin meet" role="img" aria-label={`${prevLabel} and ${curLabel} side by side`}>
            <line x1={0} x2={W} y1={H - mb} y2={H - mb} className="c-axis" />
            {items.map((r, i) => {
              const cx = band * i + band / 2;
              const bars = [{ v: r.previous, x: cx - bw - 1, cls: 'c-prev' }, { v: r.current, x: cx + 1, cls: 'c-cur' }];
              return (
                <g key={r.label} onMouseMove={(e) => show(e, [[r.label], [prevLabel, nf.format(r.previous)], [curLabel, nf.format(r.current)]])} onMouseLeave={hide}>
                  <rect x={band * i} y={0} width={band} height={H} fill="transparent" />
                  {bars.map((b) => (
                    <g key={b.cls}>
                      <path className={b.cls} d={`M${b.x},${H - mb} V${y(b.v) + 4} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${H - mb} Z`} />
                      <text x={b.x + bw / 2} y={y(b.v) - 5} textAnchor="middle" className="c-val">{short(b.v)}</text>
                    </g>
                  ))}
                  <text x={cx} y={H - 8} textAnchor="middle" className="c-dark">{r.label}</text>
                </g>
              );
            })}
          </svg>
        )}
        {el}
      </div>
      <div className="c-note">Bar heights use a square-root scale so smaller numbers stay visible next to big ones.</div>
    </div>
  );
}

// ---------------------------------------------------------------- impressions vs position scatter
export function ScatterChart({ rows }: { rows: KeywordRow[] }) {
  const [ref, W0] = useWidth<HTMLDivElement>();
  const { box, show, hide, el } = useTip();
  const W = Math.max(300, W0 || 720), H = 330, m = { t: 26, r: 14, b: 38, l: 48 };
  const data = rows.filter((r): r is KeywordRow & { position: number } => r.impressions > 0 && r.position != null && r.position > 0);
  const xMax = Math.min(60, Math.max(20, ...data.map((r) => r.position)));
  const yMinRaw = Math.max(1, Math.min(...data.map((r) => r.impressions)));
  const yMaxRaw = Math.max(10, ...data.map((r) => r.impressions));
  const lo = Math.floor(Math.log10(yMinRaw)), hi = Math.ceil(Math.log10(yMaxRaw));
  const x = (p: number) => m.l + ((Math.min(p, xMax) - 1) / (xMax - 1)) * (W - m.l - m.r);
  const y = (v: number) => H - m.b - ((Math.log10(v) - lo) / Math.max(1, hi - lo)) * (H - m.t - m.b);
  const maxClicks = Math.max(1, ...data.map((r) => r.clicks));
  const rad = (c: number) => 2.5 + Math.sqrt(c / maxClicks) * 9;
  const xticks = Array.from({ length: Math.floor(xMax / 5) + 1 }, (_, i) => (i === 0 ? 1 : i * 5)).filter((t) => t <= xMax);
  const yticks = Array.from({ length: hi - lo + 1 }, (_, i) => 10 ** (lo + i));
  const sorted = [...data].sort((a, b) => a.clicks - b.clicks);
  return (
    <div>
      <div className="c-legend">
        <span><i className="dot" style={{ background: 'var(--series-1)' }} />Got clicks (bigger = more)</span>
        <span><i className="dot" style={{ background: 'var(--chart-muted)' }} />No clicks yet</span>
        <span><i style={{ background: 'var(--band)' }} />Positions 8–20: almost on page 1</span>
      </div>
      <div ref={(n) => { ref.current = n; box.current = n; }} className="cchart">
        {(
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMinYMin meet" role="img" aria-label="Each search term by Google position and times seen">
            <rect x={x(8)} y={m.t} width={x(20) - x(8)} height={H - m.t - m.b} className="c-band" />
            <text x={(x(8) + x(20)) / 2} y={m.t + 14} textAnchor="middle" className="c-tick">8–20</text>
            {yticks.map((t) => (
              <g key={t}>
                <line x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} className="c-grid" />
                <text x={m.l - 8} y={y(t)} dy="0.35em" textAnchor="end" className="c-tick">{t >= 1000 ? `${t / 1000}k` : t}</text>
              </g>
            ))}
            <line x1={m.l} x2={W - m.r} y1={H - m.b} y2={H - m.b} className="c-axis" />
            {xticks.map((t) => <text key={t} x={x(t)} y={H - m.b + 16} textAnchor="middle" className="c-tick">{t}</text>)}
            <text x={W - m.r} y={H - 4} textAnchor="end" className="c-tick">Google position → (left is better)</text>
            <text x={m.l} y={10} className="c-tick">↑ Times seen</text>
            {sorted.map((r) => (
              <circle key={r.query} cx={x(r.position)} cy={y(r.impressions)} r={r.clicks > 0 ? rad(r.clicks) : 2.5}
                className={r.clicks > 0 ? 'c-dot' : 'c-dot-muted'}
                onMouseMove={(e) => show(e, [[r.query], ['Seen', nf.format(r.impressions)], ['Visits', nf.format(r.clicks)], ['Click rate', `${r.ctr.toFixed(2)}%`], ['Position', r.position.toFixed(1)]])}
                onMouseLeave={hide} />
            ))}
          </svg>
        )}
        {el}
      </div>
    </div>
  );
}
