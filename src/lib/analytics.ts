import { SUMMARY_METRICS, type KeywordRow, type MonthlyReport, type Num, type TrackedRow } from './types';

export interface Change {
  key: string;
  label: string;
  previous: Num;
  current: Num;
  pct: number | null;
  abs: number | null;
  /** true better, false worse, null unchanged/unknown */
  good: boolean | null;
}

export function summaryChanges(r: MonthlyReport): Change[] {
  return SUMMARY_METRICS.map((m) => {
    const v = r.summary[m.key] ?? { previous: null, current: null };
    const { previous, current } = v;
    const abs = previous != null && current != null ? current - previous : null;
    const pct = abs != null && previous ? (abs / previous) * 100 : null;
    const good = abs == null || abs === 0 ? null : m.lowerIsBetter ? abs < 0 : abs > 0;
    return { key: m.key, label: m.label, previous, current, pct, abs, good };
  });
}

export function keywordStats(k: KeywordRow[]) {
  const clicks = k.reduce((s, r) => s + r.clicks, 0);
  const impressions = k.reduce((s, r) => s + r.impressions, 0);
  return {
    queries: k.length,
    clicks,
    impressions,
    ctr: impressions ? (clicks / impressions) * 100 : 0,
    zeroClick: k.filter((r) => r.clicks === 0).length,
    top3: k.filter((r) => P(r) <= 3).length,
    top10: k.filter((r) => P(r) <= 10).length,
    striking: k.filter((r) => P(r) >= 8 && P(r) <= 20).length,
  };
}

/** position, or NaN when the file had none (NaN fails every comparison, so such rows sit in no band) */
const P = (r: KeywordRow) => r.position ?? NaN;

export function positionBuckets(k: KeywordRow[]) {
  const bands: [string, number, number][] = [['Top 3', 0, 3], ['4–10', 3, 10], ['11–20', 10, 20], ['21–50', 20, 50], ['50+', 50, Infinity]];
  return bands.map(([label, lo, hi]) => {
    const rs = k.filter((r) => P(r) > lo && P(r) <= hi);
    return { label, queries: rs.length, clicks: rs.reduce((s, r) => s + r.clicks, 0), impressions: rs.reduce((s, r) => s + r.impressions, 0) };
  });
}

export const striking = (k: KeywordRow[], n = 20) =>
  k.filter((r) => P(r) >= 8 && P(r) <= 20).sort((a, b) => b.impressions - a.impressions).slice(0, n);

export const lowCtr = (k: KeywordRow[], n = 20) =>
  k.filter((r) => P(r) <= 5 && r.impressions >= 500 && r.ctr < 0.5).sort((a, b) => b.impressions - a.impressions).slice(0, n);

/** Queries present in both months, ranked by position change (positive = moved up). */
export function keywordMovers(cur: KeywordRow[], prev: KeywordRow[] | undefined, n = 10) {
  if (!prev?.length) return null;
  const p = new Map(prev.map((r) => [r.query.toLowerCase(), r]));
  const both = cur
    .filter((r) => r.position != null && p.get(r.query.toLowerCase())?.position != null)
    .map((r) => {
      const o = p.get(r.query.toLowerCase())!;
      const before = o.position as number, after = r.position as number;
      return { query: r.query, before, after, change: +(before - after).toFixed(1), impressions: r.impressions };
    })
    .filter((r) => r.impressions >= 50);
  return {
    up: both.filter((r) => r.change > 0).sort((a, b) => b.change - a.change).slice(0, n),
    down: both.filter((r) => r.change < 0).sort((a, b) => a.change - b.change).slice(0, n),
    newQueries: cur.filter((r) => !p.has(r.query.toLowerCase())).length,
  };
}

export interface TrackedWithChange extends TrackedRow { previous: Num; change: number | null }

export function trackedWithChange(cur: TrackedRow[], prev: TrackedRow[] | undefined): TrackedWithChange[] {
  const p = new Map<string, Num>();
  (prev ?? []).forEach((r) => { const k = (r.keyword + '|' + r.targetUrl).toLowerCase(); if (!p.has(k)) p.set(k, r.position); });
  return cur.map((r) => {
    const before = p.get((r.keyword + '|' + r.targetUrl).toLowerCase()) ?? null;
    return { ...r, previous: before, change: before != null && r.position != null ? before - r.position : null };
  });
}

