'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
/** Day / night switch for the client dashboard; the choice is kept in this browser. */
export const THEME_KEY = 'report-theme';
function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const saved = localStorage.getItem(THEME_KEY);
    const on = saved ? saved === 'dark' : false;
    setDark(on);
    document.documentElement.dataset.theme = on ? 'dark' : 'light';
    // leaving the dashboard (e.g. to admin) goes back to the normal look
    return () => { delete document.documentElement.dataset.theme; };
  }, []);
  const flip = () => {
    const on = !dark;
    setDark(on);
    document.documentElement.dataset.theme = on ? 'dark' : 'light';
    try { localStorage.setItem(THEME_KEY, on ? 'dark' : 'light'); } catch { /* private mode */ }
  };
  return (
    <button type="button" className="btn btn-ghost theme-btn" onClick={flip} aria-pressed={dark}
      title={dark ? 'Switch to day mode' : 'Switch to night mode'} aria-label={dark ? 'Switch to day mode' : 'Switch to night mode'}>
      {dark ? '☀' : '☾'}
    </button>
  );
}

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
          {logoUrl && /^https:\/\//.test(logoUrl) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="" className="dash-logo img" />
          )}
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
          <small>Prepared by</small>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/biztal-logo-white.png" alt="biztal" width={132} height={56} />
          <b className="gothic">{agency}</b>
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
            <ThemeToggle />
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
          <img src="/biztal-logo.png" alt="" width={54} height={24} className="logo-day" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/biztal-logo-white.png" alt="" width={54} height={23} className="logo-night" />
          <span>Prepared by <a href="https://biztalbox.com/" target="_blank" rel="noopener noreferrer"><b className="gothic">{agency}</b></a> for {brand} · {period}</span>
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
  // only metrics with at least two points make a line
  const series = SERIES.filter((x) => data.filter((d) => d[x.key] != null).length >= 2);
  const [picked, setKey] = useState('clicks');
  const key = series.some((x) => x.key === picked) ? picked : (series[0]?.key ?? 'clicks');
  const s = SERIES.find((x) => x.key === key)!;
  return (
    <div>
      <div className="seg" role="tablist" aria-label="Metric">
        {series.map((x) => (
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
              label={{ position: 'top', offset: 12, fontSize: 12, fill: '#14161a', formatter: (v: unknown) => (v == null ? '' : s.key === 'avg_position' ? Number(v).toFixed(1) : n0(Number(v))) }} />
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
              <tr key={r.query}><td>{r.query}</td><td className="r">{n0(r.clicks)}</td><td className="r">{n0(r.impressions)}</td><td className="r">{r.ctr.toFixed(2)}</td><td className="r">{r.position == null ? '—' : r.position.toFixed(1)}</td></tr>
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

// ---------------- screenshots with a zoomable viewer ----------------
export interface ShotGroup { id: string; label: string; note: string; items: { id: string; url: string; title: string }[] }

export function ShotGallery({ groups }: { groups: ShotGroup[] }) {
  const flat = useMemo(() => groups.flatMap((g) => g.items.map((it, i) => ({ ...it, group: g.label, gid: g.id, n: i + 1, of: g.items.length }))), [groups]);
  const [at, setAt] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const touch = useRef<number | null>(null);
  const cur = at != null ? flat[at] : null;

  const go = useCallback((d: number) => { setAt((i) => (i == null ? i : Math.min(flat.length - 1, Math.max(0, i + d)))); setZoom(1); }, [flat.length]);
  const close = useCallback(() => { setAt(null); setZoom(1); }, []);

  useEffect(() => {
    if (at == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(4, z + 0.5));
      else if (e.key === '-') setZoom((z) => Math.max(1, z - 0.5));
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [at, go, close]);

  const jump = (id: string) => document.getElementById(`shots-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  let k = -1;
  return (
    <div className="stack">
      <div className="shot-jump">
        {groups.map((g) => (
          <button type="button" key={g.id} onClick={() => jump(g.id)}><i className={`src-dot src-${g.id}`} />{g.label}<b>{g.items.length}</b></button>
        ))}
      </div>
      {groups.map((g) => (
        <section key={g.id} id={`shots-${g.id}`} className="shot-group">
          <div className="shot-head"><i className={`src-dot src-${g.id}`} /><b>{g.label}</b><span>{g.note}</span></div>
          {g.items.length === 0 ? (
            <div className="card shot-empty">No {g.label} screenshot this month.</div>
          ) : (
            <div className="shots">
              {g.items.map((it) => {
                k++;
                const idx = k;
                return (
                  <button type="button" key={it.id} className="card shot" onClick={() => setAt(idx)} title="Click to zoom">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={it.url} alt={`${g.label}: ${it.title}`} loading="lazy" decoding="async" />
                    <span className="shot-cap"><span>{it.title}</span><em>🔍 Zoom</em></span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      ))}

      {cur && at != null && (
        <div className="lb" role="dialog" aria-modal="true" aria-label={`${cur.group} screenshot`}
          onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div className="lb-top">
            <div className="lb-t"><i className={`src-dot src-${cur.gid}`} /><b>{cur.group}</b><span>{[cur.title !== cur.group ? cur.title : '', cur.of > 1 ? `${cur.n} of ${cur.of}` : ''].filter(Boolean).join(' · ')}</span></div>
            <div className="lb-acts">
              <button type="button" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} disabled={zoom <= 1} aria-label="Zoom out">−</button>
              <span className="lb-z">{Math.round(zoom * 100)}%</span>
              <button type="button" onClick={() => setZoom((z) => Math.min(4, z + 0.5))} disabled={zoom >= 4} aria-label="Zoom in">+</button>
              <a href={cur.url} target="_blank" rel="noopener noreferrer" aria-label="Open original">↗</a>
              <button type="button" onClick={close} aria-label="Close">×</button>
            </div>
          </div>
          <div className={`lb-stage${zoom > 1 ? ' zoomed' : ''}`}
            onClick={(e) => { if (e.target === e.currentTarget) close(); }}
            onTouchStart={(e) => { touch.current = zoom === 1 ? e.touches[0].clientX : null; }}
            onTouchEnd={(e) => { if (touch.current == null) return; const dx = e.changedTouches[0].clientX - touch.current; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); touch.current = null; }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img key={cur.id} src={cur.url} alt={`${cur.group}: ${cur.title}`} style={zoom > 1 ? { width: `${zoom * 100}%`, maxWidth: 'none', maxHeight: 'none' } : undefined}
              onClick={() => setZoom((z) => (z > 1 ? 1 : 2))} />
          </div>
          <button type="button" className="lb-nav prev" onClick={() => go(-1)} disabled={at === 0} aria-label="Previous screenshot">‹</button>
          <button type="button" className="lb-nav next" onClick={() => go(1)} disabled={at === flat.length - 1} aria-label="Next screenshot">›</button>
          <div className="lb-count">{at + 1} / {flat.length}</div>
        </div>
      )}
    </div>
  );
}
