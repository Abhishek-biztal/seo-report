import { Suspense } from 'react';
import { BEHAVIOUR_METRICS, SUMMARY_METRICS, type Client, type ExtraTable, type MonthlyReport } from '@/lib/types';
import {
  backlinkStats, enquiries, isEnquiry, fmtCount, fmtDate, fmtInt, fmtPct, fmtUnit, history, keywordMovers, keywordStats,
  lowCtr, monthLabel, positionBuckets, striking, summaryChanges, trackedBands, trackedStats, trackedWithChange, type Change,
} from '@/lib/analytics';
import { Bars, Card, type Segment } from '@/components/ui';
import { BacklinkTable, DashboardShell, KeywordTable, ShotGallery, TrackedTable, TrendChart, type TabDef } from '@/components/interactive';
import { ChangeChart, PrevNowChart, ScatterChart } from '@/components/charts';
import { AGENCY } from '@/lib/agency';
import type { AssetMeta } from '@/lib/store';

/** Plain-language names and one-line explanations, so a client needs no SEO vocabulary. */
const SHOT_GROUPS: { id: AssetMeta['source']; label: string; note: string }[] = [
  { id: 'gsc', label: 'Google Search Console', note: 'Google search' },
  { id: 'ga', label: 'Google Analytics', note: 'Website visitors' },
  { id: 'clarity', label: 'Microsoft Clarity', note: 'What visitors do on the site' },
];

const PLAIN: Record<string, { label: string; help: string }> = {
  impressions: { label: 'Seen on Google', help: 'Times your website appeared in Google search results.' },
  clicks: { label: 'Visits from Google', help: 'Times someone clicked from Google to your website.' },
  ctr: { label: 'Click rate', help: 'Out of every 100 people who saw you on Google, how many clicked.' },
  avg_position: { label: 'Avg. Google position', help: '1 is the top of page 1. A lower number is better.' },
  ai_impressions: { label: 'Seen in AI answers', help: 'Times your site was shown inside Google’s AI Overview answers.' },
  ai_clicks: { label: 'Visits from AI answers', help: 'Clicks to your site from Google’s AI Overview answers.' },
  image_impressions: { label: 'Seen in image search', help: 'Times your images appeared in Google Images.' },
  image_clicks: { label: 'Visits from image search', help: 'Clicks from Google Images to your site.' },
  image_position: { label: 'Image search position', help: 'Average spot in Google Images. Lower is better.' },
  active_users: { label: 'Website visitors', help: 'People who used your website in this period.' },
  new_users: { label: 'New visitors', help: 'People visiting your website for the first time.' },
  engagement_sec: { label: 'Time on site', help: 'Average time a visitor actively spends on your website.' },
};

const SHORT: Record<string, string> = { impressions: 'Seen on Google', ai_impressions: 'Seen in AI answers', clicks: 'Google visits', ai_clicks: 'AI answer visits' };

const NEGATIVE = /decreas|declin|dropp|dipp|slipp|\bfell\b|lower than|went down|\bdown\b|loss|reduc|fewer|weak/i;

type TrendT = { text: string; good: boolean | null } | null;

function changeText(c: Change, unit: string): TrendT {
  if (c.abs == null || c.previous == null) return null;
  if (c.abs === 0) return { text: 'no change', good: null };
  if (unit === 'position') return { text: `${c.abs < 0 ? 'up' : 'down'} ${Math.abs(c.abs).toFixed(1)}`, good: c.good };
  if (unit === 'percent') return { text: `${c.abs > 0 ? '+' : '−'}${+Math.abs(c.abs).toFixed(2)} pts`, good: c.good };
  if (c.pct == null) return null;
  return { text: fmtPct(c.pct), good: c.good };
}

function Chip({ t, fallback }: { t: TrendT; fallback?: string }) {
  if (!t) return fallback ? <span className="chip flat">{fallback}</span> : null;
  const cls = t.good == null ? 'flat' : t.good ? 'good' : 'bad';
  return <span className={`chip ${cls}`}>{t.good == null ? '' : t.good ? '▲ ' : '▼ '}{t.text}</span>;
}

/** Number tile: label with an ⓘ for the explanation, the number, the change, and before/now mini bars. */
function Tile({ label, value, help, trend, prev, pair, fallback }: { label: string; value: string; help?: string; trend?: TrendT; prev?: string | null; pair?: [number | null, number | null]; fallback?: string }) {
  const max = pair ? Math.max(pair[0] ?? 0, pair[1] ?? 0) : 0;
  const h = (v: number | null) => (max && v ? Math.max(3, Math.round((v / max) * 26)) : 0);
  return (
    <div className="card tile">
      <div className="tile-l"><span>{label}</span>{help && <span className="info" tabIndex={0} title={help} aria-label={help}>i<em role="tooltip">{help}</em></span>}</div>
      <div className="tile-v">{value}</div>
      <div className="tile-f">
        <span className="tile-ch"><Chip t={trend ?? null} fallback={fallback} />{prev && <span className="was">was {prev}</span>}</span>
        {pair && max > 0 && (
          <span className="pair" title={`Before ${pair[0] ?? '—'} · Now ${pair[1] ?? '—'}`} aria-hidden><i style={{ height: h(pair[0]) }} /><i style={{ height: h(pair[1]) }} /></span>
        )}
      </div>
    </div>
  );
}

/** One short takeaway line under a chart. */
function Take({ children }: { children: React.ReactNode }) {
  return <p className="take">{children}</p>;
}

