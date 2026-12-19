import ExcelJS from 'exceljs';
import {
  BEHAVIOUR_METRICS,
  SUMMARY_METRICS,
  type BacklinkRow,
  type HighlightRow,
  type KeywordRow,
  type LeadRow,
  type MonthlyReport,
  type Num,
  type ParseIssue,
  type ParseResult,
  type RegionRow,
  type TopPageRow,
  type TrackedRow,
} from './types';

/**
 * Reads an uploaded workbook into a MonthlyReport. It understands two layouts:
 *
 *  1. The fixed template (templates/SEO_Report_Template.xlsx): Report Info, Summary, Keywords, ...
 *  2. The team's older Google Sheets report: "Performance Overview" (labels in column A, a
 *     Previous/Last comparison table, highlight paragraphs, Clarity sentences), "All Non Branded
 *     Keywords", "Important Keyword", "Backlinks".
 *
 * Nothing depends on exact row numbers or sheet order: tables are found by their header row and
 * single values by their label. Anything odd that can be fixed safely is fixed and reported as a
 * warning; the upload is refused only when there is no report data at all or no month.
 *
 * Login columns (email / username / password) in a backlinks table are never read.
 */

export interface ParseOptions {
  /** YYYY-MM chosen in the upload form; wins over what the file says. */
  month?: string;
  /** Used when the file has no client name. */
  clientName?: string;
  /** For tests: "today" when guessing the year of a month written without one. */
  now?: Date;
}

// ------------------------------------------------------------------ grid helpers

type V = string | number | Date | boolean | null;
interface Grid { name: string; rows: V[][] }

function raw(v: ExcelJS.CellValue): V {
  if (v === null || v === undefined) return null;
  if (v instanceof Date || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  const o = v as unknown as Record<string, unknown>;
  if ('error' in o) return null;
  if ('result' in o) return raw(o.result as ExcelJS.CellValue);
  if ('richText' in o) return (o.richText as { text: string }[]).map((t) => t.text).join('');
  if ('text' in o) return raw(o.text as ExcelJS.CellValue);
  if ('hyperlink' in o) return String(o.hyperlink);
  return null;
}

const txt = (v: V | undefined): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).replace(/ /g, ' ').trim();
};
/** lower case, punctuation to spaces, single spaces */
const norm = (s: string) => s.toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9%]+/g, ' ').trim();
const isBlankRow = (r: V[] | undefined) => !r || r.every((c) => txt(c) === '');
const firstText = (r: V[]) => r.map(txt).find((c) => c !== '') ?? '';

function toGrids(wb: ExcelJS.Workbook): Grid[] {
  return wb.worksheets.map((ws) => {
    const rows: V[][] = [];
    const maxRow = Math.min(ws.rowCount, 5000);
    for (let r = 1; r <= maxRow; r++) {
      const row = ws.getRow(r);
      const out: V[] = [];
      const maxCol = Math.min(Math.max(row.cellCount, 0), 40);
      for (let c = 1; c <= maxCol; c++) out.push(raw(row.getCell(c).value));
      rows.push(out);
    }
    return { name: ws.name.trim(), rows };
  });
}

// ------------------------------------------------------------------ numbers

class Ctx {
  errors: ParseIssue[] = [];
  warnings: ParseIssue[] = [];
  /** sheet -> count of values like 331k / 35s that were converted */
  converted = new Map<string, string[]>();
  warn(sheet: string, message: string, cell?: string) {
    if (!this.warnings.some((w) => w.sheet === sheet && w.message === message)) this.warnings.push({ sheet, cell, message });
  }
  err(sheet: string, message: string) { this.errors.push({ sheet, message }); }
  noteConverted(sheet: string, example: string) {
    const list = this.converted.get(sheet) ?? [];
    list.push(example);
    this.converted.set(sheet, list);
  }

  /**
   * Number from a cell, tolerating 331k, 2.28K, 1.2M, 35s, 1m 5s, 0.7%, 5,400, 1,23,456 and a stray
   * comma like 54,00 (read as 5400). Returns null for empty / dash / n/a / text it cannot read.
   */
  num(v: V | undefined, sheet: string, label: string, opts: { seconds?: boolean } = {}): Num {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'boolean' || v instanceof Date) return null;
    const s0 = v.replace(/ /g, ' ').trim();
    let s = s0.replace(/[−–]/g, '-').replace(/^[(\s]+|[)\s]+$/g, '');
    if (s === '' || /^-+$/.test(s) || /^(n\/?a|nil|none|na)$/i.test(s)) return null;

