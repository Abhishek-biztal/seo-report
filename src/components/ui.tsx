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