/** Tables from the file that have no special section: shown as they are, so no data is left out. */
function ExtraTables({ items }: { items: ExtraTable[] }) {
  if (!items.length) return null;
  return (
    <>
      {items.map((t, i) => (
        <div className="card" key={`${t.title}-${i}`}>
          <div className="ch"><b>{t.title}</b><span>{t.rows.length} row{t.rows.length === 1 ? '' : 's'}</span></div>
          <div className="twrap">
            <table className="t">
              <thead><tr>{t.headers.map((h, j) => <th key={j}>{h}</th>)}</tr></thead>
              <tbody>{t.rows.map((row, k) => (
                <tr key={k}>{row.map((c, j) => <td key={j} className={j > 0 && /^[-+]?[\d.,]+\s*[%kKmM]?$/.test(c) ? 'r' : undefined}>
                  {/^https?:\/\/\S+$/.test(c) ? <a href={c} target="_blank" rel="noopener noreferrer nofollow">{c.replace(/^https?:\/\/(www\.)?/, '')}</a> : c}
                </td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      ))}
    </>
  );
}

function More({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="card more-box">
      <summary>{label}</summary>
      <div style={{ marginTop: 14 }}>{children}</div>
    </details>
  );
}

/** Part-of-whole ring with the total in the middle and an exact legend. */
function Donut({ segments, center, centerSub, unit }: { segments: Segment[]; center: string; centerSub?: string; unit: string }) {
  const parts = segments.filter((x) => x.value > 0);
  const total = parts.reduce((a, x) => a + x.value, 0);
  if (!total) return <p className="muted small">No data this month.</p>;
  const gap = parts.length > 1 ? 0.8 : 0;
  let off = 0;
  const pctText = (v: number) => { const p = (v / total) * 100; return p >= 10 ? `${Math.round(p)}%` : `${p.toFixed(1).replace(/\.0$/, '')}%`; };
  return (
    <div className="donut">
      <svg viewBox="0 0 42 42" role="img" aria-label={parts.map((x) => `${x.label}: ${x.value} ${unit}`).join(', ')}>
        <g transform="rotate(-90 21 21)" fill="none" strokeWidth="7">
          {parts.map((x) => {
            const len = (x.value / total) * 100;
            const el = (
              <circle key={x.label} r="15.9155" cx="21" cy="21" stroke={x.color} strokeDasharray={`${Math.max(0.4, len - gap)} ${100 - Math.max(0.4, len - gap)}`} strokeDashoffset={-off}>
                <title>{`${x.label}: ${x.value.toLocaleString('en-IN')} ${unit} (${pctText(x.value)})`}</title>
              </circle>
            );
            off += len;
            return el;
          })}
        </g>
        <text x="21" y={centerSub ? 21 : 23} textAnchor="middle" className="donut-c">{center}</text>
        {centerSub && <text x="21" y="26.6" textAnchor="middle" className="donut-s">{centerSub}</text>}
      </svg>
      <ul className="legend">
        {parts.map((x) => (
          <li key={x.label}><i style={{ background: x.color }} /><span className="lg-l">{x.label}</span><b>{x.value.toLocaleString('en-IN')}</b><span className="lg-p">{pctText(x.value)}</span></li>
        ))}
      </ul>
    </div>
  );
}

export function ReportView({ client, months, m, banner, onMonthChange, assets = [], fileBase = '' }: { client: Client; months: MonthlyReport[]; m?: string; banner?: React.ReactNode; onMonthChange?: (month: string) => void; assets?: AssetMeta[]; fileBase?: string }) {
  const idx = Math.max(0, months.findIndex((r) => r.info.reportMonth === m));
  const curIdx = m && months.some((r) => r.info.reportMonth === m) ? idx : months.length - 1;
  const r = months[curIdx];
  const prev = curIdx > 0 ? months[curIdx - 1] : undefined;
  const days = r.info.periodDays;
  const before = days ? `the ${days} days before` : 'the period before';

  const changes = summaryChanges(r);
  const ch = (k: string) => changes.find((c) => c.key === k)!;
  const unit = (k: string) => SUMMARY_METRICS.find((x) => x.key === k)!.unit;
  const cur = (k: string) => r.summary[k]?.current != null;
  const stat = (k: string) => {
    const c = ch(k);
    if (c.current == null) return null;
    const u = unit(k);
    return <Tile key={k} label={PLAIN[k]?.label ?? c.label} help={PLAIN[k]?.help} value={fmtUnit(c.current, u)} trend={changeText(c, u)}
      prev={c.previous != null ? fmtUnit(c.previous, u) : null} pair={c.previous != null ? [c.previous, c.current] : undefined} />;
  };

  const ks = keywordStats(r.keywords);
  const buckets = positionBuckets(r.keywords);
  const movers = keywordMovers(r.keywords, prev?.keywords);
  const tracked = trackedWithChange(r.tracked, prev?.tracked);
  const ts = trackedStats(tracked);
  const hist = history(months.slice(0, curIdx + 1));
  const periodMismatch = new Set(hist.map((h) => h.days).filter(Boolean)).size > 1;
  const enq = enquiries(r);
  const sameLength = !!prev && prev.info.periodDays === r.info.periodDays;
  const prevEnq = prev ? enquiries(prev) : null;
  const bl = backlinkStats(r);
  const beh = (k: string) => r.behaviour[k] ?? null;
  const behUnit = (k: string) => BEHAVIOUR_METRICS.find((x) => x.key === k)!.unit;

  // what this month's file actually has
  const hasSearch = ['impressions', 'clicks', 'ctr', 'avg_position'].some(cur);
  const hasAi = cur('ai_impressions') || cur('ai_clicks');
  const hasImage = cur('image_clicks') || cur('image_impressions');
  const hasVisitors = ['active_users', 'new_users', 'engagement_sec'].some(cur);
  const hasPerf = hasSearch || hasAi || hasImage || hasVisitors;
  const hasKw = r.keywords.length > 0;
  const hasKwPos = r.keywords.some((k) => k.position != null);
  const hasTracked = r.tracked.length > 0;
  const hasLeads = r.leads.some((l) => l.sessions != null);
  const frustration = ['quick_backs_pct', 'dead_clicks_pct', 'rage_clicks_pct', 'excessive_scroll_pct'].filter((k) => beh(k) != null);
  const visitorKpis = ['sessions', 'unique_users', 'pages_per_session', 'active_time_sec'].filter((k) => beh(k) != null);
  const hasLeadSection = hasLeads || visitorKpis.length > 0 || r.regions.length > 0 || r.topPages.length > 0 || frustration.length > 0;
  const hasBl = r.backlinks.length > 0;

  // at a glance
  const compared = changes.filter((c) => c.good !== null && c.current != null);
  const ups = compared.filter((c) => c.good).length;
  const downs = compared.length - ups;
  const verdict = !compared.length ? null
    : ups >= downs * 2 ? { tone: 'good', text: 'A strong month' }
      : ups > downs ? { tone: 'good', text: 'Mostly good news' }
        : ups === downs ? { tone: 'flat', text: 'A mixed month' }
          : { tone: 'bad', text: 'A month to work on' };
  const wins = r.highlights.filter((h) => h.type === 'Highlight' && !NEGATIVE.test(h.text));
  const watch = r.highlights.filter((h) => h.type !== 'Action Plan' && (NEGATIVE.test(h.text) && h.type !== 'Note' || (h.type === 'Note' && NEGATIVE.test(h.text) && h.text.length < 220)));
  const overall = r.highlights.filter((h) => h.type === 'Note' && !watch.includes(h));
  const plan = r.highlights.filter((h) => h.type === 'Action Plan');
  // auto lines when the file has no written highlights
  if (!wins.length && !watch.length) {
    for (const c of compared) {
      const line = `${PLAIN[c.key]?.label ?? c.label}: ${fmtUnit(c.previous, unit(c.key))} → ${fmtUnit(c.current, unit(c.key))}`;
      (c.good ? wins : watch).push({ type: 'Highlight', text: line });
    }
  }
  const heroKeys = ['impressions', 'clicks'].filter(cur);
  const pairs = ['impressions', 'ai_impressions', 'clicks', 'ai_clicks']
    .map((k) => ch(k))
    .filter((c) => c.current != null && c.previous != null)
    .map((c) => ({ label: SHORT[c.key] ?? c.label, previous: c.previous!, current: c.current! }));
  const enqTrend = sameLength && prevEnq ? { text: fmtPct(((enq - prevEnq) / prevEnq) * 100), good: enq === prevEnq ? null : enq > prevEnq } : null;

  // one-line interpretations
  const best = [...compared].filter((c) => c.good && c.pct != null).sort((a, b) => Math.abs(b.pct!) - Math.abs(a.pct!))[0];
  const worst = [...compared].filter((c) => c.good === false && c.pct != null).sort((a, b) => Math.abs(b.pct!) - Math.abs(a.pct!))[0];
  const nameOf = (k: string, fallback: string) => PLAIN[k]?.label ?? fallback;
  const changeInsight = best || worst ? (
    <>
      {best && <>The biggest gain is <b>{nameOf(best.key, best.label)}</b> ({changeText(best, unit(best.key))?.text}). </>}
      {worst ? <>The main thing to improve is <b>{nameOf(worst.key, worst.label)}</b> ({changeText(worst, unit(worst.key))?.text}).</> : <>Nothing went down this month.</>}
    </>
  ) : null;
  const imp = ch('impressions'), clk = ch('clicks');
  const diffWord = (c: Change, what: string) => c.abs == null ? null : c.abs >= 0 ? <><b>{fmtCount(c.abs)} more</b> {what}</> : <><b>{fmtCount(-c.abs)} fewer</b> {what}</>;
  const pairInsight = imp.abs != null ? (
    <>Your website was shown {diffWord(imp, 'times on Google')} than in {before}{clk.abs != null && <>, and got {diffWord(clk, 'visits')}</>}.{' '}
      {imp.pct != null && clk.pct != null && imp.pct > clk.pct + 5 ? 'People see you much more often; better titles and descriptions can turn more of them into visits.' : ''}</>
  ) : null;
  const near = r.keywords.filter((k) => k.position != null && k.position > 10 && k.position <= 20);
  const nearSeen = near.reduce((a, k) => a + k.impressions, 0);
  const topNear = [...near].sort((a, b) => b.impressions - a.impressions)[0];
  const page1Share = ks.queries ? Math.round((ks.top10 / ks.queries) * 100) : 0;
  const page1Clicks = buckets.slice(0, 2).reduce((a, b) => a + b.clicks, 0);
  const page1ClickShare = ks.clicks ? Math.round((page1Clicks / ks.clicks) * 100) : 0;
  const leadTop = [...r.leads].filter((l) => isEnquiry(l) && l.sessions != null).sort((a, b) => (b.sessions ?? 0) - (a.sessions ?? 0))[0];
  // month-by-month line: the first report's "before" numbers give one more point, so even one report has a line
  const first = months[0];
  const prevPoint = first && ['impressions', 'clicks', 'ai_impressions', 'active_users', 'avg_position'].some((k) => first.summary[k]?.previous != null)
    ? { month: 'before', label: `Before ${monthLabel(first.info.reportMonth, true).split(' ')[0]}`, days: first.info.periodDays,
        impressions: first.summary.impressions?.previous ?? null, clicks: first.summary.clicks?.previous ?? null, ai_impressions: first.summary.ai_impressions?.previous ?? null,
        active_users: first.summary.active_users?.previous ?? null, avg_position: first.summary.avg_position?.previous ?? null, enquiries: null, backlinks: null, page1: null }
    : null;
  const trend = prevPoint ? [prevPoint, ...hist] : hist;
  const histFirst = trend[0], histLast = trend[trend.length - 1];
  // where Google showed the site, and where the visits came from
  const reach = [
    { label: 'Google search', seen: r.summary.impressions?.current, visits: r.summary.clicks?.current, color: 'var(--blue)' },
    { label: 'AI answers', seen: r.summary.ai_impressions?.current, visits: r.summary.ai_clicks?.current, color: '#f47230' },
    { label: 'Google Images', seen: r.summary.image_impressions?.current, visits: r.summary.image_clicks?.current, color: '#00b894' },
  ].filter((x) => x.seen != null || x.visits != null);

  // ---- the opening story ----
  const posC = ch('avg_position'), aiC = ch('ai_impressions');
  const visitors = r.summary.active_users?.current ?? beh('unique_users');
  const storyLine = imp.current != null ? (
    <>{client.name} was seen <b>{fmtCount(imp.current)} times</b> on Google{imp.pct != null && <> ({fmtPct(imp.pct)})</>}
      {clk.current != null && <>, <b>{fmtInt(clk.current)} people</b> clicked through to your website</>}
      {hasLeads && <>, and <b>{fmtInt(enq)} enquiries</b> came in</>}.</>
  ) : null;
  const oneIn = (a: number | null | undefined, b: number | null | undefined) => (a && b ? Math.max(1, Math.round(a / b)) : null);
  type Step = { icon: string; label: string; value: string; help: string; link?: string; trend?: { text: string; good: boolean | null } | null };
  const funnel: Step[] = [];
  if (imp.current != null) funnel.push({ icon: '👀', label: 'Seen on Google', value: fmtCount(imp.current), help: 'Times your website showed up in Google search results.', trend: changeText(imp, 'count') });
  if (clk.current != null) funnel.push({ icon: '🖱️', label: 'Visits from Google', value: fmtInt(clk.current), help: 'People who clicked from Google to your website.', link: oneIn(imp.current, clk.current) ? `1 in ${fmtInt(oneIn(imp.current, clk.current))} people who saw you clicked` : undefined, trend: changeText(clk, 'count') });
  if (visitors != null) funnel.push({ icon: '🧑‍💻', label: 'People on your website', value: fmtInt(visitors), help: 'Everyone who used your website, from Google and other places.', link: '+ visitors from other places', trend: cur('active_users') ? changeText(ch('active_users'), 'count') : null });
  if (hasLeads) funnel.push({ icon: '📞', label: 'Enquiries', value: fmtInt(enq), help: 'Contact form, quote requests, WhatsApp and calls.', link: oneIn(visitors, enq) ? `1 in ${fmtInt(oneIn(visitors, enq))} visitors contacted you` : undefined, trend: enqTrend });
  const status = (good: boolean | null | undefined): 'good' | 'bad' | 'flat' => (good == null ? 'flat' : good ? 'good' : 'bad');
  const scorecard: { icon: string; title: string; line: string; status: 'good' | 'bad' | 'flat' | 'na' }[] = [];
  if (imp.current != null) scorecard.push({ icon: '👀', title: 'Being seen on Google', line: `${fmtCount(imp.current)} times${imp.previous != null ? `, was ${fmtCount(imp.previous)}` : ''}`, status: status(imp.good) });
  if (clk.current != null) scorecard.push({ icon: '🖱️', title: 'Visits from Google', line: `${fmtInt(clk.current)} visits${clk.previous != null ? `, was ${fmtInt(clk.previous)}` : ''}`, status: status(clk.good) });
  if (aiC.current != null) scorecard.push({ icon: '✨', title: 'Shown in Google AI answers', line: `${fmtCount(aiC.current)} times${aiC.previous != null ? `, was ${fmtCount(aiC.previous)}` : ''}`, status: status(aiC.good) });
  if (posC.current != null) scorecard.push({ icon: '🏆', title: 'Place on Google', line: `Average position ${posC.current.toFixed(1)}${posC.previous != null ? `, was ${posC.previous.toFixed(1)}` : ''} (lower is better)`, status: status(posC.good) });
  if (hasLeads) scorecard.push({ icon: '📞', title: 'Enquiries', line: enqTrend && prevEnq != null ? `${fmtInt(enq)} this month, was ${fmtInt(prevEnq)}` : `${fmtInt(enq)} this month${prev ? ' (last report covered a different number of days)' : ''}`, status: enqTrend ? status(enqTrend.good) : 'na' });
  const ctrC = ch('ctr');
  const nextSteps = plan.length ? plan.slice(0, 4).map((h) => h.text) : [
    ...(near.length ? [`Move ${fmtInt(near.length)} search terms from page 2 onto page 1 of Google, starting with “${topNear?.query}”.`] : []),
    ...(ctrC.good === false || (imp.pct != null && clk.pct != null && imp.pct > clk.pct + 5) ? ['Rewrite page titles and descriptions so more people who see you on Google click.'] : []),
    ...(hasBl ? ['Keep building links from trusted websites so Google ranks you higher.'] : []),
    ...(hasLeads ? ['Make the contact, quote and WhatsApp buttons easier to find on key pages.'] : []),
  ].slice(0, 4);

  // ---- this month in pictures (part-of-whole bars) ----
  const CAT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'];
  const OTHER = '#c9c6ba';
  const topN = (items: { label: string; value: number }[], n = 5): Segment[] => {
    const sorted = [...items].filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
    const head = sorted.slice(0, n).map((x, i) => ({ ...x, color: CAT[i] }));
    const rest = sorted.slice(n).reduce((a, x) => a + x.value, 0);
    return rest > 0 ? [...head, { label: 'Other', value: rest, color: OTHER }] : head;
  };
  const rankSegs: Segment[] = hasKw && r.keywords.some((k) => k.position != null) ? [
    { label: 'Top 3 on Google', value: buckets[0].queries, color: '#0f4a96', note: `${buckets[0].clicks} visits` },
    { label: 'Rest of page 1 (4–10)', value: buckets[1].queries, color: '#2370cd', note: `${buckets[1].clicks} visits` },
    { label: 'Page 2 (11–20)', value: buckets[2].queries, color: '#519ced', note: `${buckets[2].clicks} visits` },
    { label: 'Further back (21+)', value: buckets[3].queries + buckets[4].queries, color: '#84b9f3', note: `${buckets[3].clicks + buckets[4].clicks} visits` },
  ] : [];
  const enqSegs = topN(r.leads.filter((l) => isEnquiry(l) && l.sessions != null).map((l) => ({ label: l.event, value: l.sessions! })));
  const enqTop = enqSegs[0];
  const placeSegs = r.regions.length ? topN(r.regions.map((x) => ({ label: x.region, value: x.sessions })), 5) : [];
  const linkSegs = topN(bl.byType, 4);
  const pct0 = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

  // ---------------------------------------------------------------- tabs
  const pctOf = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const nb = (n: number) => fmtInt(n);
  const tabs: TabDef[] = [];
  const shortStep = (t: string) => t.replace(/\s*\(.*?\)\s*/g, ' ').trim();

  // OVERVIEW
  const overviewTiles = [
    imp.current != null && <Tile key="imp" label="Seen on Google" help={PLAIN.impressions.help} value={fmtCount(imp.current)} trend={changeText(imp, 'count')} prev={imp.previous != null ? fmtCount(imp.previous) : null} pair={[imp.previous, imp.current]} />,
    clk.current != null && <Tile key="clk" label="Visits from Google" help={PLAIN.clicks.help} value={fmtInt(clk.current)} trend={changeText(clk, 'count')} prev={clk.previous != null ? fmtInt(clk.previous) : null} pair={[clk.previous, clk.current]} />,
    hasLeads && <Tile key="enq" label="Enquiries" help="Contact form, quote requests, WhatsApp and calls from your website." value={fmtInt(enq)} trend={enqTrend} prev={enqTrend && prevEnq != null ? fmtInt(prevEnq) : null} pair={enqTrend ? [prevEnq, enq] : undefined} fallback={prev ? 'not compared' : 'first month'} />,
    posC.current != null ? <Tile key="pos" label="Avg. Google position" help={PLAIN.avg_position.help} value={posC.current.toFixed(1)} trend={changeText(posC, 'position')} prev={posC.previous != null ? posC.previous.toFixed(1) : null} pair={[posC.previous, posC.current]} />
      : visitors != null && <Tile key="vis" label="Website visitors" help={PLAIN.active_users.help} value={fmtInt(visitors)} trend={cur('active_users') ? changeText(ch('active_users'), 'count') : null} />,
  ].filter(Boolean);
  const rates = funnel.map((f, i) => (i === 0 ? '' : f.link ?? ''))
    .map((t) => t.replace(' people who saw you clicked', ' clicked').replace(' visitors contacted you', ' enquired').replace('+ visitors from other places', '+ other sources'));
  const states = r.regions.slice(0, 5);
  const stMax = Math.max(1, ...states.map((x) => x.sessions));
  const chips = scorecard.map((row) => ({ ...row, label: row.title.replace('Being seen on Google', 'Seen on Google').replace('Shown in Google AI answers', 'AI answers').replace('Place on Google', 'Position') }));
  const nextShort = plan.length ? plan.slice(0, 3).map((h) => h.text) : [
    ...(near.length ? [`Push ${nb(near.length)} page-2 search terms onto page 1`] : []),
    ...(ctrC.good === false || (imp.pct != null && clk.pct != null && imp.pct > clk.pct + 5) ? ['Rewrite page titles so more people click'] : []),
    ...(hasBl ? ['Keep building links from trusted websites'] : []),
    ...(hasLeads ? ['Make contact and WhatsApp buttons easier to find'] : []),
  ].slice(0, 3);
  const notesCount = wins.length + watch.length + overall.length + (r.info.summary ? 1 : 0);

  tabs.push({ id: 'overview', label: 'Overview', icon: '◉', content: (
    <div className="stack">
      {overviewTiles.length > 0 && <div className="tiles">{overviewTiles}</div>}
      {funnel.length > 1 && (
        <div className="card">
          <div className="ch"><b>From Google search to enquiry</b><span>{monthLabel(r.info.reportMonth)}</span></div>
          <ol className={`flow n${funnel.length}`}>
            {funnel.map((f, i) => <li key={f.label} className={`fs s${i}`}><small>{f.label}</small><b>{f.value}</b></li>)}
          </ol>
          <div className={`flow-rates n${funnel.length}`}>{rates.map((t, i) => <span key={i}>{t}</span>)}</div>
        </div>
      )}
      <div className="grid3">
        {rankSegs.length > 0 && (
          <div className="card">
            <div className="ch"><b>Search terms by Google page</b><span>{nb(ks.queries)} terms</span></div>
            <Donut segments={rankSegs.map((x) => ({ ...x, label: x.label.replace(' on Google', '').replace('Rest of page 1 ', '').replace('Further back ', '').replace(/[()]/g, '') }))} center={`${page1Share}%`} centerSub="on page 1" unit="search terms" />
            {buckets[2].queries > 0 && <Take><b>{nb(buckets[2].queries)}</b> terms on page 2 = quickest wins</Take>}
          </div>
        )}
        {enqSegs.length > 0 && (
          <div className="card">
            <div className="ch"><b>How people contacted you</b><span>{nb(enq)} enquiries</span></div>
            <Donut segments={enqSegs.map((x) => ({ ...x, label: x.label.replace(' Click', '').replace('Request ', '').replace(' Submit', '') }))} center={nb(enq)} unit="enquiries" />
            {enqTop && <Take><b>{enqTop.label}</b> brings {pctOf(enqTop.value, enq)}% of enquiries</Take>}
          </div>
        )}
        {states.length > 0 ? (
          <div className="card">
            <div className="ch"><b>Top states</b><span>visits</span></div>
            <div className="hbars">{states.map((x) => <div key={x.region}><span>{x.region}</span><s style={{ width: `${Math.max(2, (x.sessions / stMax) * 100)}%` }} /><b>{nb(x.sessions)}</b></div>)}</div>
            {states[1] && <Take><b>{states[0].region}</b> sends {+(states[0].sessions / states[1].sessions).toFixed(1)}× the next state</Take>}
          </div>
        ) : linkSegs.length > 0 && (
          <div className="card">
            <div className="ch"><b>Links built</b><span>{nb(bl.links)} links</span></div>
            <Donut segments={linkSegs} center={nb(bl.links)} unit="links" />
            <Take>From <b>{nb(bl.domains)}</b> different websites</Take>
          </div>
        )}
      </div>
      <div className="grid-2b">
        {chips.length > 0 && (
          <div className="card">
            <div className="ch"><b>Report card</b><span>vs {before}</span></div>
            <div className="chips">
              {chips.map((c) => (
                <span key={c.title} className={`sc ${c.status}`} title={c.line}>
                  {c.status === 'good' ? '✓' : c.status === 'bad' ? '!' : '•'} {c.label}
                </span>
              ))}
            </div>
            {verdict && <Take><b>{ups} of {compared.length}</b> key numbers improved · {verdict.text.toLowerCase()}</Take>}
          </div>
        )}
        {nextShort.length > 0 && (
          <div className="card">
            <div className="ch"><b>Next month</b><span>our plan</span></div>
            <ol className="next">{nextShort.map((t, i) => <li key={i} title={t}><em>{i + 1}</em><span>{shortStep(t)}</span></li>)}</ol>
          </div>
        )}
      </div>
      {notesCount > 0 && (
        <More label={`Team notes (${notesCount})`}>
          {r.info.summary && <p className="note-p">{r.info.summary}</p>}
          <div className="grid-2b">
            {wins.length > 0 && <div><div className="note-h good">✓ What went well</div><ul className="notes">{wins.map((h, i) => <li key={i}>{h.text}</li>)}</ul></div>}
            {watch.length > 0 && <div><div className="note-h bad">! Needs attention</div><ul className="notes">{watch.map((h, i) => <li key={i}>{h.text}</li>)}</ul></div>}
          </div>
          {overall.map((h, i) => <p key={i} className="note-p"><b>Overall:</b> {h.text}</p>)}
        </More>
      )}
    </div>
  ) });

  // GOOGLE
  if (hasPerf) tabs.push({ id: 'google', label: 'Google', icon: '⌕', content: (
    <div className="stack">
      {hasSearch && <><div className="gt">Google search</div><div className="tiles">{stat('impressions')}{stat('clicks')}{stat('ctr')}{stat('avg_position')}</div></>}
      {(hasAi || hasImage || hasVisitors) && (
        <div className="group-row">
          {[
            hasAi && { t: 'Google AI answers', keys: ['ai_impressions', 'ai_clicks'] },
            hasImage && { t: 'Google Images', keys: ['image_impressions', 'image_clicks', 'image_position'] },
            hasVisitors && { t: 'Your website', keys: ['active_users', 'new_users', 'engagement_sec'] },
          ].filter((g): g is { t: string; keys: string[] } => !!g).map((g) => {
            const cards = g.keys.map((k) => stat(k)).filter(Boolean);
            return (
              <div key={g.t} className="group" style={{ flexGrow: cards.length }}>
                <div className="gt">{g.t}</div>
                <div className="group-grid" style={{ gridTemplateColumns: `repeat(${cards.length}, minmax(0, 1fr))` }}>{cards}</div>
              </div>
            );
          })}
        </div>
      )}
      <div className="grid-2b">
        {changes.some((c) => c.pct != null) && (
          <div className="card">
            <div className="ch"><b>Better or worse</b><span>vs {before}</span></div>
            <ChangeChart items={changes.filter((c) => c.pct != null).map((c) => ({ label: PLAIN[c.key]?.label ?? c.label, pct: c.pct!, good: c.good, detail: `${fmtUnit(c.previous, unit(c.key))} → ${fmtUnit(c.current, unit(c.key))}` }))} />
            {(best || worst) && <Take>{best && <>Best: <b>{nameOf(best.key, best.label)}</b> {changeText(best, unit(best.key))?.text}</>}{best && worst && ' · '}{worst && <>To fix: <b>{nameOf(worst.key, worst.label)}</b></>}</Take>}
          </div>
        )}
        {pairs.length > 0 && (
          <div className="card">
            <div className="ch"><b>Before and now</b><span>biggest numbers</span></div>
            <PrevNowChart items={pairs} prevLabel="Before" curLabel="Now" />
          </div>
        )}
      </div>
      {reach.length > 1 && (
        <div className="grid-2b">
          <div className="card">
            <div className="ch"><b>Where Google showed you</b><span>times seen</span></div>
            <Bars items={reach.filter((x) => x.seen != null).map((x) => ({ label: x.label, value: x.seen!, text: fmtCount(x.seen!), color: x.color }))} />
            {reach.some((x) => x.label === 'AI answers') && <Take>AI answers are counted inside Google search too.</Take>}
          </div>
          <div className="card">
            <div className="ch"><b>Where the visits came from</b><span>clicks</span></div>
            <Bars items={reach.filter((x) => x.visits != null).map((x) => ({ label: x.label, value: x.visits!, text: fmtInt(x.visits!), color: x.color }))} />
            {r.summary.ctr?.current != null && <Take>Out of 100 people who saw you, <b>{(r.summary.ctr.current).toFixed(1)}</b> clicked.</Take>}
          </div>
        </div>
      )}
      {trend.length > 1 && (
        <div className="card">
          <div className="ch"><b>Month by month</b><span>{hist.length} report{hist.length === 1 ? '' : 's'}{prevPoint ? ' + period before' : ''}</span></div>
          {periodMismatch && <p className="muted small" style={{ margin: '0 0 8px' }}>Reports cover different numbers of days ({hist.map((h) => `${h.label}: ${h.days ?? '?'}`).join(', ')}).</p>}
          <TrendChart data={trend} />
          {histFirst.impressions != null && histLast.impressions != null && <Take>Seen on Google: <b>{fmtCount(histFirst.impressions)}</b> ({histFirst.label}) → <b>{fmtCount(histLast.impressions)}</b> ({histLast.label})</Take>}
        </div>
      )}
    </div>
  ) });

  // SEARCHES
  if (hasKw) tabs.push({ id: 'searches', label: 'Searches', icon: '✎', content: (
    <div className="stack">
      <div className="tiles">
        <Tile label="Search terms" value={nb(ks.queries)} help="Different searches (not your brand name) that showed your website." prev={prev ? nb(keywordStats(prev.keywords).queries) : null} />
        <Tile label="Visits from them" value={nb(ks.clicks)} help={`Click rate ${ks.ctr.toFixed(2)}%.`} />
        {hasKwPos ? <>
          <Tile label="On page 1" value={nb(ks.top10)} help={`${nb(ks.top3)} of them in the top 3.`} />
          <Tile label="On page 2" value={nb(near.length)} help="Positions 11–20: the quickest wins for next month." />
        </> : <>
          <Tile label="Times seen" value={fmtCount(ks.impressions)} help="How often these searches showed your website." />
          <Tile label="Click rate" value={`${ks.ctr.toFixed(2)}%`} help="Out of every 100 times seen, how many clicked." />
        </>}
      </div>
      {!hasKwPos && <div className="card"><div className="ch"><b>All search terms</b><span>{nb(r.keywords.length)} terms</span></div><KeywordTable rows={r.keywords} /></div>}
      {hasKwPos && <>
      <div className="card">
        <div className="ch"><b>Every search term on one map</b><span>hover a dot</span></div>
        <ScatterChart rows={r.keywords} />
        <Take><b>{nb(ks.top10)}</b> of {nb(ks.queries)} terms on page 1 · <b>{nb(near.length)}</b> on page 2{topNear && <> · start with “{topNear.query}”</>}</Take>
      </div>
      <div className="grid-2b">
        <div className="card">
          <div className="ch"><b>Where terms rank</b><span>terms · visits</span></div>
          <Bars items={buckets.map((b) => ({ label: b.label, value: b.queries, text: `${nb(b.queries)} · ${nb(b.clicks)}`, title: `${b.label}: ${b.queries} search terms, ${b.clicks} visits` }))} />
        </div>
        <div className="card">
          <div className="ch"><b>Biggest moves</b><span>position before → now</span></div>
          {movers ? (
            <div className="grid-2b tight">
              <div><div className="note-h good">▲ Up</div><table className="t"><tbody>{movers.up.slice(0, 6).map((x) => <tr key={x.query}><td>{x.query}</td><td className="r muted">{x.before.toFixed(1)} → {x.after.toFixed(1)}</td></tr>)}</tbody></table></div>
              <div><div className="note-h bad">▼ Down</div><table className="t"><tbody>{movers.down.slice(0, 6).map((x) => <tr key={x.query}><td>{x.query}</td><td className="r muted">{x.before.toFixed(1)} → {x.after.toFixed(1)}</td></tr>)}</tbody></table></div>
            </div>
          ) : <p className="muted small">Shown from the second month.</p>}
        </div>
      </div>
      <div className="grid-2b">
        <div className="card">
          <div className="ch"><b>Next targets</b><span>positions 8–20</span></div>
          <div className="twrap" style={{ maxHeight: 320 }}>
            <table className="t"><thead><tr><th>Search term</th><th className="r">Seen</th><th className="r">Visits</th><th className="r">Pos.</th></tr></thead>
              <tbody>{striking(r.keywords).map((x) => <tr key={x.query}><td>{x.query}</td><td className="r">{nb(x.impressions)}</td><td className="r">{x.clicks}</td><td className="r">{x.position?.toFixed(1) ?? '—'}</td></tr>)}</tbody></table>
          </div>
        </div>
        <div className="card">
          <div className="ch"><b>Seen a lot, few clicks</b><span>top 5, low click rate</span></div>
          <div className="twrap" style={{ maxHeight: 320 }}>
            <table className="t"><thead><tr><th>Search term</th><th className="r">Seen</th><th className="r">Click %</th><th className="r">Pos.</th></tr></thead>
              <tbody>{lowCtr(r.keywords).map((x) => <tr key={x.query}><td>{x.query}</td><td className="r">{nb(x.impressions)}</td><td className="r">{x.ctr.toFixed(2)}%</td><td className="r">{x.position?.toFixed(1) ?? '—'}</td></tr>)}</tbody></table>
          </div>
        </div>
      </div>
      <More label={`All ${nb(r.keywords.length)} search terms`}><KeywordTable rows={r.keywords} /></More>
      </>}
    </div>
  ) });

  // RANKINGS
  if (hasTracked) tabs.push({ id: 'rankings', label: 'Rankings', icon: '★', content: (
    <div className="stack">
      <div className="tiles">
        <Tile label="Keywords tracked" value={nb(ts.tracked)} help={`Across ${nb(ts.pages)} pages of your website.`} />
        <Tile label="On page 1" value={nb(ts.page1)} help={`${ts.page1Pct.toFixed(0)}% of the keywords we track.`} />
        <Tile label="In the top 3" value={nb(ts.top3)} help={`${nb(ts.first)} of them at number 1.`} />
        {ts.hasHistory
          ? <Tile label="Moved up / down" value={`${ts.improved} / ${ts.declined}`} help={`${ts.tracked - ts.improved - ts.declined} stayed the same.`} />
          : <Tile label="Average position" value={ts.avg == null ? '—' : ts.avg.toFixed(1)} help="Lower is better." />}
      </div>
      <div className="grid-2b">
        <div className="card">
          <div className="ch"><b>Where they rank</b><span>keywords</span></div>
          <Bars items={trackedBands(r.tracked).map((b, i) => ({ label: b.label, value: b.value, color: i <= 2 ? 'var(--blue)' : 'var(--muted-mark)' }))} />
          <Take><b>{nb(ts.page1)}</b> of {nb(ts.tracked)} on page 1 · <b>{nb(ts.top3)}</b> in the top 3</Take>
        </div>
        <div className="card">
          <div className="ch"><b>Pages with most keywords</b><span>count · avg position</span></div>
          <Bars items={Object.entries(r.tracked.reduce<Record<string, number[]>>((acc, t) => { (acc[t.targetUrl] ||= []).push(t.position ?? NaN); return acc; }, {}))
            .map(([url, ps]) => { const ok = ps.filter((p) => !Number.isNaN(p)); return { url, n: ps.length, avg: ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null }; })
            .sort((a, b) => b.n - a.n).slice(0, 8)
            .map((x) => ({ label: (x.url.replace(/^https?:\/\/[^/]+/, '').replace(/\/$/, '').split('/').pop() || 'home page').replace(/-/g, ' '), value: x.n, text: `${x.n} · ${x.avg?.toFixed(1) ?? '—'}`, title: x.url }))} />
        </div>
      </div>
      <More label={`All ${nb(r.tracked.length)} tracked keywords`}><TrackedTable rows={tracked} hasHistory={ts.hasHistory} /></More>
    </div>
  ) });

  // ENQUIRIES
  if (hasLeadSection) tabs.push({ id: 'enquiries', label: 'Enquiries', short: 'Leads', icon: '☎', content: (
    <div className="stack">
      <div className="tiles">
        {hasLeads && <Tile label="Enquiries" value={nb(enq)} help="Contact, quote, WhatsApp, call and form actions." trend={enqTrend} prev={enqTrend && prevEnq != null ? nb(prevEnq) : null} fallback={prev ? 'not compared' : undefined} />}
        {visitorKpis.map((k) => (
          <Tile key={k} label={BEHAVIOUR_METRICS.find((x) => x.key === k)!.label} value={fmtUnit(beh(k), behUnit(k))}
            help={k === 'unique_users' && beh('new_user_sessions_pct') != null ? `${beh('new_user_sessions_pct')}% of visits were from new people.` : k === 'sessions' ? 'Total visits recorded.' : k === 'pages_per_session' ? 'Pages a visitor looks at on average.' : k === 'active_time_sec' ? 'Average active time per visit.' : undefined} />
        ))}
      </div>
      <div className="grid-2b">
        {hasLeads && (
          <div className="card">
            <div className="ch"><b>How people contacted you</b><span>visits with the action</span></div>
            <Bars items={r.leads.filter((l) => l.sessions != null).sort((a, b) => (b.sessions ?? 0) - (a.sessions ?? 0)).map((l) => ({ label: l.event, value: l.sessions!, color: isEnquiry(l) ? 'var(--blue)' : 'var(--muted-mark)' }))} />
            {leadTop && <Take><b>{leadTop.event}</b> is the top way to reach you · grey = not an enquiry</Take>}
          </div>
        )}
        {r.regions.length > 0 && (
          <div className="card">
            <div className="ch"><b>Where visitors came from</b><span>visits by state</span></div>
            <Bars items={r.regions.map((x) => ({ label: x.region, value: x.sessions }))} />
          </div>
        )}
        {frustration.length > 0 && (
          <div className="card">
            <div className="ch"><b>Visitor experience</b><span>lower is better</span></div>
            <Bars max={Math.max(20, ...frustration.map((k) => beh(k) ?? 0))}
              items={frustration.map((k) => ({ label: BEHAVIOUR_METRICS.find((x) => x.key === k)!.label, value: beh(k)!, text: `${beh(k)}%`, color: beh(k)! >= 5 ? 'var(--warn)' : 'var(--good-mark)' }))} />
          </div>
        )}
        {r.topPages.length > 0 && (
          <div className="card">
            <div className="ch"><b>Most visited pages</b><span>Google Analytics</span></div>
            <div className="twrap" style={{ maxHeight: 300 }}>
              <table className="t"><thead><tr><th>Page</th><th className="r">Views</th><th className="r">Visitors</th></tr></thead>
                <tbody>{r.topPages.map((p) => <tr key={p.page}><td>{p.page}</td><td className="r">{fmtCount(p.views)}</td><td className="r">{fmtCount(p.activeUsers)}</td></tr>)}</tbody></table>
            </div>
          </div>
        )}
      </div>
    </div>
  ) });

  // LINKS
  if (hasBl) tabs.push({ id: 'links', label: 'Links built', short: 'Links', icon: '⛓', content: (
    <div className="stack">
      <div className="tiles">
        <Tile label="Links this month" value={nb(bl.links)} help="New links to your website from other websites." prev={prev ? nb(prev.backlinks.length) : null} />
        <Tile label="Different websites" value={nb(bl.domains)} help="Links from many different websites count more." />
        <Tile label="Total so far" value={nb(months.slice(0, curIdx + 1).reduce((a, x) => a + x.backlinks.length, 0))} help={`Since ${monthLabel(months[0].info.reportMonth)}.`} />
      </div>
      <div className="grid-2b">
        <div className="card">
          <div className="ch"><b>Links by type</b><span>{nb(bl.links)} links</span></div>
          <Donut segments={linkSegs} center={nb(bl.links)} unit="links" />
          {bl.byType[0] && <Take>Most were <b>{bl.byType[0].label.toLowerCase()}</b> links</Take>}
        </div>
        <More label={`All ${nb(r.backlinks.length)} links`}><BacklinkTable rows={r.backlinks} /></More>
      </div>
    </div>
  ) });

  // tables with no special section go into the tab they fit; a tab is added when the file has only such tables for it
  const EXTRA_TABS: { id: string; label: string; short?: string; icon: string }[] = [
    { id: 'overview', label: 'Overview', icon: '◉' }, { id: 'google', label: 'Google', icon: '⌕' }, { id: 'searches', label: 'Searches', icon: '✎' },
    { id: 'rankings', label: 'Rankings', icon: '★' }, { id: 'enquiries', label: 'Enquiries', short: 'Leads', icon: '☎' }, { id: 'links', label: 'Links built', short: 'Links', icon: '⛓' },
  ];
  const extras = r.extras ?? [];
  EXTRA_TABS.forEach((def, order) => {
    const items = extras.filter((x) => x.tab === def.id);
    if (!items.length) return;
    const tab = tabs.find((t) => t.id === def.id);
    const block = <div className="stack extra-block"><ExtraTables items={items} /></div>;
    if (tab) { tab.content = <>{tab.content}{block}</>; return; }
    const at = tabs.findIndex((t) => EXTRA_TABS.findIndex((d) => d.id === t.id) > order);
    tabs.splice(at < 0 ? tabs.length : at, 0, { ...def, content: block });
  });

  // SCREENSHOTS (GSC, GA, Clarity) from the Excel file
  const monthAssets = assets.filter((x) => x.month === r.info.reportMonth);
  const shots = monthAssets.filter((x) => x.kind === 'image' || x.kind === 'upload');
  const fileUrl = (id: string) => `${fileBase}/${id}`;
  const shown = SHOT_GROUPS.map((g) => ({ id: g.id, label: g.label, note: g.note, items: shots.filter((x) => x.source === g.id).map((x) => ({ id: x.id, url: fileUrl(x.id), title: x.title })) }));
  if (shown.some((g) => g.items.length)) {
    tabs.push({ id: 'screens', label: 'GSC, GA & Clarity', short: 'Screens', icon: '▣', content: <ShotGallery groups={shown} /> });
  }
  const site = client.website ? client.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : undefined;
  const period = [monthLabel(r.info.reportMonth), r.info.periodStart && r.info.periodEnd ? `${fmtDate(r.info.periodStart)} – ${fmtDate(r.info.periodEnd)}` : null, `vs ${before}`].filter(Boolean).join(' · ');
  return (
    <Suspense>
      {/* set night mode before the page paints, so it does not flash white */}
      <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('report-theme')==='dark')document.documentElement.dataset.theme='dark'}catch(e){}" }} />
      <DashboardShell brand={client.name} sub={site} logoUrl={client.logoUrl} agency={r.info.preparedBy || AGENCY} period={period}
        months={[...months].reverse().map((x) => ({ value: x.info.reportMonth, label: monthLabel(x.info.reportMonth) }))} current={r.info.reportMonth}
        onMonthChange={onMonthChange} tabs={tabs} banner={banner} />
    </Suspense>
  );
}