    if (opts.seconds) {
      const hms = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
      if (hms) return hms[3] !== undefined ? +hms[1] * 3600 + +hms[2] * 60 + +hms[3] : +hms[1] * 60 + +hms[2];
      const m = s.match(/^(?:(\d+(?:\.\d+)?)\s*m(?:in)?s?\s*)?(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:onds?)?)?)?$/i);
      if (m && (m[1] || m[2])) {
        const n = (m[1] ? parseFloat(m[1]) * 60 : 0) + (m[2] ? parseFloat(m[2]) : 0);
        if (/[a-z]/i.test(s)) this.noteConverted(sheet, `${s0} → ${n}`);
        return n;
      }
    }
    const m = s.match(/^([-+]?[\d.,]+)\s*([kKmM]|lakh|lac|cr|%)?$/);
    if (!m) return null;
    let digits = m[1];
    const suffix = (m[2] || '').toLowerCase();
    if (digits.includes(',')) {
      const western = /^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(digits);
      const indian = /^[-+]?\d{1,2}(,\d{2})*,\d{3}(\.\d+)?$/.test(digits);
      if (!western && !indian) this.warn(sheet, `${label}: "${s0}" has a comma in an odd place; read it as ${digits.replace(/,/g, '')}. Please check.`);
      digits = digits.replace(/,/g, '');
    }
    let n = parseFloat(digits);
    if (!Number.isFinite(n)) return null;
    if (suffix === 'k') n *= 1_000;
    else if (suffix === 'm') n *= 1_000_000;
    else if (suffix === 'lakh' || suffix === 'lac') n *= 100_000;
    else if (suffix === 'cr') n *= 10_000_000;
    if (suffix && suffix !== '%') this.noteConverted(sheet, `${s0} → ${Math.round(n * 100) / 100}`);
    return Math.round(n * 10000) / 10000;
  }
}

// ------------------------------------------------------------------ tables

interface Col { key: string; test: RegExp; optional?: boolean }
interface Table { grid: Grid; headerRow: number; cols: Record<string, number>; extra: { col: number; header: string }[] }

/** Find a header row (in the first 40 rows) that has a column for every non-optional key. */
function findTable(grid: Grid, cols: Col[], reject?: RegExp, from = 0, scan = 40): Table | null {
  const limit = Math.min(grid.rows.length, from + scan);
  for (let r = from; r < limit; r++) {
    const cells = (grid.rows[r] ?? []).map((c) => norm(txt(c)));
    if (reject && cells.some((c) => reject.test(c))) continue;
    const found: Record<string, number> = {};
    const used = new Set<number>();
    for (const col of cols) {
      const i = cells.findIndex((c, idx) => c !== '' && !used.has(idx) && col.test.test(c));
      if (i >= 0) { found[col.key] = i; used.add(i); }
    }
    if (cols.every((c) => c.optional || found[c.key] !== undefined)) {
      const extra = cells.map((c, idx) => ({ col: idx, header: c })).filter((x) => x.header && !used.has(x.col));
      return { grid, headerRow: r, cols: found, extra };
    }
  }
  return null;
}

function findTableAnywhere(grids: Grid[], cols: Col[], opts: { preferSheet?: RegExp; reject?: RegExp } = {}): Table | null {
  const ordered = opts.preferSheet ? [...grids].sort((a, b) => Number(opts.preferSheet!.test(norm(b.name))) - Number(opts.preferSheet!.test(norm(a.name)))) : grids;
  let best: Table | null = null;
  let bestRows = -1;
  for (const g of ordered) {
    const t = findTable(g, cols, opts.reject);
    if (!t) continue;
    const rows = dataRows(t).length;
    if (opts.preferSheet && opts.preferSheet.test(norm(g.name)) && rows > 0) return t;
    if (rows > bestRows) { best = t; bestRows = rows; }
  }
  return best;
}

/** Data rows under a table header; stops after 5 blank rows in a row. */
function dataRows(t: Table): { r: number; cells: V[] }[] {
  const out: { r: number; cells: V[] }[] = [];
  let blanks = 0;
  for (let r = t.headerRow + 1; r < t.grid.rows.length; r++) {
    const row = t.grid.rows[r] ?? [];
    if (isBlankRow(row)) { if (++blanks >= 5) break; continue; }
    blanks = 0;
    out.push({ r, cells: row });
  }
  return out;
}

const cellOf = (t: Table, row: V[], key: string): V | undefined => (t.cols[key] === undefined ? undefined : row[t.cols[key]]);

// ------------------------------------------------------------------ label → metric

