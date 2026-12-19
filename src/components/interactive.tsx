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

/**
 * Presentation mode: full screen, one section per screen, bigger text.
 * Arrow keys / space / page keys move between sections; Esc leaves.
 */
export function PresentButton() {
  const [on, setOn] = useState(false);
  const [idx, setIdx] = useState(0);
  const [count, setCount] = useState(0);
  const sections = () => Array.from(document.querySelectorAll<HTMLElement>('.report .section'));

  const go = useCallback((i: number) => {
    const list = sections();
    const n = Math.max(0, Math.min(list.length - 1, i));
    setIdx(n);
    list[n]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const stop = useCallback(() => {
    document.documentElement.classList.remove('presenting');
    setOn(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }, []);

  const start = () => {
    document.documentElement.classList.add('presenting');
    setCount(sections().length);
    setOn(true);
    document.documentElement.requestFullscreen?.().catch(() => {});
    setTimeout(() => go(0), 60);
  };

  useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => {
      const cur = sections()[idx]?.getBoundingClientRect();
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) {
        e.preventDefault();
        // a long section scrolls a screen at a time before moving on
        if (cur && cur.bottom > window.innerHeight + 40) window.scrollBy({ top: window.innerHeight * 0.85, behavior: 'smooth' });
        else go(idx + 1);
      } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) {
        e.preventDefault();
        if (cur && cur.top < -40) window.scrollBy({ top: -window.innerHeight * 0.85, behavior: 'smooth' });
        else go(idx - 1);
      }
      else if (e.key === 'Home') { e.preventDefault(); go(0); }
      else if (e.key === 'End') { e.preventDefault(); go(count - 1); }
      else if (e.key === 'Escape') stop();
    };
    const fs = () => { if (!document.fullscreenElement) stop(); };
    // keep the counter right when the viewer scrolls by hand
    const io = new IntersectionObserver((es) => {
      const list = sections();
      es.forEach((x) => { if (x.isIntersecting) setIdx(list.indexOf(x.target as HTMLElement)); });
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections().forEach((el) => io.observe(el));
    window.addEventListener('keydown', key);
    document.addEventListener('fullscreenchange', fs);
    return () => { window.removeEventListener('keydown', key); document.removeEventListener('fullscreenchange', fs); io.disconnect(); };
  }, [on, idx, count, go, stop]);

  return (
    <>
      <button className="btn btn-dark" onClick={start}>▶ Present</button>
      {on && (
        <div className="present-bar" role="toolbar" aria-label="Presentation controls">
          <button onClick={() => go(idx - 1)} disabled={idx === 0} aria-label="Previous">‹</button>
          <span>{idx + 1} / {count}</span>
          <button onClick={() => go(idx + 1)} disabled={idx >= count - 1} aria-label="Next">›</button>
          <button className="present-exit" onClick={stop}>Exit</button>
        </div>
      )}
    </>
  );
}

/**
 * Section menu that stays at the top of the screen. It marks the section on screen,
 * and once the page header has scrolled away it shows the client name and a way back up.
 */
export function StickyNav({ title, items }: { title: string; items: { id: string; label: string }[] }) {
  const [active, setActive] = useState(items[0]?.id ?? '');
  const [scrolled, setScrolled] = useState(false);
  const ids = items.map((i) => i.id).join(',');
  useEffect(() => {
    const els = ids.split(',').map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const onScroll = () => {
      setScrolled(window.scrollY > 160);
      // the last section whose top has passed the line just under the menu
      let cur = els[0]?.id ?? '';
      for (const el of els) if (el.getBoundingClientRect().top <= 90) cur = el.id;
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = els[els.length - 1]?.id ?? cur;
      setActive(cur);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); };
  }, [ids]);
  // keep the active pill in view on narrow screens
  useEffect(() => {
    document.querySelector(`.nav a[data-id="${active}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  const go = (e: React.MouseEvent, id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    history.replaceState(null, '', `${location.pathname}${location.search}#${id}`);
  };
  return (
    <nav className={`nav${scrolled ? ' is-scrolled' : ''}`} aria-label="Sections">
      <div className="nav-inner">
        <span className="nav-id">{title}</span>
        <div className="nav-links">
          {items.map((i) => (
            <a key={i.id} href={`#${i.id}`} data-id={i.id} className={active === i.id ? 'on' : undefined} aria-current={active === i.id ? 'true' : undefined} onClick={(e) => go(e, i.id)}>{i.label}</a>
          ))}
        </div>
        <button type="button" className="nav-top" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Back to top">↑ Top</button>
      </div>
    </nav>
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
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 16, right: 24, bottom: 4, left: 4 }}>
            <CartesianGrid stroke="#e8e6dc" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#73726c' }} tickLine={false} axisLine={{ stroke: '#d9d6c9' }} padding={{ left: 30, right: 30 }} />
            <YAxis tick={{ fontSize: 12, fill: '#73726c' }} tickLine={false} axisLine={false} width={56} reversed={!!s.lowerIsBetter}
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
              label={{ position: 'top', fontSize: 12, fill: '#1f1e1d', formatter: (v: unknown) => (v == null ? '' : s.key === 'avg_position' ? Number(v).toFixed(1) : n0(Number(v))) }} />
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
