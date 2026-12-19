import { Suspense } from 'react';
import { BEHAVIOUR_METRICS, SUMMARY_METRICS, type Client, type MonthlyReport } from '@/lib/types';
import {
  backlinkStats, enquiries, isEnquiry, fmtCount, fmtDate, fmtInt, fmtPct, fmtUnit, history, keywordMovers, keywordStats,
  lowCtr, monthLabel, positionBuckets, striking, summaryChanges, trackedBands, trackedStats, trackedWithChange, type Change,
} from '@/lib/analytics';
import { Bars, Card, SegmentBar, type Segment } from '@/components/ui';
import { BacklinkTable, KeywordTable, MonthPicker, PresentButton, PrintButton, StickyNav, TrackedTable, TrendChart } from '@/components/interactive';
import { ChangeChart, PrevNowChart, ScatterChart } from '@/components/charts';
import { AGENCY } from '@/lib/agency';


/** Plain-language names and one-line explanations, so a client needs no SEO vocabulary. */
const PLAIN: Record<string, { label: string; help: string }> = {
  impressions: { label: 'Seen on Google', help: 'Times your website appeared in Google search results.' },
  clicks: { label: 'Visits from Google', help: 'Times someone clicked from Google to your website.' },
  ctr: { label: 'Click rate', help: 'Out of every 100 people who saw you on Google, how many clicked.' },
  avg_position: { label: 'Average Google position', help: '1 is the top of page 1. A lower number is better.' },
  ai_impressions: { label: 'Seen in Google AI answers', help: 'Times your site was shown inside Google’s AI Overview answers.' },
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

function changeText(c: Change, unit: string): { text: string; good: boolean | null } | null {
  if (c.abs == null || c.previous == null) return null;
  if (c.abs === 0) return { text: 'no change', good: null };
  if (unit === 'position') return { text: `${c.abs < 0 ? 'up' : 'down'} ${Math.abs(c.abs).toFixed(1)} places`, good: c.good };
  if (unit === 'percent') return { text: `${c.abs > 0 ? '+' : '−'}${+Math.abs(c.abs).toFixed(2)} pts`, good: c.good };
  if (c.pct == null) return null;
  return { text: fmtPct(c.pct), good: c.good };
}

function Trend({ t }: { t: { text: string; good: boolean | null } | null }) {
  if (!t) return null;
  const cls = t.good == null ? 'flat' : t.good ? 'good' : 'bad';
  return <span className={`chip ${cls}`}>{t.good == null ? '' : t.good ? '▲' : '▼'} {t.text}</span>;
}

function Stat({ label, value, help, trend, prev, big = false }: { label: string; value: string; help?: string; trend?: { text: string; good: boolean | null } | null; prev?: string | null; big?: boolean }) {
  return (
    <div className={`card stat${big ? ' stat-big' : ''}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {(trend || prev) && (
        <div className="stat-foot"><Trend t={trend ?? null} />{prev && <span>was {prev}</span>}</div>
      )}
      {help && <div className="stat-help">{help}</div>}
    </div>
  );
}

function SectionHead({ title, lead, icon }: { title: string; lead: string; icon: string }) {
  return (
    <div className="section-head">
      <h2><span className="sec-icon" aria-hidden>{icon}</span>{title}</h2>
      <p>{lead}</p>
    </div>
  );
}

/** One plain sentence under a chart that says what it shows, for clients and for presenting. */
function Insight({ children }: { children: React.ReactNode }) {
  return <p className="insight"><span className="insight-tag">What this means</span>{children}</p>;
}

function More({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="card more-box">
      <summary>{label}</summary>
      <div style={{ marginTop: 14 }}>{children}</div>
    </details>
  );
}

export function ReportView({ client, months, m, banner, onMonthChange }: { client: Client; months: MonthlyReport[]; m?: string; banner?: React.ReactNode; onMonthChange?: (month: string) => void }) {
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
  const stat = (k: string, big = false) => {
    const c = ch(k);
    if (c.current == null) return null;
    const u = unit(k);
    return <Stat key={k} big={big} label={PLAIN[k]?.label ?? c.label} help={PLAIN[k]?.help} value={fmtUnit(c.current, u)} trend={changeText(c, u)} prev={c.previous != null ? fmtUnit(c.previous, u) : null} />;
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
  const near = r.keywords.filter((k) => k.position > 10 && k.position <= 20);
  const nearSeen = near.reduce((a, k) => a + k.impressions, 0);
  const topNear = [...near].sort((a, b) => b.impressions - a.impressions)[0];
  const page1Share = ks.queries ? Math.round((ks.top10 / ks.queries) * 100) : 0;
  const page1Clicks = buckets.slice(0, 2).reduce((a, b) => a + b.clicks, 0);
  const page1ClickShare = ks.clicks ? Math.round((page1Clicks / ks.clicks) * 100) : 0;
  const leadTop = [...r.leads].filter((l) => isEnquiry(l) && l.sessions != null).sort((a, b) => (b.sessions ?? 0) - (a.sessions ?? 0))[0];
  const histFirst = hist[0], histLast = hist[hist.length - 1];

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
  const rankSegs: Segment[] = hasKw ? [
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

  const nav: [boolean, string, string][] = [
    [true, 'summary', 'Summary'], [!!(r.info.summary || wins.length || watch.length || overall.length), 'team', 'Team notes'], [hasPerf, 'performance', 'Google'], [hist.length > 1, 'trend', 'Month by month'],
    [hasKw, 'keywords', 'Searches'], [hasTracked, 'tracked', 'Rankings'], [hasLeadSection, 'leads', 'Enquiries'],
    [hasBl, 'backlinks', 'Links built'], [true, 'glossary', 'Words explained'],
  ];

  return (
    <div className="report" id="top">
      {banner}
      <header className="topbar">
        <div className="topbar-inner">
          <div>
            <div className="agency">{AGENCY} · SEO report</div>
            <div className="client-name">
              {client.logoUrl && /^https:\/\//.test(client.logoUrl) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={client.logoUrl} alt="" className="client-logo" />
              )}
              {client.name}
            </div>
            <div className="client-meta">
              <b>{monthLabel(r.info.reportMonth)}</b>
              {r.info.periodStart && r.info.periodEnd && <> · {fmtDate(r.info.periodStart)} – {fmtDate(r.info.periodEnd)}</>}
              {days ? <> · last {days} days, compared with {before}</> : null}
              {client.website && <> · <a href={client.website} target="_blank" rel="noopener noreferrer">{client.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a></>}
            </div>
          </div>
          <div className="top-actions">
            <Suspense>
              <MonthPicker onChange={onMonthChange} current={r.info.reportMonth} months={[...months].reverse().map((x) => ({ value: x.info.reportMonth, label: monthLabel(x.info.reportMonth) }))} />
            </Suspense>
            <PresentButton />
            <PrintButton />
          </div>
        </div>
      </header>

      <StickyNav title={`${client.name} · ${monthLabel(r.info.reportMonth, true)}`} items={nav.filter(([show]) => show).map(([, id, label]) => ({ id, label }))} />

      <main className="page">
        {/* THE STORY: one screen a business owner understands */}
        <section className="section story" id="summary">
          <div className="story-head">
            <div className="story-kicker">{monthLabel(r.info.reportMonth)} · compared with {before}</div>
            <h2 className="story-title">{verdict ? verdict.text : `${monthLabel(r.info.reportMonth)} in short`}</h2>
            {storyLine && <p className="story-line">{storyLine}</p>}
          </div>

          {funnel.length > 1 && (
            <div className="card funnel-card">
              <div className="card-head"><div><h3>From a Google search to an enquiry</h3><p>How people moved from seeing you on Google to contacting you this month.</p></div></div>
              <ol className="funnel">
                {funnel.map((f, i) => (
                  <li key={f.label} className={`funnel-step s${i}`}>
                    <div className="funnel-bar">
                      <span className="funnel-icon" aria-hidden>{f.icon}</span>
                      <span className="funnel-num">{f.value}</span>
                      <span className="funnel-label">{f.label}</span>
                      {f.trend && <span className={`funnel-trend ${f.trend.good == null ? 'flat' : f.trend.good ? 'good' : 'bad'}`}>{f.trend.good == null ? '' : f.trend.good ? '▲ ' : '▼ '}{f.trend.text}</span>}
                    </div>
                    <div className="funnel-help">{f.help}</div>
                    {i > 0 && f.link && <div className="funnel-link">{f.link}</div>}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {(rankSegs.length > 0 || enqSegs.length > 0 || placeSegs.length > 0 || linkSegs.length > 0) && (
            <div className="pic-grid">
              {rankSegs.length > 0 && (
                <Card title="Where your search terms rank" sub="All the searches that showed your website, by their place on Google.">
                  <div className="pic-big">{page1Share}%<small>on page 1 of Google</small></div>
                  <SegmentBar segments={rankSegs} unit="search terms" />
                  <Insight>Page 1 search terms bring <b>{page1ClickShare}%</b> of the visits. The <b>{fmtInt(buckets[2].queries)}</b> on page 2 are the next ones to push up.</Insight>
                </Card>
              )}
              {enqSegs.length > 0 && (
                <Card title="How people contacted you" sub="Each enquiry by the way the visitor reached out.">
                  <div className="pic-big">{fmtInt(enq)}<small>enquiries</small></div>
                  <SegmentBar segments={enqSegs} unit="enquiries" />
                  {enqTop && <Insight><b>{enqTop.label}</b> brought the most enquiries ({pct0(enqTop.value, enq)}%).</Insight>}
                </Card>
              )}
              {placeSegs.length > 0 ? (
                <Card title="Where visitors came from" sub="Visits from the top states in this report.">
                  <div className="pic-big">{placeSegs[0].label}<small>sent the most visitors</small></div>
                  <SegmentBar segments={placeSegs} unit="visits" />
                  <Insight>Your top {Math.min(5, r.regions.length)} states sent <b>{fmtInt(placeSegs.reduce((a, x) => a + (x.label === 'Other' ? 0 : x.value), 0))}</b> visits; <b>{placeSegs[0].label}</b> alone sent {fmtInt(placeSegs[0].value)}.</Insight>
                </Card>
              ) : linkSegs.length > 0 && (
                <Card title="Links we built for you" sub="New links from other websites, by type.">
                  <div className="pic-big">{fmtInt(bl.links)}<small>new links</small></div>
                  <SegmentBar segments={linkSegs} unit="links" />
                  <Insight>From <b>{fmtInt(bl.domains)}</b> different websites. Links like these help Google trust your site.</Insight>
                </Card>
              )}
            </div>
          )}

          <div className="story-grid">
            {scorecard.length > 0 && (
              <div className="card">
                <div className="card-head"><div><h3>Report card</h3><p>Each area compared with {before}.</p></div></div>
                <ul className="scorecard">
                  {scorecard.map((row) => (
                    <li key={row.title}>
                      <span className="sc-icon" aria-hidden>{row.icon}</span>
                      <div className="sc-body"><b>{row.title}</b><span>{row.line}</span></div>
                      <span className={`sc-pill ${row.status}`}>{row.status === 'good' ? '✓ Going well' : row.status === 'bad' ? '! Needs work' : row.status === 'na' ? '• Not compared' : '• Steady'}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {nextSteps.length > 0 && (
              <div className="card next-card">
                <div className="card-head"><div><h3>What we will do next</h3><p>Our plan for the coming month.</p></div></div>
                <ol className="next-list">{nextSteps.map((t, i) => <li key={i}><span className="next-n">{i + 1}</span><span>{t}</span></li>)}</ol>
              </div>
            )}
          </div>
        </section>

        {/* TEAM NOTES */}
        {(r.info.summary || wins.length > 0 || watch.length > 0 || overall.length > 0) && (
          <section className="section" id="team">
            <SectionHead icon="📝" title="What our team says" lead="The notes our SEO team wrote for this month." />
            {r.info.summary && <p className="lead-text">{r.info.summary}</p>}
            <div className="glance-grid">
              {wins.length > 0 && (
                <div className="card list-card good">
                  <h3><span className="dot good">✓</span>What went well</h3>
                  <ul>{wins.map((h, i) => <li key={i}>{h.text}</li>)}</ul>
                </div>
              )}
              {watch.length > 0 && (
                <div className="card list-card warn">
                  <h3><span className="dot warn">!</span>Needs attention</h3>
                  <ul>{watch.map((h, i) => <li key={i}>{h.text}</li>)}</ul>
                </div>
              )}
            </div>
            {overall.length > 0 && (
              <div className="card overall">
                <b>Overall</b>
                {overall.map((h, i) => <p key={i}>{h.text}</p>)}
              </div>
            )}
          </section>
        )}

        {/* GOOGLE */}
        {hasPerf && (
          <section className="section" id="performance">
            <SectionHead icon="🔎" title="How people find you on Google" lead={`Each number is compared with ${before}. Green means better, red means worse.`} />
            {hasSearch && (<><div className="group-title">Google search</div>
              <div className="grid grid-fit">{stat('impressions')}{stat('clicks')}{stat('ctr')}{stat('avg_position')}</div></>)}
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
                      <div className="group-title">{g.t}</div>
                      <div className="group-grid" style={{ gridTemplateColumns: `repeat(${cards.length}, minmax(0, 1fr))` }}>{cards}</div>
                    </div>
                  );
                })}
              </div>
            )}
            {(changes.some((c) => c.pct != null) || pairs.length > 0) && (
              <div className="grid-2">
                {changes.some((c) => c.pct != null) && (
                  <Card title="Better or worse than before" sub="Change for each number. Green is better, red is worse. For position, moving down the list counts as worse.">
                    <ChangeChart items={changes.filter((c) => c.pct != null).map((c) => ({
                      label: PLAIN[c.key]?.label ?? c.label, pct: c.pct!, good: c.good,
                      detail: `${fmtUnit(c.previous, unit(c.key))} → ${fmtUnit(c.current, unit(c.key))}`,
                    }))} />
                  </Card>
                )}
                {pairs.length > 0 && (
                  <Card title="Before and now, side by side" sub="The biggest Google numbers for the previous period and this one.">
                    <PrevNowChart items={pairs} prevLabel="Before" curLabel="Now" />
                  </Card>
                )}
              </div>
            )}
            {changeInsight && <Insight>{changeInsight}</Insight>}
            {pairInsight && <Insight>{pairInsight}</Insight>}
          </section>
        )}

        {/* TREND */}
        {hist.length > 1 && (
          <section className="section" id="trend">
            <SectionHead icon="📈" title="Month by month" lead="How the main numbers moved across every report so far. Hover a point to see the exact value." />
            {periodMismatch && (
              <div className="notice">These reports cover different numbers of days ({hist.map((h) => `${h.label}: ${h.days ?? '?'} days`).join(', ')}), so a shorter report can show smaller totals.</div>
            )}
            <Card><TrendChart data={hist} /></Card>
            {histFirst.impressions != null && histLast.impressions != null && (
              <Insight>From {histFirst.label} to {histLast.label}, times seen on Google went from <b>{fmtCount(histFirst.impressions)}</b> to <b>{fmtCount(histLast.impressions)}</b>
                {histFirst.clicks != null && histLast.clicks != null && <> and visits from Google from <b>{fmtInt(histFirst.clicks)}</b> to <b>{fmtInt(histLast.clicks)}</b></>}.</Insight>
            )}
          </section>
        )}

        {/* SEARCHES */}
        {hasKw && (
          <section className="section" id="keywords">
            <SectionHead icon="💬" title="What people search to find you" lead={`Search terms (not including your brand name) that showed ${client.name} on Google. Google hides very rare searches, so these add up to less than the total.`} />
            <div className="grid">
              <Stat label="Search terms" value={fmtInt(ks.queries)} help="Different searches that showed your website." prev={prev ? fmtInt(keywordStats(prev.keywords).queries) : null} />
              <Stat label="Visits from them" value={fmtInt(ks.clicks)} help={`Click rate ${ks.ctr.toFixed(2)}%.`} />
              <Stat label="In the top 3 on Google" value={fmtInt(ks.top3)} help={`${fmtInt(ks.top10)} are on page 1 (top 10).`} />
              <Stat label="Almost on page 1" value={fmtInt(ks.striking)} help="Positions 8–20: the quickest wins for next month." />
            </div>
            <Card title="Every search term on one map" sub="Each dot is one search term. Further left = higher on Google, higher up = seen more often, bigger dot = more visits. Hover a dot for details. The shaded band (positions 8–20) holds the quickest wins.">
              <ScatterChart rows={r.keywords} />
            </Card>
            <Insight>
              <b>{fmtInt(ks.top10)}</b> of {fmtInt(ks.queries)} search terms ({page1Share}%) are already on page 1 of Google and bring <b>{page1ClickShare}%</b> of these visits.
              {near.length > 0 && <> Another <b>{fmtInt(near.length)}</b> terms are on page 2 (positions 11–20) and were seen <b>{fmtCount(nearSeen)}</b> times: moving them up is the quickest way to more visits{topNear && <>, starting with “{topNear.query}” (seen {fmtInt(topNear.impressions)} times, position {topNear.position.toFixed(1)})</>}.</>}
            </Insight>
            <div className="grid-2">
              <Card title="Where your search terms rank" sub="How many search terms sit at each position on Google.">
                <Bars items={buckets.map((b) => ({ label: b.label, value: b.queries, text: `${fmtInt(b.queries)} · ${fmtInt(b.clicks)} visits`, title: `${b.label}: ${b.queries} search terms, ${b.clicks} visits` }))} />
              </Card>
              {movers ? (
                <Card title="Biggest moves since last month" sub="Search terms with 50+ appearances. Position shown as before → now.">
                  <div className="grid-2" style={{ gap: 18 }}>
                    <div>
                      <div className="small good-text" style={{ fontWeight: 650, marginBottom: 6 }}>▲ Moved up</div>
                      <table className="t"><tbody>{movers.up.slice(0, 7).map((x) => <tr key={x.query}><td>{x.query}</td><td className="r muted">{x.before.toFixed(1)} → {x.after.toFixed(1)}</td></tr>)}</tbody></table>
                    </div>
                    <div>
                      <div className="small bad-text" style={{ fontWeight: 650, marginBottom: 6 }}>▼ Moved down</div>
                      <table className="t"><tbody>{movers.down.slice(0, 7).map((x) => <tr key={x.query}><td>{x.query}</td><td className="r muted">{x.before.toFixed(1)} → {x.after.toFixed(1)}</td></tr>)}</tbody></table>
                    </div>
                  </div>
                </Card>
              ) : (
                <Card title="Biggest moves" sub="Shown from the second month onwards."><p className="muted small">No earlier month to compare with yet.</p></Card>
              )}
            </div>
            <div className="grid-2">
              <Card title="Next targets: almost on page 1" sub="Searches at positions 8–20, most seen first. Small improvements here bring new visits.">
                <div className="twrap" style={{ maxHeight: 340 }}>
                  <table className="t"><thead><tr><th>Search term</th><th className="r">Seen</th><th className="r">Visits</th><th className="r">Position</th></tr></thead>
                    <tbody>{striking(r.keywords).map((x) => <tr key={x.query}><td>{x.query}</td><td className="r">{fmtInt(x.impressions)}</td><td className="r">{x.clicks}</td><td className="r">{x.position.toFixed(1)}</td></tr>)}</tbody></table>
                </div>
              </Card>
              <Card title="Seen a lot, rarely clicked" sub="You rank in the top 5 but few people click. Better page titles can win these visits.">
                <div className="twrap" style={{ maxHeight: 340 }}>
                  <table className="t"><thead><tr><th>Search term</th><th className="r">Seen</th><th className="r">Click rate</th><th className="r">Position</th></tr></thead>
                    <tbody>{lowCtr(r.keywords).map((x) => <tr key={x.query}><td>{x.query}</td><td className="r">{fmtInt(x.impressions)}</td><td className="r">{x.ctr.toFixed(2)}%</td><td className="r">{x.position.toFixed(1)}</td></tr>)}</tbody></table>
                </div>
              </Card>
            </div>
            <More label={`See all ${fmtInt(r.keywords.length)} search terms`}><KeywordTable rows={r.keywords} /></More>
          </section>
        )}

        {/* RANKINGS */}
        {hasTracked && (
          <section className="section" id="tracked">
            <SectionHead icon="🏆" title="Your most important keywords" lead="The keywords we track for your business, and where each one appears on Google. Position 1 is the very top; positions 1–10 are page 1." />
            <div className="grid">
              <Stat label="Keywords tracked" value={fmtInt(ts.tracked)} help={`Across ${fmtInt(ts.pages)} pages of your website.`} />
              <Stat label="On page 1 of Google" value={fmtInt(ts.page1)} help={`${ts.page1Pct.toFixed(0)}% of the keywords we track.`} />
              <Stat label="In the top 3" value={fmtInt(ts.top3)} help={`${fmtInt(ts.first)} of them at number 1.`} />
              {ts.hasHistory
                ? <Stat label="Moved since last month" value={`${ts.improved} ▲  ${ts.declined} ▼`} help={`${ts.tracked - ts.improved - ts.declined} stayed the same.`} />
                : <Stat label="Average position" value={ts.avg == null ? '—' : ts.avg.toFixed(1)} help="Lower is better." />}
            </div>
            <Insight><b>{fmtInt(ts.page1)}</b> of the {fmtInt(ts.tracked)} keywords we track for you are on page 1 of Google, and <b>{fmtInt(ts.top3)}</b> are in the top 3, where most clicks happen.</Insight>
            {ts.hasHistory && ts.tracked - ts.improved - ts.declined > ts.tracked * 0.9 && (
              <div className="notice">Almost every tracked keyword has the same position as last month.</div>
            )}
            <div className="grid-2">
              <Card title="Where your important keywords rank">
                <Bars items={trackedBands(r.tracked).map((b, i) => ({ label: b.label, value: b.value, color: i <= 2 ? 'var(--brand-2)' : 'var(--chart-muted)' }))} />
              </Card>
              <Card title="Pages with the most keywords" sub="The number after “avg” is the page’s average position.">
                <Bars items={Object.entries(r.tracked.reduce<Record<string, number[]>>((acc, t) => { (acc[t.targetUrl] ||= []).push(t.position ?? NaN); return acc; }, {}))
                  .map(([url, ps]) => { const ok = ps.filter((p) => !Number.isNaN(p)); return { url, n: ps.length, avg: ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null }; })
                  .sort((a, b) => b.n - a.n).slice(0, 8)
                  .map((x) => ({ label: (x.url.replace(/^https?:\/\/[^/]+/, '').replace(/\/$/, '').split('/').pop() || 'home page').replace(/-/g, ' '), value: x.n, text: `${x.n} · avg ${x.avg?.toFixed(1) ?? '—'}`, title: x.url }))} />
              </Card>
            </div>
            <More label={`See all ${fmtInt(r.tracked.length)} tracked keywords`}><TrackedTable rows={tracked} hasHistory={ts.hasHistory} /></More>
          </section>
        )}

        {/* ENQUIRIES */}
        {hasLeadSection && (
          <section className="section" id="leads">
            <SectionHead icon="📞" title="Enquiries & visitors" lead="What visitors did on your website, from Microsoft Clarity and Google Analytics." />
            {hasLeads && leadTop && (
              <Insight>Your website brought <b>{fmtInt(enq)} enquiries</b>. The most used way to reach you was <b>{leadTop.event}</b> ({fmtInt(leadTop.sessions)}){r.regions[0] && <>, and most visitors came from <b>{r.regions[0].region}</b></>}.</Insight>
            )}
            <div className="grid">
              {hasLeads && <Stat label="Enquiries" value={fmtInt(enq)} help="Contact, quote, WhatsApp, call and form actions." trend={enqTrend} prev={prevEnq != null ? `${fmtInt(prevEnq)}${sameLength ? '' : ` (${prev?.info.periodDays ?? '?'} days)`}` : null} />}
              {visitorKpis.map((k) => (
                <Stat key={k} label={BEHAVIOUR_METRICS.find((x) => x.key === k)!.label} value={fmtUnit(beh(k), behUnit(k))}
                  help={k === 'unique_users' && beh('new_user_sessions_pct') != null ? `${beh('new_user_sessions_pct')}% of visits were from new people.` : k === 'sessions' ? 'Total visits recorded.' : k === 'pages_per_session' ? 'Pages a visitor looks at on average.' : k === 'active_time_sec' ? 'Average active time per visit.' : undefined} />
              ))}
            </div>
            <div className="grid-2">
              {hasLeads && (
                <Card title="How people contacted you" sub="Visits in which each action happened. Grey actions are not counted as enquiries.">
                  <Bars items={r.leads.filter((l) => l.sessions != null).sort((a, b) => (b.sessions ?? 0) - (a.sessions ?? 0))
                    .map((l) => ({ label: l.event, value: l.sessions!, color: isEnquiry(l) ? 'var(--brand-2)' : 'var(--chart-muted)' }))} />
                </Card>
              )}
              {r.regions.length > 0 && (
                <Card title="Where visitors came from" sub="Visits by state.">
                  <Bars items={r.regions.map((x) => ({ label: x.region, value: x.sessions }))} />
                </Card>
              )}
              {frustration.length > 0 && (
                <Card title="Visitor experience" sub="Share of visits with a frustration signal. Lower is better.">
                  <Bars max={Math.max(20, ...frustration.map((k) => beh(k) ?? 0))}
                    items={frustration.map((k) => ({ label: BEHAVIOUR_METRICS.find((x) => x.key === k)!.label, value: beh(k)!, text: `${beh(k)}%`, color: beh(k)! >= 5 ? 'var(--warn)' : 'var(--good)' }))} />
                </Card>
              )}
              {r.topPages.length > 0 && (
                <Card title="Most visited pages" sub="Google Analytics.">
                  <div className="twrap" style={{ maxHeight: 320 }}>
                    <table className="t"><thead><tr><th>Page</th><th className="r">Views</th><th className="r">Visitors</th></tr></thead>
                      <tbody>{r.topPages.map((p) => <tr key={p.page}><td>{p.page}</td><td className="r">{fmtCount(p.views)}</td><td className="r">{fmtCount(p.activeUsers)}</td></tr>)}</tbody></table>
                  </div>
                </Card>
              )}
            </div>
          </section>
        )}

        {/* BACKLINKS */}
        {hasBl && (
          <section className="section" id="backlinks">
            <SectionHead icon="🔗" title="Links we built for you" lead="Other websites that now link to you. Links like these help Google trust your website and rank it higher." />
            <div className="grid">
              <Stat label="Links built this month" value={fmtInt(bl.links)} prev={prev ? fmtInt(prev.backlinks.length) : null} />
              <Stat label="Different websites" value={fmtInt(bl.domains)} help="Links from many different websites count more than many links from one." />
              <Stat label="Total so far" value={fmtInt(months.slice(0, curIdx + 1).reduce((s, x) => s + x.backlinks.length, 0))} help={`Since ${monthLabel(months[0].info.reportMonth)}.`} />
            </div>
            {bl.byType[0] && <Insight>We built <b>{fmtInt(bl.links)} links</b> from <b>{fmtInt(bl.domains)} websites</b> this month. Most were <b>{bl.byType[0].label.toLowerCase()}</b> links ({fmtInt(bl.byType[0].value)}).</Insight>}
            <div className="grid-2">
              <Card title="Links by type"><Bars items={bl.byType} /></Card>
              <More label={`See all ${fmtInt(r.backlinks.length)} links`}><BacklinkTable rows={r.backlinks} /></More>
            </div>
          </section>
        )}

        {/* GLOSSARY */}
        <section className="section" id="glossary">
          <SectionHead icon="📖" title="Words explained" lead="Short meanings of the terms in this report." />
          <div className="card glossary">
            <dl>
              <div><dt>Seen on Google (impressions)</dt><dd>Each time your website shows up in someone’s Google results, even if they don’t click.</dd></div>
              <div><dt>Visits from Google (clicks)</dt><dd>Each time someone clicks your website in Google.</dd></div>
              <div><dt>Click rate (CTR)</dt><dd>Visits ÷ times seen. 1% means 1 in 100 people who saw you clicked.</dd></div>
              <div><dt>Position</dt><dd>Your place in Google’s list. 1–10 is page 1, 11–20 is page 2. Lower is better.</dd></div>
              <div><dt>Google AI answers (AI Overview)</dt><dd>The AI-written summary Google shows at the top of some searches, with links to sources.</dd></div>
              <div><dt>Search terms (keywords)</dt><dd>The words people typed into Google before seeing your website.</dd></div>
              <div><dt>Enquiries</dt><dd>Visitors who used your contact form, asked for a quote, or tapped WhatsApp or call.</dd></div>
              <div><dt>Links (backlinks)</dt><dd>Links to your website from other websites. Google treats them like recommendations.</dd></div>
            </dl>
          </div>
        </section>
      </main>

      <footer className="footer">
        <span>Prepared by {r.info.preparedBy || AGENCY} for {client.name}</span>
        <span>{monthLabel(r.info.reportMonth)} report</span>
      </footer>
    </div>
  );
}
