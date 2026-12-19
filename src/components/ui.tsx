import type { ReactNode } from 'react';
import { fmtPct } from '@/lib/analytics';

export function Card({ title, sub, right, children, id }: { title?: string; sub?: string; right?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <div className="card" id={id}>
      {(title || right) && (
        <div className="card-head">
          <div>
            {title && <h3>{title}</h3>}
            {sub && <p>{sub}</p>}
          </div>
          {right}
        </div>
      )}
      {children}
    </div>
  );
}

export function ChangeChip({ pct, good, text }: { pct: number | null; good: boolean | null; text?: string }) {
  if (pct == null && !text) return null;
  const cls = good == null ? 'flat' : good ? 'good' : 'bad';
  const arrow = good == null ? '' : good ? '▲' : '▼';
  return <span className={`chip ${cls}`}>{arrow} {text ?? fmtPct(pct)}</span>;
}

export function Kpi({ label, value, pct, good, prev, note, chipText }: { label: string; value: string; pct?: number | null; good?: boolean | null; prev?: string | null; note?: string; chipText?: string }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      <div className="foot">
        {pct !== undefined && <ChangeChip pct={pct ?? null} good={good ?? null} text={chipText} />}
        {prev && <span>prev {prev}</span>}
        {note && <span>{note}</span>}
      </div>
    </div>
  );
}

export interface BarItem { label: string; value: number; text?: string; color?: string; title?: string }

export function Bars({ items, max }: { items: BarItem[]; max?: number }) {
  const m = max ?? Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="muted small">No data this month.</p>;
  return (
    <div className="bars">
      {items.map((it) => (
        <div className="bar-row" key={it.label} title={it.title ?? `${it.label}: ${it.text ?? it.value}`}>
          <div className="bar-label">{it.label}</div>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${Math.max(0.5, (it.value / m) * 82)}%`, background: it.color }} />
            <span className="bar-val">{it.text ?? it.value.toLocaleString('en-IN')}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export interface Segment { label: string; value: number; color: string; note?: string }

/**
 * One whole split into a few parts: a tall segmented bar plus a legend list with
 * the exact count and share of each part. Read at a glance; prints cleanly.
 */
export function SegmentBar({ segments, unit }: { segments: Segment[]; unit: string }) {
  const parts = segments.filter((s) => s.value > 0);
  const total = parts.reduce((a, s) => a + s.value, 0);
  if (!total) return <p className="muted small">No data this month.</p>;
  const pct = (v: number) => (v / total) * 100;
  const pctText = (v: number) => { const p = pct(v); return p >= 10 ? `${Math.round(p)}%` : `${p.toFixed(1).replace(/\.0$/, '')}%`; };
  return (
    <div className="segbar">
      <div className="segbar-track" role="img" aria-label={parts.map((s) => `${s.label}: ${s.value} ${unit} (${pctText(s.value)})`).join(', ')}>
        {parts.map((s) => (
          <div key={s.label} className="segbar-seg" style={{ flexGrow: s.value, background: s.color }} title={`${s.label}: ${s.value.toLocaleString('en-IN')} ${unit} (${pctText(s.value)})${s.note ? ` · ${s.note}` : ''}`}>
            {pct(s.value) >= 12 && <span>{pctText(s.value)}</span>}
          </div>
        ))}
      </div>
      <ul className="segbar-legend">
        {parts.map((s) => (
          <li key={s.label}>
            <i style={{ background: s.color }} />
            <span className="seg-l">{s.label}</span>
            <span className="seg-v">{s.value.toLocaleString('en-IN')}</span>
            <span className="seg-p">{pctText(s.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