const SUMMARY_ALIASES: [string, RegExp][] = [
  ['ai_impressions', /^(google )?(generative ai|gen ai|ai overviews?|ai)( overview)? impressions?$/],
  ['ai_clicks', /^(google )?(generative ai|gen ai|ai overviews?|ai)( overview)? clicks?$/],
  ['image_impressions', /^(google )?(multimodal )?image( search)?( ranking)? impressions?$/],
  ['image_clicks', /^(google )?(multimodal )?image( search)?( ranking)? clicks?$/],
  ['image_position', /^(google )?(multimodal )?image( search)?( ranking)? (average |avg )?position$/],
  ['impressions', /^(total |organic |search )?impressions?$/],
  ['clicks', /^(total |organic |search )?clicks?$/],
  ['ctr', /^(average |avg )?(organic )?ctr( %)?$|^click through rate$/],
  ['avg_position', /^(average |avg )?(organic )?position$/],
  ['active_users', /^active users?$|^users$/],
  ['new_users', /^new users?$/],
  ['engagement_sec', /^(average |avg )?(user )?engagement( time)?( sec(onds)?)?$/],
];
const BEHAVIOUR_ALIASES: [string, RegExp][] = [
  ['sessions', /^(total )?sessions$/],
  ['bot_sessions', /^bot sessions/],
  ['unique_users', /^unique users$|^distinct users$/],
  ['new_user_sessions_pct', /new users?$|new user sessions/],
  ['returning_sessions_pct', /returning users?$|returning sessions/],
  ['pages_per_session', /^pages (per|\/) session$/],
  ['scroll_depth_pct', /^(average )?scroll depth/],
  ['active_time_sec', /^(average )?active time/],
  ['rage_clicks_pct', /^rage clicks/],
  ['dead_clicks_pct', /^dead clicks/],
  ['quick_backs_pct', /^quick ?backs/],
  ['excessive_scroll_pct', /^excessive scroll/],
];

function summaryKey(label: string): string | null {
  const n = norm(label);
  if (!n) return null;
  if (SUMMARY_METRICS.some((m) => m.key === label.trim())) return label.trim();
  for (const [k, re] of SUMMARY_ALIASES) if (re.test(n)) return k;
  return null;
}
function behaviourKey(label: string): string | null {
  const n = norm(label);
  if (!n) return null;
  if (BEHAVIOUR_METRICS.some((m) => m.key === label.trim())) return label.trim();
  for (const [k, re] of BEHAVIOUR_ALIASES) if (re.test(n)) return k;
  return null;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3));

// ------------------------------------------------------------------ main