export function trackedStats(t: TrackedWithChange[]) {
  const ranked = t.filter((r) => r.position != null).map((r) => r.position as number);
  const page1 = ranked.filter((p) => p <= 10).length;
  return {
    tracked: t.length,
    pages: new Set(t.map((r) => r.targetUrl)).size,
    page1,
    page1Pct: t.length ? (page1 / t.length) * 100 : 0,
    top3: ranked.filter((p) => p <= 3).length,
    first: ranked.filter((p) => p === 1).length,
    avg: ranked.length ? ranked.reduce((s, p) => s + p, 0) / ranked.length : null,
    improved: t.filter((r) => (r.change ?? 0) > 0).length,
    declined: t.filter((r) => (r.change ?? 0) < 0).length,
    hasHistory: t.some((r) => r.previous != null),
  };
}

export function trackedBands(t: TrackedRow[]) {
  const pos = t.filter((r) => r.position != null).map((r) => r.position as number);
  const bands: [string, number, number][] = [['#1', 0, 1], ['2–3', 1, 3], ['4–10', 3, 10], ['11–20', 10, 20], ['21–30', 20, 30], ['31+', 30, Infinity]];
  return bands.map(([label, lo, hi]) => ({ label, value: pos.filter((p) => p > lo && p <= hi).length }));
}

/** Shopping actions (add to cart etc.) are not enquiries, even in reports saved before this rule. */
export const isEnquiry = (l: { event: string; isEnquiry: boolean }) => l.isEnquiry && !/cart|purchase|checkout|download|scroll/i.test(l.event);

export function enquiries(r: MonthlyReport) {
  return r.leads.filter(isEnquiry).reduce((s, l) => s + (l.sessions ?? 0), 0);
}

export function backlinkStats(r: MonthlyReport) {
  const byType = new Map<string, number>();
  r.backlinks.forEach((b) => byType.set(b.type, (byType.get(b.type) ?? 0) + 1));
  return {
    links: r.backlinks.length,
    domains: new Set(r.backlinks.map((b) => b.website.toLowerCase())).size,
    byType: [...byType].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
  };
}

/** One point per month for the trend charts. */
export function history(months: MonthlyReport[]) {
  return months.map((m) => ({
    month: m.info.reportMonth,
    label: monthLabel(m.info.reportMonth, true),
    days: m.info.periodDays,
    impressions: m.summary.impressions?.current ?? null,
    clicks: m.summary.clicks?.current ?? null,
    ai_impressions: m.summary.ai_impressions?.current ?? null,
    active_users: m.summary.active_users?.current ?? null,
    avg_position: m.summary.avg_position?.current ?? null,
    enquiries: enquiries(m),
    backlinks: m.backlinks.length,
    page1: m.tracked.filter((t) => t.position != null && t.position <= 10).length,
  }));
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function monthLabel(ym: string, short = false) {
  const [y, m] = ym.split('-').map(Number);
  const name = MONTHS[m - 1] ?? ym;
  return short ? `${name.slice(0, 3)} ${y}` : `${name} ${y}`;
}

// ---------- formatting ----------
const int = new Intl.NumberFormat('en-IN');
export function fmtCount(v: Num) {
  if (v == null) return '—';
  if (Math.abs(v) >= 100000) {
    const k = v / 1000;
    return (k >= 1000 ? (k / 1000).toFixed(2).replace(/\.?0+$/, '') + 'M' : k.toFixed(k >= 100 ? 0 : 1).replace(/\.0$/, '') + 'K');
  }
  return int.format(Math.round(v));
}
export const fmtInt = (v: Num) => (v == null ? '—' : int.format(Math.round(v)));
export function fmtUnit(v: Num, unit: string) {
  if (v == null) return '—';
  switch (unit) {
    case 'percent': return `${+v.toFixed(2)}%`;
    case 'position': return v.toFixed(1);
    case 'seconds': return `${Math.round(v)}s`;
    case 'number': return v.toFixed(2);
    default: return fmtCount(v);
  }
}
export function fmtPct(v: number | null) {
  if (v == null || !Number.isFinite(v)) return '—';
  const s = Math.abs(v) >= 100 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(1);
  return (v > 0 ? '+' : v < 0 ? '−' : '') + s + '%';
}
export function fmtDate(iso: string | null) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
}
