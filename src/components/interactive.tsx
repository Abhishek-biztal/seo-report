'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { BacklinkRow, KeywordRow } from '@/lib/types';
import type { TrackedWithChange } from '@/lib/analytics';

const nf = new Intl.NumberFormat('en-IN');
const n0 = (v: number | null | undefined) => (v == null ? '—' : nf.format(Math.round(v)));

// ---------------- month picker / print ----------------
export function MonthPicker({ months, current, onChange }: { months: { value: string; label: string }[]; current: string; onChange?: (month: string) => void }) {
  const router = useRouter();
  const sp = useSearchParams();
  return (
    <select
      className="month-select"
      aria-label="Report month"
      value={current}
      onChange={(e) => {
        if (onChange) { onChange(e.target.value); return; }
        const q = new URLSearchParams(sp.toString());
        q.set('m', e.target.value);
        router.push(`?${q.toString()}`, { scroll: false });
      }}
    >
      {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
    </select>
  );
}


const ICON_PATHS: Record<string, string> = {
  overview: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
  google: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM16 16l4.5 4.5',
  searches: 'M4 6h16M4 12h10M4 18h7M17 15l2 2 3-4',
  rankings: 'M5 20V12M12 20V5M19 20v-8M3 20h18',
  enquiries: 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5',
  links: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  screens: 'M3 5h18v14H3zM3 15l5-5 4 4 3-3 6 6M15.5 9.5v.1',
  pdf: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h4',
  help: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.2v.1',
};
function TabIcon({ id, fallback }: { id: string; fallback: string }) {
  const d = ICON_PATHS[id];
  if (!d) return <i aria-hidden>{fallback}</i>;
  return (
    <i aria-hidden>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
    </i>
  );
}

export interface TabDef { id: string; label: string; short?: string; icon: string; content: React.ReactNode }

/**
 * The dashboard frame: a sidebar (desktop) or bottom tab bar (mobile), a top bar with
 * the month picker, Present and PDF, and one panel per tab. Present mode walks the tabs
 * like slides. Printing shows every tab, one after another.
 */
export function DashboardShell({ brand, sub, logoUrl, agency, period, months, current, onMonthChange, tabs, banner }: {
  brand: string; sub?: string; logoUrl?: string | null; agency: string; period: string;
  months: { value: string; label: string }[]; current: string; onMonthChange?: (m: string) => void;
  tabs: TabDef[]; banner?: React.ReactNode;
}) {
  const [picked, setActive] = useState(tabs[0]?.id ?? '');
  // a month without the chosen tab (e.g. a PDF-only month) falls back to its first tab
  const active = tabs.some((t) => t.id === picked) ? picked : (tabs[0]?.id ?? '');
  const [presenting, setPresenting] = useState(false);
  const idx = Math.max(0, tabs.findIndex((t) => t.id === active));

  // open the tab named in the address (#searches), and follow back/forward
  useEffect(() => {
    const fromHash = () => { const h = location.hash.slice(1); if (tabs.some((t) => t.id === h)) setActive(h); };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, [tabs]);

  const open = useCallback((id: string) => {
    setActive(id);
    history.replaceState(null, '', `${location.pathname}${location.search}#${id}`);
    window.scrollTo({ top: 0 });
  }, []);

  const stop = useCallback(() => {
    setPresenting(false);
    document.documentElement.classList.remove('presenting');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }, []);
  const start = () => {
    setPresenting(true);
    document.documentElement.classList.add('presenting');
    document.documentElement.requestFullscreen?.().catch(() => {});
    open(tabs[0].id);
  };

  useEffect(() => {
    if (!presenting) return;
    const key = (e: KeyboardEvent) => {
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 8;
      const atTop = window.scrollY <= 8;
      if (['ArrowRight', 'PageDown', ' ', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        // a long tab scrolls a screen at a time before the next tab
        if (!atBottom && e.key !== 'ArrowRight') window.scrollBy({ top: window.innerHeight * 0.85, behavior: 'smooth' });
        else if (idx < tabs.length - 1) open(tabs[idx + 1].id);
      } else if (['ArrowLeft', 'PageUp', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        if (!atTop && e.key !== 'ArrowLeft') window.scrollBy({ top: -window.innerHeight * 0.85, behavior: 'smooth' });
        else if (idx > 0) open(tabs[idx - 1].id);
      } else if (e.key === 'Escape') stop();
    };
    const fs = () => { if (!document.fullscreenElement) stop(); };
    window.addEventListener('keydown', key);
    document.addEventListener('fullscreenchange', fs);
    return () => { window.removeEventListener('keydown', key); document.removeEventListener('fullscreenchange', fs); };
  }, [presenting, idx, tabs, open, stop]);

  const cur = tabs[idx];
  return (
    <div className="dash">
      <aside className="dash-side">
        <div className="dash-brand">
          {logoUrl && /^https:\/\//.test(logoUrl)
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={logoUrl} alt="" className="dash-logo img" />
            : <span className="dash-logo">{brand.slice(0, 1).toUpperCase()}</span>}
          <div><b>{brand}</b>{sub && <span>{sub}</span>}</div>
        </div>
        <nav className="dash-nav" aria-label="Report sections">
          {tabs.map((t) => (
            <a key={t.id} href={`#${t.id}`} className={t.id === active ? 'on' : undefined} aria-current={t.id === active ? 'page' : undefined}
              onClick={(e) => { e.preventDefault(); open(t.id); }}>
              <TabIcon id={t.id} fallback={t.icon} /><span>{t.label}</span>
            </a>
          ))}
        </nav>
        <a className="dash-foot" href="https://biztalbox.com/" target="_blank" rel="noopener noreferrer" title="Visit biztalbox.com">
          <span className="dash-agency">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/biztal-logo.png" alt="biztal" width={58} height={26} />
          </span>
          <span className="dash-agency-t"><small>Prepared by</small><b>{agency}</b></span>
          <span className="dash-agency-go" aria-hidden>↗</span>
        </a>
      </aside>

      <div className="dash-main">
        {banner}
        <header className="dash-top">
          <div className="dash-title">
            <span className="dash-client">{brand}</span>
            <h1>{cur?.label}</h1>
            <p>{period}</p>
          </div>
          <div className="dash-acts">
            <MonthPicker months={months} current={current} onChange={onMonthChange} />
            <button className="btn btn-dark" onClick={start}>▶ Present</button>
            <button className="btn btn-ghost hide-sm" onClick={() => window.print()}>⬇ PDF</button>
          </div>
        </header>

        {tabs.map((t) => (
          <section key={t.id} id={`panel-${t.id}`} className={`dash-panel${t.id === active ? ' on' : ''}`} aria-label={t.label}>
            <h2 className="print-title">{t.label}</h2>
            {t.content}
          </section>
        ))}

        <footer className="dash-footer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/biztal-logo.png" alt="" width={54} height={24} />
          <span>Prepared by <a href="https://biztalbox.com/" target="_blank" rel="noopener noreferrer"><b>{agency}</b></a> for {brand} · {period}</span>
        </footer>
      </div>

      <nav className="dash-tabbar" aria-label="Report sections">
        {tabs.map((t) => (
          <a key={t.id} href={`#${t.id}`} className={t.id === active ? 'on' : undefined} onClick={(e) => { e.preventDefault(); open(t.id); }}>
            <TabIcon id={t.id} fallback={t.icon} /><span>{t.short ?? t.label}</span>
          </a>
        ))}
      </nav>

      {presenting && (
        <div className="present-bar" role="toolbar" aria-label="Presentation controls">
          <button onClick={() => idx > 0 && open(tabs[idx - 1].id)} disabled={idx === 0} aria-label="Previous">‹</button>
          <span>{cur?.label} · {idx + 1}/{tabs.length}</span>
          <button onClick={() => idx < tabs.length - 1 && open(tabs[idx + 1].id)} disabled={idx >= tabs.length - 1} aria-label="Next">›</button>
          <button className="present-exit" onClick={stop}>Exit</button>
        </div>
      )}
    </div>
  );
}

export function PrintButton() {
  return <button className="btn btn-ghost" onClick={() => window.print()}>Download PDF</button>;
}

// ---------------- trend chart ----------------
type Point = Record<string, number | string | null>;
const SERIES: { key: string; label: string; lowerIsBetter?: boolean }[] = [
  { key: 'clicks', label: 'Visits from Google' },
  { key: 'impressions', label: 'Seen on Google' },
  { key: 'ai_impressions', label: 'Seen in AI answers' },
  { key: 'active_users', label: 'Visitors' },
  { key: 'enquiries', label: 'Enquiries' },
  { key: 'page1', label: 'Keywords on page 1' },
  { key: 'avg_position', label: 'Average position', lowerIsBetter: true },
  { key: 'backlinks', label: 'Links built' },
];

export function TrendChart({ data }: { data: Point[] }) {
  const [key, setKey] = useState('clicks');
  const s = SERIES.find((x) => x.key === key)!;
  return (
    <div>
      <div className="seg" role="tablist" aria-label="Metric">
        {SERIES.map((x) => (
          <button key={x.key} className={x.key === key ? 'on' : ''} onClick={() => setKey(x.key)} role="tab" aria-selected={x.key === key}>{x.label}</button>
        ))}
      </div>
      <div className="chart-box" style={{ marginTop: 14 }}>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 720, height: 280 }}>
          <LineChart data={data} margin={{ top: 16, right: 24, bottom: 4, left: 4 }}>
            <CartesianGrid stroke="#eceef1" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#6b7079' }} tickLine={false} axisLine={{ stroke: '#e1e4e8' }} padding={{ left: 30, right: 30 }} />
            <YAxis tick={{ fontSize: 12, fill: '#6b7079' }} tickLine={false} axisLine={false} width={56} reversed={!!s.lowerIsBetter}
              tickFormatter={(v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(1)}K` : String(v))} domain={s.lowerIsBetter ? ['dataMin - 1', 'dataMax + 1'] : [0, 'auto']} />
            <Tooltip content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as Point;
              return (
                <div className="tip">
                  <b>{String(p.label)}</b>
                  <div>{s.label}: {s.key === 'avg_position' ? Number(p[s.key]).toFixed(1) : n0(p[s.key] as number)}</div>
                  {p.days ? <div className="muted">Period: {String(p.days)} days</div> : null}
                </div>
              );
            }} />
            <Line type="linear" isAnimationActive={false} dataKey={key} stroke="#257de0" strokeWidth={2.5} dot={{ r: 5, fill: '#257de0' }} activeDot={{ r: 7 }} connectNulls
              label={{ position: 'top', fontSize: 12, fill: '#14161a', formatter: (v: unknown) => (v == null ? '' : s.key === 'avg_position' ? Number(v).toFixed(1) : n0(Number(v))) }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ---------------- tables ----------------
function useSort<T>(rows: T[], initial: { key: keyof T; dir: 1 | -1 }) {
  const [sort, setSort] = useState(initial);
  const sorted = useMemo(() => {
    const k = sort.key;
    return [...rows].sort((a, b) => {
      const x = a[k] as unknown, y = b[k] as unknown;
      if (x == null) return 1;
      if (y == null) return -1;
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * sort.dir;
      return String(x).localeCompare(String(y)) * sort.dir;
    });
  }, [rows, sort]);
  const th = (key: keyof T, label: string, right = false, firstDir: 1 | -1 = -1) => (
    <th className={`sortable ${right ? 'r' : ''}`} onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : firstDir }))}>
      {label}{sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
    </th>
  );
  return { sorted, th };
}

const PAGE = 50;

export function KeywordTable({ rows }: { rows: KeywordRow[] }) {
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const filtered = useMemo(() => rows.filter((r) => !q || r.query.toLowerCase().includes(q.toLowerCase())), [rows, q]);
  const { sorted, th } = useSort(filtered, { key: 'clicks', dir: -1 });
  return (
    <div>
      <div className="tools">
        <input className="input" type="search" placeholder="Search a search term…" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
        <span className="muted small">{nf.format(filtered.length)} keywords</span>
      </div>
      <div className="twrap">
        <table className="t">
          <thead><tr>{th('query', 'Search term', false, 1)}{th('clicks', 'Visits', true)}{th('impressions', 'Seen', true)}{th('ctr', 'Click rate %', true)}{th('position', 'Position', true, 1)}</tr></thead>
          <tbody>
            {sorted.slice(0, limit).map((r) => (
              <tr key={r.query}><td>{r.query}</td><td className="r">{n0(r.clicks)}</td><td className="r">{n0(r.impressions)}</td><td className="r">{r.ctr.toFixed(2)}</td><td className="r">{r.position.toFixed(1)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {sorted.length > limit && <button className="btn more" onClick={() => setLimit((l) => l + PAGE * 4)}>Show more ({nf.format(sorted.length - limit)} left)</button>}
    </div>
  );
}

export function TrackedTable({ rows, hasHistory }: { rows: TrackedWithChange[]; hasHistory: boolean }) {
  const [q, setQ] = useState('');
  const [band, setBand] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const filtered = useMemo(() => rows.filter((r) => {
    const p = r.position;
    const okBand = !band || (band === 'top3' && p != null && p <= 3) || (band === 'p1' && p != null && p <= 10) || (band === 'p2' && p != null && p > 10 && p <= 20)
      || (band === 'p3' && p != null && p > 20) || (band === 'up' && (r.change ?? 0) > 0) || (band === 'down' && (r.change ?? 0) < 0);
    const t = q.toLowerCase();
    return okBand && (!t || r.keyword.toLowerCase().includes(t) || r.targetUrl.toLowerCase().includes(t));
  }), [rows, q, band]);
  const { sorted, th } = useSort(filtered, { key: 'position', dir: 1 });
  return (
    <div>
      <div className="tools">
        <input className="input" type="search" placeholder="Search a keyword or page…" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
        <select className="select" value={band} onChange={(e) => { setBand(e.target.value); setLimit(PAGE); }} aria-label="Filter">
          <option value="">All positions</option>
          <option value="top3">Top 3</option>
          <option value="p1">Page 1</option>
          <option value="p2">Page 2</option>
          <option value="p3">Page 3 and beyond</option>
          {hasHistory && <option value="up">Moved up</option>}
          {hasHistory && <option value="down">Moved down</option>}
        </select>
        <span className="muted small">{nf.format(filtered.length)} keywords</span>
      </div>
      <div className="twrap">
        <table className="t">
          <thead><tr>{th('keyword', 'Keyword', false, 1)}{th('position', 'Position', true, 1)}{hasHistory && th('change', 'Change', true)}{th('page', 'Google page', true, 1)}<th>Your page</th></tr></thead>
          <tbody>
            {sorted.slice(0, limit).map((r, i) => (
              <tr key={r.keyword + r.targetUrl + i}>
                <td>{r.keyword}</td>
                <td className={`r ${r.position != null && r.position <= 3 ? 'pos-good' : r.position != null && r.position > 10 ? 'pos-bad' : ''}`}>{r.position ?? '—'}</td>
                {hasHistory && <td className={`r ${(r.change ?? 0) > 0 ? 'good-text' : (r.change ?? 0) < 0 ? 'bad-text' : 'muted'}`}>{r.change == null ? 'new' : r.change === 0 ? '–' : (r.change > 0 ? '▲ ' : '▼ ') + Math.abs(r.change)}</td>}
                <td className="r">{r.page ?? '—'}</td>
                <td className="url">{/^https?:\/\//.test(r.targetUrl) ? <a href={r.targetUrl} target="_blank" rel="noopener noreferrer">{r.targetUrl.replace(/^https?:\/\/[^/]+/, '') || '/'}</a> : r.targetUrl}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sorted.length > limit && <button className="btn more" onClick={() => setLimit((l) => l + PAGE * 4)}>Show more ({nf.format(sorted.length - limit)} left)</button>}
    </div>
  );
}

export function BacklinkTable({ rows }: { rows: BacklinkRow[] }) {
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const types = useMemo(() => [...new Set(rows.map((r) => r.type))], [rows]);
  const filtered = rows.filter((r) => (!type || r.type === type) && (!q || (r.website + r.link).toLowerCase().includes(q.toLowerCase())));
  return (
    <div>
      <div className="tools">
        <input className="input" type="search" placeholder="Search a website…" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
        <select className="select" value={type} onChange={(e) => setType(e.target.value)} aria-label="Link type">
          <option value="">All types</option>
          {types.map((t) => <option key={t}>{t}</option>)}
        </select>
        <span className="muted small">{nf.format(filtered.length)} links</span>
      </div>
      <div className="twrap">
        <table className="t">
          <thead><tr><th className="r">#</th><th>Type</th><th>Website</th><th>Link</th></tr></thead>
          <tbody>
            {filtered.slice(0, limit).map((r, i) => (
              <tr key={i}>
                <td className="r muted">{i + 1}</td>
                <td><span className="pill">{r.type}</span></td>
                <td>{r.website}</td>
                <td className="url">{/^https?:\/\//i.test(r.link) ? <a href={r.link} target="_blank" rel="noopener noreferrer nofollow">{r.link}</a> : r.link}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filtered.length > limit && <button className="btn more" onClick={() => setLimit((l) => l + PAGE * 4)}>Show more ({nf.format(filtered.length - limit)} left)</button>}
    </div>
  );
}
