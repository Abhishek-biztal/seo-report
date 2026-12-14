import { Suspense } from 'react';
import { BEHAVIOUR_METRICS, SUMMARY_METRICS, type Client, type MonthlyReport } from '@/lib/types';
import {
  backlinkStats, enquiries, fmtCount, fmtDate, fmtInt, fmtPct, fmtUnit, history, keywordMovers, keywordStats,
  lowCtr, monthLabel, positionBuckets, striking, summaryChanges, trackedBands, trackedStats, trackedWithChange,
} from '@/lib/analytics';
import { Bars, Card, ChangeChip, Kpi } from '@/components/ui';
import { BacklinkTable, KeywordTable, MonthPicker, PrintButton, TrackedTable, TrendChart } from '@/components/interactive';

const AGENCY = process.env.NEXT_PUBLIC_AGENCY_NAME ?? 'biztalbox';

export function ReportView({ client, months, m, banner, onMonthChange }: { client: Client; months: MonthlyReport[]; m?: string; banner?: React.ReactNode; onMonthChange?: (month: string) => void }) {
  const idx = Math.max(0, months.findIndex((r) => r.info.reportMonth === m));
  const curIdx = m && months.some((r) => r.info.reportMonth === m) ? idx : months.length - 1;
  const r = months[curIdx];
  const prev = curIdx > 0 ? months[curIdx - 1] : undefined;

  const changes = summaryChanges(r);
  const ch = (k: string) => changes.find((c) => c.key === k)!;
  const unit = (k: string) => SUMMARY_METRICS.find((x) => x.key === k)!.unit;
  const kpi = (k: string, label?: string) => {
    const c = ch(k);
    if (c.current == null) return null;
    const u = unit(k);
    const chipText = c.abs == null ? undefined : u === 'position' ? `${c.abs > 0 ? '+' : c.abs < 0 ? '−' : ''}${Math.abs(c.abs).toFixed(1)}` : u === 'percent' ? `${c.abs > 0 ? '+' : c.abs < 0 ? '−' : ''}${+Math.abs(c.abs).toFixed(2)} pts` : undefined;
    return <Kpi key={k} label={label ?? c.label} value={fmtUnit(c.current, u)} pct={c.pct} good={c.good} chipText={chipText} prev={c.previous != null ? fmtUnit(c.previous, u) : null} />;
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
  const prevNote = (n: number) => prev ? `${fmtInt(n)} in ${monthLabel(prev.info.reportMonth, true)}${sameLength ? '' : ` (${prev.info.periodDays ?? '?'} days)`}` : undefined;
  const bl = backlinkStats(r);
  const beh = (k: string) => r.behaviour[k] ?? null;
  const behUnit = (k: string) => BEHAVIOUR_METRICS.find((x) => x.key === k)!.unit;
  const hasImage = r.summary.image_clicks?.current != null || r.summary.image_impressions?.current != null;
  const hasAi = r.summary.ai_impressions?.current != null;

  const highlights = r.highlights.filter((h) => h.type !== 'Action Plan');
  const plan = r.highlights.filter((h) => h.type === 'Action Plan');

  // show only what this month's file actually had
  const cur = (k: string) => r.summary[k]?.current != null;
  const hasSearch = ['impressions', 'clicks', 'ctr', 'avg_position'].some(cur);
  const hasVisitors = ['active_users', 'new_users', 'engagement_sec'].some(cur);
  const hasPerf = hasSearch || hasAi || hasImage || hasVisitors;
  const hasSummary = !!r.info.summary || r.highlights.length > 0;
  const hasKw = r.keywords.length > 0;
  const hasTracked = r.tracked.length > 0;
  const hasLeads = r.leads.some((l) => l.sessions != null);
  const frustration = ['quick_backs_pct', 'dead_clicks_pct', 'rage_clicks_pct', 'excessive_scroll_pct'].filter((k) => beh(k) != null);
  const hasVisitorKpis = ['sessions', 'unique_users', 'pages_per_session', 'active_time_sec'].some((k) => beh(k) != null);
  const hasLeadSection = hasLeads || hasVisitorKpis || r.regions.length > 0 || r.topPages.length > 0 || frustration.length > 0;
  const hasBl = r.backlinks.length > 0;

  return (
    <>
      {banner}
      <header className="topbar">
        <div className="topbar-inner">
          <div>
            <div className="agency">{AGENCY} · SEO performance report</div>
            <div className="client-name" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {client.logoUrl && /^https:\/\//.test(client.logoUrl) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={client.logoUrl} alt="" style={{ height: 36, maxWidth: 140, objectFit: 'contain', background: '#fff', borderRadius: 6, padding: 3 }} />
              )}
              {client.name}
            </div>
            <div className="client-meta">
              {client.website && <a href={client.website} target="_blank" rel="noopener noreferrer">{client.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a>}
              {' · '}{monthLabel(r.info.reportMonth)}
              {r.info.periodStart && r.info.periodEnd && <> · {fmtDate(r.info.periodStart)} – {fmtDate(r.info.periodEnd)}</>}
              {r.info.periodDays ? <> ({r.info.periodDays} days, compared with the previous {r.info.periodDays} days)</> : null}
            </div>
          </div>
          <div className="top-actions">
            <Suspense>
              <MonthPicker onChange={onMonthChange} current={r.info.reportMonth} months={[...months].reverse().map((x) => ({ value: x.info.reportMonth, label: monthLabel(x.info.reportMonth) }))} />
            </Suspense>
            <PrintButton />
          </div>
        </div>
      </header>

      <nav className="nav" aria-label="Sections">
        <div className="nav-inner">
          {hasSummary && <a href="#summary">Summary</a>}
          {hasPerf && <a href="#performance">Performance</a>}
          {hist.length > 1 && <a href="#trend">Month by month</a>}
          {hasKw && <a href="#keywords">Keywords</a>}
          {hasTracked && <a href="#tracked">Rankings</a>}
          {hasLeadSection && <a href="#leads">Leads &amp; visitors</a>}
          {hasBl && <a href="#backlinks">Backlinks</a>}
        </div>
      </nav>

      <main className="page">
        {/* SUMMARY */}
        {hasSummary && <section className="section" id="summary">
          <div className="card summary-card">
            <div>
              <h2>Summary</h2>
              {r.info.summary && <p className="summary-text">{r.info.summary}</p>}
              {highlights.length > 0 && (
                <ul className="hl-list">
                  {highlights.map((h, i) => (
                    <li key={i}><span className={`hl-dot ${h.type}`}>{h.type === 'Note' ? '!' : '✓'}</span><span>{h.text}</span></li>
                  ))}
                </ul>
              )}
            </div>
            {plan.length > 0 && (
              <div>
                <h3>Next month&apos;s plan</h3>
                <ul className="hl-list">
                  {plan.map((h, i) => <li key={i}><span className="hl-dot Plan">{i + 1}</span><span>{h.text}</span></li>)}
                </ul>
              </div>
            )}
          </div>
        </section>}

        {/* PERFORMANCE */}
        {hasPerf && <section className="section" id="performance">
          <div className="section-head">
            <h2>Search performance</h2>
            <p>Google Search Console and Google Analytics. Each card compares this period with the one just before it.</p>
          </div>
          {hasSearch && (<><div className="kpi-group-title">Google Search</div>
            <div className="grid">{kpi('impressions')}{kpi('clicks')}{kpi('ctr')}{kpi('avg_position', 'Average position')}</div></>)}
          {hasAi && (<><div className="kpi-group-title">AI search (Google AI Overviews)</div>
            <div className="grid">{kpi('ai_impressions')}{kpi('ai_clicks')}</div></>)}
          {hasImage && (<><div className="kpi-group-title">Image search</div>
            <div className="grid">{kpi('image_impressions', 'Impressions')}{kpi('image_clicks', 'Clicks')}{kpi('image_position', 'Average position')}</div></>)}
          {hasVisitors && (<><div className="kpi-group-title">Website visitors</div>
            <div className="grid">{kpi('active_users')}{kpi('new_users')}{kpi('engagement_sec')}</div></>)}
          {changes.some((c) => c.pct != null) && <Card title="What improved and what slipped" sub="Change versus the previous period. For position, a lower number is better.">
            <Bars items={changes.filter((c) => c.pct != null).sort((a, b) => (b.good ? Math.abs(b.pct!) : -Math.abs(b.pct!)) - (a.good ? Math.abs(a.pct!) : -Math.abs(a.pct!)))
              .map((c) => ({ label: c.label, value: Math.abs(c.pct!), text: fmtPct(c.pct), color: c.good ? 'var(--good)' : c.good === false ? 'var(--bad)' : 'var(--chart-muted)' }))} />
          </Card>}
        </section>}

        {/* TREND */}
        {hist.length > 1 && <section className="section" id="trend">
          <div className="section-head">
            <h2>Month by month</h2>
            <p>Every report you upload adds a point here.</p>
          </div>
          {periodMismatch && (
            <div className="notice">Reports in this chart cover different numbers of days ({hist.map((h) => `${h.label}: ${h.days ?? '?'} days`).join(', ')}), so totals are not directly comparable.</div>
          )}
          <Card>
            <TrendChart data={hist} />
          </Card>
        </section>}

        {/* KEYWORDS */}
        {hasKw && <section className="section" id="keywords">
          <div className="section-head">
            <h2>Keywords</h2>
            <p>Non-branded searches that showed {client.name} in Google. Google hides rare searches, so these add up to less than the site total.</p>
          </div>
          <div className="grid">
            <Kpi label="Keywords" value={fmtInt(ks.queries)} note={prev ? prevNote(keywordStats(prev.keywords).queries) : undefined} />
            <Kpi label="Clicks from them" value={fmtInt(ks.clicks)} note={`CTR ${ks.ctr.toFixed(2)}%`} />
            <Kpi label="In top 3" value={fmtInt(ks.top3)} note={`${fmtInt(ks.top10)} in top 10`} />
            <Kpi label="Close to page 1 (8–20)" value={fmtInt(ks.striking)} note="easiest wins" />
          </div>
          <div className="grid-2">
            <Card title="Where the keywords rank" sub="Number of keywords by average position.">
              <Bars items={buckets.map((b) => ({ label: b.label, value: b.queries, text: `${fmtInt(b.queries)} · ${fmtInt(b.clicks)} clicks`, title: `${b.label}: ${b.queries} keywords, ${b.clicks} clicks, ${b.impressions} impressions` }))} />
            </Card>
            {movers ? (
              <Card title="Biggest movers since last month" sub="Keywords with 50+ impressions, by change in position.">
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
              <Card title="Biggest movers" sub="Appears once last month's report is uploaded."><p className="muted small">No earlier month yet.</p></Card>
            )}
          </div>
          <div className="grid-2">
            <Card title="Opportunity: almost on page 1" sub="Position 8–20, most impressions first. Internal links and a content refresh can lift these.">
              <div className="twrap" style={{ maxHeight: 360 }}>
                <table className="t"><thead><tr><th>Keyword</th><th className="r">Impr.</th><th className="r">Clicks</th><th className="r">Pos.</th></tr></thead>
                  <tbody>{striking(r.keywords).map((x) => <tr key={x.query}><td>{x.query}</td><td className="r">{fmtInt(x.impressions)}</td><td className="r">{x.clicks}</td><td className="r">{x.position.toFixed(1)}</td></tr>)}</tbody></table>
              </div>
            </Card>
            <Card title="Opportunity: seen but not clicked" sub="Top 5 position, 500+ impressions, CTR under 0.5%. Better titles and descriptions can win these clicks.">
              <div className="twrap" style={{ maxHeight: 360 }}>
                <table className="t"><thead><tr><th>Keyword</th><th className="r">Impr.</th><th className="r">CTR %</th><th className="r">Pos.</th></tr></thead>
                  <tbody>{lowCtr(r.keywords).map((x) => <tr key={x.query}><td>{x.query}</td><td className="r">{fmtInt(x.impressions)}</td><td className="r">{x.ctr.toFixed(2)}</td><td className="r">{x.position.toFixed(1)}</td></tr>)}</tbody></table>
              </div>
            </Card>
          </div>
          <Card title="All keywords"><KeywordTable rows={r.keywords} /></Card>
        </section>}

        {/* TRACKED */}
        {hasTracked && <section className="section" id="tracked">
          <div className="section-head">
            <h2>Rankings of important keywords</h2>
            <p>Keywords we track by hand, each with the page meant to rank. Position = (results page − 1) × 10 + rank on that page.</p>
          </div>
          <div className="grid">
            <Kpi label="Keywords tracked" value={fmtInt(ts.tracked)} note={`${fmtInt(ts.pages)} target pages`} />
            <Kpi label="On page 1" value={fmtInt(ts.page1)} note={`${ts.page1Pct.toFixed(0)}% of tracked`} />
            <Kpi label="In top 3" value={fmtInt(ts.top3)} note={`${fmtInt(ts.first)} at #1`} />
            {ts.hasHistory
              ? <Kpi label="Moved since last month" value={`${ts.improved} ▲ · ${ts.declined} ▼`} note={`${ts.tracked - ts.improved - ts.declined} unchanged`} />
              : <Kpi label="Average position" value={ts.avg == null ? '—' : ts.avg.toFixed(1)} />}
          </div>
          {ts.hasHistory && ts.tracked - ts.improved - ts.declined > ts.tracked * 0.9 && (
            <div className="notice">Almost every tracked keyword has the same position as last month. Check that the rankings were re-checked this month.</div>
          )}
          <div className="grid-2">
            <Card title="Tracked keywords by position">
              <Bars items={trackedBands(r.tracked).map((b, i) => ({ label: b.label, value: b.value, color: i <= 2 ? 'var(--brand-2)' : 'var(--chart-muted)' }))} />
            </Card>
            <Card title="Pages with the most tracked keywords" sub="Label shows the page's average position.">
              <Bars items={Object.entries(r.tracked.reduce<Record<string, number[]>>((acc, t) => { (acc[t.targetUrl] ||= []).push(t.position ?? NaN); return acc; }, {}))
                .map(([url, ps]) => { const ok = ps.filter((p) => !Number.isNaN(p)); return { url, n: ps.length, avg: ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null }; })
                .sort((a, b) => b.n - a.n).slice(0, 8)
                .map((x) => ({ label: (x.url.replace(/^https?:\/\/[^/]+/, '').replace(/\/$/, '').split('/').pop() || 'home'), value: x.n, text: `${x.n} · avg ${x.avg?.toFixed(1) ?? '—'}`, title: x.url }))} />
            </Card>
          </div>
          <Card title="All tracked keywords"><TrackedTable rows={tracked} hasHistory={ts.hasHistory} /></Card>
        </section>}

        {/* LEADS */}
        {hasLeadSection && <section className="section" id="leads">
          <div className="section-head">
            <h2>Leads &amp; visitors</h2>
            <p>From Microsoft Clarity and Google Analytics for the same period.</p>
          </div>
          <div className="grid">
            {hasLeads && <div className="card kpi">
              <div className="label">Enquiry actions</div>
              <div className="value">{fmtInt(enq)}</div>
              <div className="foot">{sameLength && prevEnq != null && prevEnq > 0 && <ChangeChip pct={((enq - prevEnq) / prevEnq) * 100} good={enq === prevEnq ? null : enq > prevEnq} />}{prevEnq != null && <span>{prevNote(prevEnq)}</span>}</div>
            </div>}
            {['sessions', 'unique_users', 'pages_per_session', 'active_time_sec'].map((k) => beh(k) != null && (
              <Kpi key={k} label={BEHAVIOUR_METRICS.find((x) => x.key === k)!.label} value={fmtUnit(beh(k), behUnit(k))}
                note={k === 'unique_users' && beh('new_user_sessions_pct') != null ? `${beh('new_user_sessions_pct')}% sessions new` : k === 'sessions' && beh('bot_sessions') != null ? `${fmtInt(beh('bot_sessions'))} bots excluded` : undefined} />
            ))}
          </div>
          <div className="grid-2">
            {hasLeads && <Card title="Enquiries by channel" sub="Sessions with each action. Outbound clicks and add-to-cart are not counted as enquiries.">
              <Bars items={r.leads.filter((l) => l.sessions != null).sort((a, b) => (b.sessions ?? 0) - (a.sessions ?? 0))
                .map((l) => ({ label: l.event, value: l.sessions!, color: l.isEnquiry ? 'var(--brand-2)' : 'var(--chart-muted)' }))} />
            </Card>}
            {r.regions.length > 0 && <Card title="Top regions" sub="Sessions by state.">
              <Bars items={r.regions.map((x) => ({ label: x.region, value: x.sessions }))} />
            </Card>}
          </div>
          <div className="grid-2">
            {frustration.length > 0 && <Card title="Visitor experience" sub="Share of sessions with each frustration signal. Lower is better.">
              <Bars max={Math.max(20, ...['quick_backs_pct', 'dead_clicks_pct', 'rage_clicks_pct', 'excessive_scroll_pct'].map((k) => beh(k) ?? 0))}
                items={['quick_backs_pct', 'dead_clicks_pct', 'rage_clicks_pct', 'excessive_scroll_pct'].filter((k) => beh(k) != null)
                  .map((k) => ({ label: BEHAVIOUR_METRICS.find((x) => x.key === k)!.label, value: beh(k)!, text: `${beh(k)}%`, color: beh(k)! >= 5 ? 'var(--warn)' : 'var(--good)' }))} />
            </Card>}
            {r.topPages.length > 0 && (
              <Card title="Most visited pages" sub="Google Analytics.">
                <div className="twrap" style={{ maxHeight: 320 }}>
                  <table className="t"><thead><tr><th>Page</th><th className="r">Views</th><th className="r">Users</th><th className="r">Bounce</th></tr></thead>
                    <tbody>{r.topPages.map((p) => <tr key={p.page}><td>{p.page}</td><td className="r">{fmtCount(p.views)}</td><td className="r">{fmtCount(p.activeUsers)}</td><td className="r">{p.bounceRate == null ? '—' : `${p.bounceRate}%`}</td></tr>)}</tbody></table>
                </div>
              </Card>
            )}
          </div>
        </section>}

        {/* BACKLINKS */}
        {hasBl && <section className="section" id="backlinks">
          <div className="section-head">
            <h2>Backlinks built this month</h2>
            <p>Links the team created to {client.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')} during the period.</p>
          </div>
          <div className="grid">
            <Kpi label="Links built" value={fmtInt(bl.links)} note={prev ? prevNote(prev.backlinks.length) : undefined} />
            <Kpi label="Unique websites" value={fmtInt(bl.domains)} />
            <Kpi label="Total so far" value={fmtInt(months.slice(0, curIdx + 1).reduce((s, x) => s + x.backlinks.length, 0))} note={`since ${monthLabel(months[0].info.reportMonth, true)}`} />
          </div>
          <div className="grid-2">
            <Card title="Links by type"><Bars items={bl.byType} /></Card>
            <Card title="All links"><BacklinkTable rows={r.backlinks} /></Card>
          </div>
        </section>}
      </main>

      <footer className="footer">
        <span>Prepared by {r.info.preparedBy || AGENCY} for {client.name}</span>
        <span>{monthLabel(r.info.reportMonth)} report</span>
      </footer>
    </>
  );
}