export async function parseReport(buf: ArrayBuffer | Buffer, opts: ParseOptions = {}): Promise<ParseResult> {
  const ctx = new Ctx();
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    return {
      report: null,
      errors: [{ sheet: 'File', message: 'This file could not be opened as an Excel (.xlsx) file. In Google Sheets use File → Download → Microsoft Excel (.xlsx).' }],
      warnings: [],
    };
  }
  const grids = toGrids(wb).filter((g) => g.rows.some((r) => !isBlankRow(r)));
  const sheetNames = grids.map((g) => g.name);
  const sheetBy = (re: RegExp) => grids.find((g) => re.test(norm(g.name)));

  // ---- label/value pairs anywhere: a text cell followed (to the right) by a value in the same row
  interface Pair { grid: Grid; r: number; c: number; label: string; value: V; below: string }
  const pairs: Pair[] = [];
  for (const g of grids) {
    g.rows.forEach((row, r) => {
      for (let c = 0; c < Math.min(row.length, 6); c++) {
        const label = txt(row[c]);
        if (!label || label.length > 60 || /^\d/.test(label)) continue;
        // merged cells repeat the label to the right; skip those copies
        const rest = row.slice(c + 1).filter((x) => txt(x) !== '' && txt(x) !== label);
        let below = '';
        for (let k = r + 1; k < Math.min(g.rows.length, r + 4) && !below; k++) below = firstText(g.rows[k] ?? []);
        if (below === label) below = '';
        pairs.push({ grid: g, r, c, label, value: rest.length ? rest[0] : null, below });
        break; // only the first label in a row
      }
    });
  }
  const pair = (re: RegExp) => pairs.find((p) => p.value != null && re.test(norm(p.label))) ?? pairs.find((p) => re.test(norm(p.label)));

  // ---- report info
  const clientName = txt(pair(/^(client|company|business|brand)( name)?$/)?.value ?? null) || opts.clientName || '';
  const website = txt(pair(/^(company |client )?(website|site|url|domain)( url)?$/)?.value ?? null);
  const preparedBy = txt(pair(/^(report )?prepared by$/)?.value ?? null);
  const summaryPair = pair(/^executive summary$|^summary for the client$/);
  const execSummary = summaryPair ? (txt(summaryPair.value) || summaryPair.below) : '';
  const allText = grids.flatMap((g) => g.rows.flatMap((r) => r.map(txt).filter((s) => s.length > 3)));

  // period days: template field, or "Last 20 Days" anywhere
  let periodDays = ctx.num(pair(/^days in period$/)?.value ?? null, 'Report Info', 'Days in period');
  if (periodDays == null) {
    const m = allText.map((s) => s.match(/\blast\s+(\d{1,3})\s+days?\b/i)).find(Boolean);
    if (m) periodDays = +m[1];
  }
  const dateField = (re: RegExp) => {
    const v = pair(re)?.value ?? null;
    const t = v instanceof Date ? v.toISOString().slice(0, 10) : txt(v).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
  };
  const periodStart = dateField(/^current period start/);
  const periodEnd = dateField(/^current period end/);

  // month: form > YYYY-MM in file > month name (+ year found in the file, else most recent such month)
  let month = '';
  if (opts.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(opts.month)) month = opts.month;
  let fileMonth = '';
  const monthPair = pair(/^report(ing)? (month|period|peroid|perod|priod|perido)|^month$|^report for$/);
  if (monthPair) {
    const v = monthPair.value;
    const t = v instanceof Date ? v.toISOString().slice(0, 7) : txt(v);
    const iso = t.match(/(\d{4})[-/.](\d{1,2})/);
    if (iso && +iso[2] >= 1 && +iso[2] <= 12) fileMonth = `${iso[1]}-${String(+iso[2]).padStart(2, '0')}`;
    else {
      const n = norm(t);
      const mi = MONTHS.findIndex((m, i) => n.includes(m) || new RegExp(`\\b${SHORT_MONTHS[i]}\\b`).test(n));
      if (mi >= 0) {
        let year = (n.match(/\b(20\d{2})\b/) || [])[1];
        if (!year) {
          const name = MONTHS[mi];
          const hit = allText.map((s) => s.toLowerCase().match(new RegExp(`${name}\\s+(20\\d{2})`))).find(Boolean);
          if (hit) year = hit[1];
        }
        if (!year) {
          const now = opts.now ?? new Date();
          const y = now.getUTCFullYear();
          year = String(mi > now.getUTCMonth() ? y - 1 : y);
        }
        fileMonth = `${year}-${String(mi + 1).padStart(2, '0')}`;
      }
    }
  }
  if (!month) month = fileMonth;
  else if (fileMonth && fileMonth !== month) ctx.warn('Report Info', `The file says ${fileMonth}; it was saved as ${month}, the month you chose.`);

  // ---- summary: Previous / Current comparison tables (template "Summary" and old "Performance Comparison")
  const summary: MonthlyReport['summary'] = {};
  const setSum = (key: string, p: 'previous' | 'current', v: Num) => {
    if (v == null) return;
    summary[key] ??= { previous: null, current: null };
    if (summary[key][p] == null) summary[key][p] = v;
  };
  const cmpCols: Col[] = [
    { key: 'prev', test: /^previous|^prev|^last month|^before/ },
    { key: 'cur', test: /^current|^this month|^last \d+ days|^after|^now$/ },
  ];
  const usedRows = new Set<string>();
  for (const g of grids) {
    // a sheet may hold more than one comparison table
    let from = 0;
    for (let guard = 0; guard < 20; guard++) {
      const t = findTable(g, cmpCols, undefined, from, 5000);
      if (!t) break;
      for (const { r, cells } of dataRows(t)) {
        const labelCells = cells.slice(0, t.cols.prev).map(txt).filter(Boolean);
        const key = labelCells.map(summaryKey).find(Boolean);
        if (!key) continue;
        usedRows.add(`${g.name}#${r}`);
        const def = SUMMARY_METRICS.find((m) => m.key === key)!;
        const sec = def.unit === 'seconds';
        setSum(key, 'previous', ctx.num(cells[t.cols.prev], g.name, `${def.label} (previous)`, { seconds: sec }));
        setSum(key, 'current', ctx.num(cells[t.cols.cur], g.name, `${def.label} (current)`, { seconds: sec }));
      }
      from = t.headerRow + 1;
    }
  }
  // single label → value pairs fill in what the tables did not have (current period)
  for (const p of pairs) {
    const key = summaryKey(p.label);
    if (!key || p.value == null || usedRows.has(`${p.grid.name}#${p.r}`)) continue;
    const def = SUMMARY_METRICS.find((m) => m.key === key)!;
    setSum(key, 'current', ctx.num(p.value, p.grid.name, def.label, { seconds: def.unit === 'seconds' }));
  }
  // CTR: fix fractions (0.007 → 0.7%), fill from clicks / impressions when missing
  (['previous', 'current'] as const).forEach((p) => {
    const c = summary.clicks?.[p], i = summary.impressions?.[p];
    const derived = c != null && i ? (c / i) * 100 : null;
    const ctr = summary.ctr?.[p];
    if (ctr != null && ctr > 0 && ctr < 1) {
      const asPct = ctr * 100;
      const pick = derived != null ? (Math.abs(asPct - derived) < Math.abs(ctr - derived) ? asPct : ctr) : ctr < 0.1 ? asPct : ctr;
      if (pick !== ctr) summary.ctr[p] = Math.round(pick * 100) / 100;
    }
    if ((summary.ctr?.[p] ?? null) == null && derived != null) setSum('ctr', p, Math.round(derived * 100) / 100);
    if (c != null && i != null && c > i) ctx.warn('Summary', `Clicks (${c}) are higher than impressions (${i}) for the ${p} period. Please check.`);
  });

  // ---- keywords (Search Console queries)
  const kwT = findTableAnywhere(grids, [
    { key: 'q', test: /^(top )?(search )?(quer(y|ies)|keywords?|search terms?)$/ },
    { key: 'clicks', test: /^clicks?$/ },
    { key: 'impr', test: /^impressions?$/ },
    { key: 'pos', test: /position|rank/, optional: true },
    { key: 'ctr', test: /^ctr/, optional: true },
  ], { preferSheet: /non branded|^keywords?$|quer/ });
  const keywords: KeywordRow[] = [];
  if (kwT) {
    const seen = new Set<string>();
    let dup = 0, noPos = 0;
    for (const { cells } of dataRows(kwT)) {
      const qv = cellOf(kwT, cells, 'q');
      const q = typeof qv === 'number' ? String(qv) : txt(qv);
      if (!q) continue;
      const clicks = ctx.num(cellOf(kwT, cells, 'clicks'), kwT.grid.name, `"${q}" clicks`) ?? 0;
      const impressions = ctx.num(cellOf(kwT, cells, 'impr'), kwT.grid.name, `"${q}" impressions`) ?? 0;
      const position = ctx.num(cellOf(kwT, cells, 'pos'), kwT.grid.name, `"${q}" position`);
      if (position == null) { noPos++; continue; }
      const k = q.toLowerCase();
      if (seen.has(k)) { dup++; continue; }
      seen.add(k);
      keywords.push({ query: q, clicks, impressions, position, ctr: impressions ? +((clicks / impressions) * 100).toFixed(2) : 0 });
    }
    if (dup) ctx.warn(kwT.grid.name, `${dup} keyword(s) appeared twice; only the first row of each was kept.`);
    if (noPos) ctx.warn(kwT.grid.name, `${noPos} keyword row(s) had no position and were skipped.`);
  }

  // ---- tracked keywords (rank tracking)
  const trT = findTableAnywhere(grids, [
    { key: 'kw', test: /^(target )?keywords?$/ },
    { key: 'rank', test: /^rank|^position|^current rank/ },
    { key: 'page', test: /^page( no| number)?$/, optional: true },
    { key: 'url', test: /url|link|landing/, optional: true },
  ], { preferSheet: /important|tracked|ranking/, reject: /^clicks?$|^impressions?$/ });
  const tracked: TrackedRow[] = [];
  if (trT) {
    const rankHeader = norm(txt(trT.grid.rows[trT.headerRow][trT.cols.rank]));
    const absolute = trT.cols.page === undefined || /position/.test(rankHeader);
    for (const { cells } of dataRows(trT)) {
      const keyword = txt(cellOf(trT, cells, 'kw'));
      if (!keyword || /^\d+$/.test(keyword)) continue;
      let page = ctx.num(cellOf(trT, cells, 'page'), trT.grid.name, `"${keyword}" page`);
      let rank = ctx.num(cellOf(trT, cells, 'rank'), trT.grid.name, `"${keyword}" rank`);
      let position: Num = null;
      if (absolute && trT.cols.page === undefined && rank != null) {
        position = rank; page = Math.ceil(rank / 10); rank = rank - (page - 1) * 10;
      } else if (page != null && rank != null) {
        position = rank > 10 ? rank : (page - 1) * 10 + rank;
      }
      tracked.push({ keyword, targetUrl: txt(cellOf(trT, cells, 'url')), page, rank, position });
    }
  }

  // ---- leads (template table) or Clarity sentences
  const leads: LeadRow[] = [];
  const ldT = findTableAnywhere(grids, [
    { key: 'event', test: /^(event|smart event|action|goal)s?( name)?$/ },
    { key: 'sessions', test: /^sessions?$|^count$|^total$/ },
    { key: 'enq', test: /enquiry|inquiry/, optional: true },
  ], { preferSheet: /lead|event/ });
  if (ldT) {
    for (const { cells } of dataRows(ldT)) {
      const event = txt(cellOf(ldT, cells, 'event'));
      if (!event) continue;
      leads.push({ event, sessions: ctx.num(cellOf(ldT, cells, 'sessions'), ldT.grid.name, `${event} sessions`), isEnquiry: (() => { const e = txt(cellOf(ldT, cells, 'enq')); return e ? !/^(no|n|false|0)$/i.test(e) : !/cart|purchase|checkout|download|scroll/i.test(event); })() });
    }
  }

  // ---- behaviour (template Key/Metric/Value sheet) or Clarity sentences
  const behaviour: Record<string, Num> = {};
  const bhSheet = sheetBy(/^behaviou?r$|clarity/);
  if (bhSheet) {
    const t = findTable(bhSheet, [{ key: 'label', test: /^key$|^metric$/ }, { key: 'value', test: /^value$|^current/ }]);
    if (t) {
      for (const { cells } of dataRows(t)) {
        const key = cells.slice(0, t.cols.value).map(txt).map(behaviourKey).find(Boolean);
        if (!key) continue;
        const def = BEHAVIOUR_METRICS.find((m) => m.key === key)!;
        const v = ctx.num(cells[t.cols.value], bhSheet.name, def.label, { seconds: def.unit === 'seconds' });
        if (v != null) behaviour[key] = v;
      }
    }
  }

  // ---- regions / top pages (template tables)
  const regions: RegionRow[] = [];
  const rgT = findTableAnywhere(grids, [{ key: 'region', test: /^(region|state|city|location|country)s?$/ }, { key: 'sessions', test: /^sessions?$|^users$|^visits$/ }], { preferSheet: /region|location/ });
  if (rgT) for (const { cells } of dataRows(rgT)) {
    const region = txt(cellOf(rgT, cells, 'region'));
    const v = ctx.num(cellOf(rgT, cells, 'sessions'), rgT.grid.name, `${region} sessions`);
    if (region && v != null) regions.push({ region, sessions: v });
  }
  const topPages: TopPageRow[] = [];
  const tpT = findTableAnywhere(grids, [
    { key: 'page', test: /^page( title)?( or url)?$|^page path|^landing page|^url$/ },
    { key: 'views', test: /^views$|^page ?views$/ },
    { key: 'users', test: /active users|^users$/, optional: true },
    { key: 'bounce', test: /bounce/, optional: true },
  ], { preferSheet: /top pages|pages/ });
  if (tpT) for (const { cells } of dataRows(tpT)) {
    const page = txt(cellOf(tpT, cells, 'page'));
    if (!page) continue;
    topPages.push({
      page,
      views: ctx.num(cellOf(tpT, cells, 'views'), tpT.grid.name, `${page} views`),
      activeUsers: ctx.num(cellOf(tpT, cells, 'users'), tpT.grid.name, `${page} active users`),
      bounceRate: ctx.num(cellOf(tpT, cells, 'bounce'), tpT.grid.name, `${page} bounce rate`),
    });
  }

  // ---- sentences (old Google Sheets layout): Clarity numbers, enquiries, regions
  const sentences = allText.filter((s) => s.length > 20).flatMap((s) => s.split(/(?<=[.;])\s+(?=[A-Z])/));
  const firstNum = (re: RegExp): number | null => {
    for (const s of sentences) { const m = s.match(re); if (m) { const n = parseFloat(m[1].replace(/,/g, '')); if (Number.isFinite(n)) return n; } }
    return null;
  };
  const fillB = (key: string, v: number | null) => { if (v != null && behaviour[key] == null) behaviour[key] = v; };
  fillB('sessions', firstNum(/(?:clarity\s+)?recorded\s+([\d,]+)\s+sessions\b(?=.*unique users|$)/i) ?? firstNum(/(?:microsoft clarity|clarity)[^.]*?([\d,]{3,})\s+sessions/i));
  fillB('unique_users', firstNum(/([\d,]+)\s+unique users/i));
  fillB('new_user_sessions_pct', firstNum(/([\d.]+)%\s+of sessions came from new users/i));
  fillB('returning_sessions_pct', firstNum(/([\d.]+)%\s+(?:of sessions\s+)?came from returning/i));
  if (behaviour.new_user_sessions_pct != null && behaviour.returning_sessions_pct == null) behaviour.returning_sessions_pct = Math.round((100 - behaviour.new_user_sessions_pct) * 100) / 100;
  fillB('pages_per_session', firstNum(/([\d.]+)\s+pages per session/i));
  fillB('active_time_sec', firstNum(/([\d.]+)\s+seconds of active/i) ?? firstNum(/active engagement time (?:was|of)\s+([\d.]+)\s+seconds/i));
  fillB('scroll_depth_pct', firstNum(/scroll depth[^.\d]*?([\d.]+)%/i));
  fillB('rage_clicks_pct', firstNum(/rage clicks[^.\d]*?([\d.]+)%/i));
  fillB('dead_clicks_pct', firstNum(/dead clicks[^.\d]*?([\d.]+)%/i));
  fillB('quick_backs_pct', firstNum(/quick ?backs[^.\d]*?([\d.]+)%/i));

  if (!leads.length) {
    const EVENTS: [string, RegExp][] = [
      ['Contact Us', /contact us/i], ['Request Quote', /request (?:a )?quote/i], ['WhatsApp Click', /whats ?app(?: clicks?| interactions?)?/i],
      ['Call Click', /call clicks?/i], ['Form Submit', /(?:submit form|form submissions?|form submits?)/i], ['Add to Cart', /add to cart/i],
    ];
    for (const [event, re] of EVENTS) {
      let n: number | null = null;
      for (const s of sentences) {
        const before = s.match(new RegExp(`([\\d,]+)\\s+(?:sessions?\\s+(?:for|of)\\s+)?${re.source}`, 'i'));
        const after = s.match(new RegExp(`${re.source}[^.;\\d]{0,45}?([\\d,]+)\\s*(?:sessions?|clicks?|times)?`, 'i'));
        const m = before ?? after;
        if (m) { n = parseFloat(m[1].replace(/,/g, '')); break; }
      }
      if (n != null && Number.isFinite(n)) leads.push({ event, sessions: n, isEnquiry: !/cart|purchase|checkout|download|scroll/i.test(event) });
    }
  }
  if (!regions.length) {
    for (const s of sentences) {
      const top = s.match(/([A-Z][A-Za-z ]{2,30}?)\s+(?:recorded|generated|had|contributed)\s+the highest[^\d]*?([\d,]+)/);
      if (!top) continue;
      regions.push({ region: top[1].trim(), sessions: parseFloat(top[2].replace(/,/g, '')) });
      for (const m of s.matchAll(/([A-Z][A-Za-z ]{2,30}?)\s*\(([\d,]+)\)/g)) {
        const name = m[1].replace(/^(followed by|and)\s+/i, '').trim();
        regions.push({ region: name, sessions: parseFloat(m[2].replace(/,/g, '')) });
      }
      break;
    }
  }

  // ---- backlinks: website + live link only; login columns are never read
  const backlinks: BacklinkRow[] = [];
  const blSheet = sheetBy(/backlink|off page|submission/);
  const blT = findTableAnywhere(blSheet ? [blSheet, ...grids.filter((g) => g !== blSheet)] : grids, [
    { key: 'site', test: /^(website|site|domain)( link| name| url)?$|^platform$/ },
    { key: 'link', test: /^(live |submission |backlink |profile )?(link|url)s?$|^live link/, optional: true },
    { key: 'type', test: /^type$|^category$/, optional: true },
  ], { preferSheet: /backlink/ });
  if (blT) {
    const secret = blT.extra.filter((x) => /mail|user|pass|login|pwd/.test(x.header));
    if (secret.length) ctx.warn(blT.grid.name, `Columns ${secret.map((x) => `"${x.header}"`).join(', ')} were ignored and are not stored. Please remove logins and passwords from this sheet.`);
    const TYPE_FIX: [RegExp, string][] = [
      [/class?i?fi?e?ld|classified/, 'Classified Submission'], [/article/, 'Article Submission'], [/pdf|ppt/, 'PDF / PPT'],
      [/profile/, 'Profile Submission'], [/guest/, 'Guest Post'], [/director/, 'Directory'], [/bookmark/, 'Social Bookmark'],
    ];
    const fixType = (s: string) => TYPE_FIX.find(([re]) => re.test(norm(s)))?.[1] ?? (s || 'Other');
    // section headings above the table (old layout) start the first type
    let section = '';
    for (let r = blT.headerRow - 1; r >= 0 && !section; r--) {
      const t = firstText(blT.grid.rows[r] ?? []);
      if (t && !/^backlinks?$/i.test(t)) section = fixType(t);
    }
    const emailish = /[\w.+-]+@[\w-]+\.[a-z]{2,}/i;
    let dropped = 0;
    let blanks = 0;
    let extraCells = 0;
    const known = new Set(Object.values(blT.cols));
    for (let r = blT.headerRow + 1; r < blT.grid.rows.length; r++) {
      const cells = blT.grid.rows[r] ?? [];
      if (isBlankRow(cells)) { if (++blanks >= 8) break; continue; }
      blanks = 0;
      const site = txt(cellOf(blT, cells, 'site'));
      const link = txt(cellOf(blT, cells, 'link'));
      const nonEmpty = cells.map(txt).filter(Boolean);
      // a row with one short text and no URL is a section heading ("Article Submission")
      if (nonEmpty.length === 1 && !/https?:|www\.|\.[a-z]{2,}\//i.test(nonEmpty[0]) && nonEmpty[0].length < 40 && !/^\d+$/.test(nonEmpty[0])) {
        section = fixType(nonEmpty[0]);
        continue;
      }
      if (/^s\.? ?no\.?$|^sr/i.test(norm(nonEmpty[0] ?? '')) || norm(site) === 'website link') continue; // repeated header
      if (!site && !link) continue;
      if (emailish.test(site) || emailish.test(link)) { dropped++; continue; }
      if (cells.some((c, i) => i > 0 && !known.has(i) && txt(c) !== '' && !/^\d+$/.test(txt(c)))) extraCells++;
      const type = blT.cols.type !== undefined ? fixType(txt(cellOf(blT, cells, 'type'))) : section || 'Other';
      let host = site || link;
      try { host = new URL(/^https?:\/\//i.test(host) ? host : `https://${host}`).hostname; } catch { /* keep text */ }
      backlinks.push({ type, website: host.replace(/^www\./i, ''), link: /^https?:\/\//i.test(link) ? link : link ? `https://${link.replace(/^\/\//, '')}` : '' });
    }
    if (dropped) ctx.warn(blT.grid.name, `${dropped} backlink row(s) contained an email address and were skipped.`);
    if (extraCells && !secret.length) ctx.warn(blT.grid.name, `${extraCells} backlink row(s) had text in extra columns; only the website and link were kept. If those were logins, please remove them from the sheet.`);
  }

  // ---- highlights: template Type/Text table, or paragraphs under "Performance Highlights"
  const highlights: HighlightRow[] = [];
  const hlSheet = sheetBy(/^highlights?$/);
  const hlT = hlSheet ? findTable(hlSheet, [{ key: 'type', test: /^type$/ }, { key: 'text', test: /^text$|^highlight|^point/ }]) : null;
  if (hlT) {
    for (const { cells } of dataRows(hlT)) {
      const body = txt(cellOf(hlT, cells, 'text'));
      if (!body) continue;
      const t = txt(cellOf(hlT, cells, 'type'));
      highlights.push({ type: (['Highlight', 'Action Plan', 'Note'].find((x) => norm(x) === norm(t)) ?? 'Highlight') as HighlightRow['type'], text: body });
    }
  } else {
    for (const g of grids) {
      g.rows.forEach((row, r) => {
        const head = firstText(row);
        if (!/^performance highlights?(?!.*(lead|quer))/i.test(head) && !/^(key )?highlights$/i.test(head) && !/^action plan|^next steps|^recommendations?$/i.test(head)) return;
        const isPlan = /action plan|next steps|recommendation/i.test(head);
        for (let k = r + 1, blanks = 0; k < g.rows.length; k++) {
          const line = firstText(g.rows[k] ?? []);
          if (!line) { if (++blanks >= 2) break; continue; }
          blanks = 0;
          if (line.length < 70 && !/[.:]/.test(line)) break; // next heading
          const clean = line.replace(/^\s*(\d+[.)]|[-•*])\s*/, '');
          if (/^overall performance\s*[:\-–]/i.test(clean)) highlights.push({ type: 'Note', text: clean.replace(/^overall performance\s*[:\-–]\s*/i, '') });
          else highlights.push({ type: isPlan ? 'Action Plan' : 'Highlight', text: clean });
        }
      });
    }
    // notes written beside the comparison table ("Note:- ...")
    for (const s of allText) if (/^note\s*[:\-–]+/i.test(s) && s.length > 15) highlights.push({ type: 'Note', text: s.replace(/^note\s*[:\-–]+\s*/i, '') });
  }

  // ---- converted-value notes, one line per sheet
  for (const [sheet, list] of ctx.converted) {
    ctx.warn(sheet, `${list.length} value(s) written like "${list[0].split(' → ')[0]}" were read as plain numbers (e.g. ${list[0]}).`);
  }

  // ---- what could not be found (warnings only)
  const hasSummary = Object.values(summary).some((v) => v.current != null || v.previous != null);
  if (!hasSummary && !keywords.length && !tracked.length) {
    return {
      report: null,
      errors: [{
        sheet: 'File',
        message: `No report data was found. The file has these sheets: ${sheetNames.map((n) => `"${n}"`).join(', ') || '(none)'}. ` +
          'Use the SEO report template, or a sheet with a Previous/Current comparison table and a keywords table (Query, Clicks, Impressions, Position).',
      }],
      warnings: ctx.warnings,
    };
  }
  if (!month) {
    ctx.err('Report month', 'The month could not be found in the file. Choose the month next to the file and upload again.');
    return { report: null, errors: ctx.errors, warnings: ctx.warnings };
  }
  const missing: string[] = [];
  if (!hasSummary) missing.push('headline numbers (impressions, clicks…)');
  if (!keywords.length) missing.push('keywords');
  if (!tracked.length) missing.push('tracked keyword ranks');
  if (!leads.length) missing.push('enquiries');
  if (!backlinks.length) missing.push('backlinks');
  if (missing.length) ctx.warn('Report', `Not found in this file, so these sections will be hidden: ${missing.join(', ')}.`);
  if (!clientName) ctx.warn('Report Info', 'No client name in the file.');

  return {
    report: {
      info: { clientName, website, reportMonth: month, periodStart, periodEnd, periodDays, preparedBy, summary: execSummary },
      summary, behaviour, keywords, tracked, leads, regions, topPages, backlinks, highlights,
    },
    errors: [],
    warnings: ctx.warnings,
  };
}
