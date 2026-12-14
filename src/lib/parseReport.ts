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
 * Reads a filled copy of templates/SEO_Report_Template.xlsx.
 * Header row is row 4 and data starts on row 5 in every data sheet (see scripts/make_template.py).
 * Hard problems go to `errors` (nothing is saved); fixable oddities go to `warnings`.
 */

const HEADER_ROW = 4;
const FIRST_ROW = 5;

type Cell = ExcelJS.CellValue;

function raw(v: Cell): unknown {
  if (v && typeof v === 'object') {
    if (v instanceof Date) return v;
    const o = v as unknown as Record<string, unknown>;
    if ('result' in o) return o.result;
    if ('richText' in o) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    if ('text' in o) return o.text;
    if ('hyperlink' in o) return o.hyperlink;
  }
  return v;
}

function text(v: Cell): string {
  const r = raw(v);
  if (r === null || r === undefined) return '';
  if (r instanceof Date) return r.toISOString().slice(0, 10);
  return String(r).trim();
}

class Ctx {
  errors: ParseIssue[] = [];
  warnings: ParseIssue[] = [];
  err(sheet: string, message: string, cell?: string) { this.errors.push({ sheet, cell, message }); }
  warn(sheet: string, message: string, cell?: string) { this.warnings.push({ sheet, cell, message }); }

  /** Parse a number, tolerating '331k', '2.28K', '35s', '0.7%', '5,400'. Empty -> null. */
  num(v: Cell, sheet: string, cell: string, label: string): Num {
    const r = raw(v);
    if (r === null || r === undefined || r === '') return null;
    if (typeof r === 'number') return Number.isFinite(r) ? r : null;
    let s = String(r).trim().replace(/−/g, '-');
    if (s === '' || s === '-' || /^n\/?a$/i.test(s)) return null;
    let mult = 1;
    const unitMatch = s.match(/^(-?[\d.,]+)\s*([kKmM]|sec|s|%)?$/);
    if (!unitMatch) {
      this.err(sheet, `${label}: "${s}" is not a number. Type a plain number like 331000.`, cell);
      return null;
    }
    let digits = unitMatch[1];
    const suffix = (unitMatch[2] || '').toLowerCase();
    if (digits.includes(',')) {
      // accept Western (5,400 / 1,234,567) or Indian (1,23,456) grouping only
      const ok = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(digits) || /^-?\d{1,2}(,\d{2})*,\d{3}(\.\d+)?$/.test(digits);
      if (!ok) {
        this.err(sheet, `${label}: "${s}" looks mistyped (commas in the wrong place). Did you mean ${digits.replace(/,/g, '')}?`, cell);
        return null;
      }
      digits = digits.replace(/,/g, '');
    }
    if (suffix === 'k') mult = 1_000;
    if (suffix === 'm') mult = 1_000_000;
    const n = parseFloat(digits) * mult;
    if (!Number.isFinite(n)) {
      this.err(sheet, `${label}: "${s}" is not a number.`, cell);
      return null;
    }
    if (suffix) this.warn(sheet, `${label}: read "${s}" as ${n}. Next time type the plain number.`, cell);
    return n;
  }
}

function findSheet(wb: ExcelJS.Workbook, name: string): ExcelJS.Worksheet | undefined {
  const want = name.toLowerCase().replace(/\s+/g, ' ').trim();
  return wb.worksheets.find((w) => w.name.toLowerCase().replace(/\s+/g, ' ').trim() === want);
}

function checkHeader(ctx: Ctx, ws: ExcelJS.Worksheet, expected: string[]) {
  const row = ws.getRow(HEADER_ROW);
  expected.forEach((h, i) => {
    const got = text(row.getCell(i + 1).value).toLowerCase();
    if (!got.startsWith(h.toLowerCase())) {
      ctx.err(ws.name, `Header in column ${String.fromCharCode(65 + i)} should be "${h}" but is "${got || '(empty)'}". Use the template without changing headers.`, `${String.fromCharCode(65 + i)}${HEADER_ROW}`);
    }
  });
}

function eachDataRow(ws: ExcelJS.Worksheet, fn: (row: ExcelJS.Row, n: number) => void) {
  for (let n = FIRST_ROW; n <= ws.rowCount; n++) {
    const row = ws.getRow(n);
    const vals = (row.values as Cell[]).slice(1).map(text);
    if (vals.every((v) => v === '')) continue;
    fn(row, n);
  }
}

export async function parseReport(buf: ArrayBuffer | Buffer): Promise<ParseResult> {
  const ctx = new Ctx();
  const wb = new ExcelJS.Workbook();
  try {
    // exceljs types want a Node Buffer; an ArrayBuffer works at runtime too
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    return { report: null, errors: [{ sheet: '(file)', message: 'This is not a valid .xlsx file.' }], warnings: [] };
  }

  const required = ['Report Info', 'Summary', 'Keywords', 'Tracked Keywords', 'Leads', 'Behaviour', 'Regions', 'Top Pages', 'Backlinks', 'Highlights'];
  const sheets: Record<string, ExcelJS.Worksheet | undefined> = {};
  for (const name of required) {
    sheets[name] = findSheet(wb, name);
    if (!sheets[name]) ctx.err(name, `Sheet "${name}" is missing. Start from the latest template.`);
  }
  if (ctx.errors.length) return { report: null, errors: ctx.errors, warnings: ctx.warnings };

  // ---- Report Info: label in A, value in B; key is matched by label text
  const infoWs = sheets['Report Info']!;
  const infoByLabel: Record<string, { v: Cell; addr: string }> = {};
  eachDataRow(infoWs, (row, n) => { infoByLabel[text(row.getCell(1).value).toLowerCase()] = { v: row.getCell(2).value, addr: `B${n}` }; });
  const info = (startsWith: string) => {
    const k = Object.keys(infoByLabel).find((l) => l.startsWith(startsWith));
    return k ? infoByLabel[k] : { v: null, addr: '' };
  };
  const month = text(info('report month').v).slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) ctx.err('Report Info', `Report month must look like 2026-12 (got "${month || '(empty)'}").`, info('report month').addr);
  const clientName = text(info('client name').v);
  if (!clientName) ctx.err('Report Info', 'Client name is empty.', info('client name').addr);
  const dateOrNull = (label: string) => {
    const t = text(info(label).v).slice(0, 10);
    if (!t) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) { ctx.warn('Report Info', `${label} should look like 2026-12-10 (got "${t}").`, info(label).addr); return null; }
    return t;
  };

  // ---- Summary
  const sumWs = sheets['Summary']!;
  checkHeader(ctx, sumWs, ['Key', 'Metric', 'Previous', 'Current']);
  const summary: MonthlyReport['summary'] = {};
  eachDataRow(sumWs, (row, n) => {
    const key = text(row.getCell(1).value);
    const def = SUMMARY_METRICS.find((m) => m.key === key);
    if (!def) { ctx.warn('Summary', `Unknown key "${key}" in row ${n} was ignored.`, `A${n}`); return; }
    let previous = ctx.num(row.getCell(3).value, 'Summary', `C${n}`, `${def.label} (previous)`);
    let current = ctx.num(row.getCell(4).value, 'Summary', `D${n}`, `${def.label} (current)`);
    if (def.key === 'ctr') {
      const fix = (v: Num, addr: string) => {
        if (v !== null && v > 0 && v < 0.1) { ctx.warn('Summary', `CTR ${v} looks like a fraction; read it as ${+(v * 100).toFixed(2)}%. Type 0.7 for 0.7%.`, addr); return +(v * 100).toFixed(4); }
        return v;
      };
      previous = fix(previous, `C${n}`); current = fix(current, `D${n}`);
    }
    summary[key] = { previous, current };
  });
  for (const k of ['impressions', 'clicks']) {
    if (summary[k]?.current == null) ctx.err('Summary', `Current ${k} is required.`);
  }
  const s = (k: string) => summary[k] ?? { previous: null, current: null };
  (['previous', 'current'] as const).forEach((p) => {
    const c = s('clicks')[p], i = s('impressions')[p];
    if (c != null && i != null && c > i) ctx.err('Summary', `Clicks (${c}) are higher than impressions (${i}) for the ${p} period.`);
    const pos = s('avg_position')[p];
    if (pos != null && (pos < 1 || pos > 100)) ctx.warn('Summary', `Average position ${pos} (${p}) is outside 1–100.`);
  });

  // ---- Keywords
  const kwWs = sheets['Keywords']!;
  checkHeader(ctx, kwWs, ['Query', 'Clicks', 'Impressions']);
  const keywords: KeywordRow[] = [];
  const seen = new Set<string>();
  eachDataRow(kwWs, (row, n) => {
    const q = text(row.getCell(1).value);
    if (!q) return;
    const clicks = ctx.num(row.getCell(2).value, 'Keywords', `B${n}`, `"${q}" clicks`) ?? 0;
    const impressions = ctx.num(row.getCell(3).value, 'Keywords', `C${n}`, `"${q}" impressions`) ?? 0;
    const position = ctx.num(row.getCell(5).value, 'Keywords', `E${n}`, `"${q}" position`);
    if (position == null) { ctx.warn('Keywords', `"${q}" has no position and was skipped.`, `E${n}`); return; }
    if (seen.has(q.toLowerCase())) { ctx.warn('Keywords', `"${q}" appears twice; the second row was skipped.`, `A${n}`); return; }
    seen.add(q.toLowerCase());
    keywords.push({ query: q, clicks, impressions, position, ctr: impressions ? +((clicks / impressions) * 100).toFixed(2) : 0 });
  });
  if (!keywords.length) ctx.warn('Keywords', 'No keywords found.');

  // ---- Tracked Keywords
  const trWs = sheets['Tracked Keywords']!;
  checkHeader(ctx, trWs, ['Keyword', 'Target URL', 'Page', 'Rank']);
  const tracked: TrackedRow[] = [];
  eachDataRow(trWs, (row, n) => {
    const keyword = text(row.getCell(1).value);
    if (!keyword) return;
    const page = ctx.num(row.getCell(3).value, 'Tracked Keywords', `C${n}`, `"${keyword}" page`);
    const rank = ctx.num(row.getCell(4).value, 'Tracked Keywords', `D${n}`, `"${keyword}" rank`);
    if (rank != null && (rank < 1 || rank > 10)) ctx.warn('Tracked Keywords', `"${keyword}" rank ${rank} should be 1–10 (rank on that page).`, `D${n}`);
    tracked.push({ keyword, targetUrl: text(row.getCell(2).value), page, rank, position: page != null && rank != null ? (page - 1) * 10 + rank : null });
  });

  // ---- Leads
  const ldWs = sheets['Leads']!;
  checkHeader(ctx, ldWs, ['Event', 'Sessions']);
  const leads: LeadRow[] = [];
  eachDataRow(ldWs, (row, n) => {
    const event = text(row.getCell(1).value);
    if (!event) return;
    const sessions = ctx.num(row.getCell(2).value, 'Leads', `B${n}`, `${event} sessions`);
    leads.push({ event, sessions, isEnquiry: !/^no$/i.test(text(row.getCell(3).value)) });
  });

  // ---- Behaviour
  const bhWs = sheets['Behaviour']!;
  const behaviour: Record<string, Num> = {};
  eachDataRow(bhWs, (row, n) => {
    const key = text(row.getCell(1).value);
    const def = BEHAVIOUR_METRICS.find((m) => m.key === key);
    if (!def) return;
    behaviour[key] = ctx.num(row.getCell(3).value, 'Behaviour', `C${n}`, def.label);
  });

  // ---- Regions
  const regions: RegionRow[] = [];
  eachDataRow(sheets['Regions']!, (row, n) => {
    const region = text(row.getCell(1).value);
    const v = ctx.num(row.getCell(2).value, 'Regions', `B${n}`, `${region} sessions`);
    if (region && v != null) regions.push({ region, sessions: v });
  });

  // ---- Top Pages
  const topPages: TopPageRow[] = [];
  eachDataRow(sheets['Top Pages']!, (row, n) => {
    const page = text(row.getCell(1).value);
    if (!page) return;
    topPages.push({
      page,
      views: ctx.num(row.getCell(2).value, 'Top Pages', `B${n}`, `${page} views`),
      activeUsers: ctx.num(row.getCell(3).value, 'Top Pages', `C${n}`, `${page} active users`),
      bounceRate: ctx.num(row.getCell(4).value, 'Top Pages', `D${n}`, `${page} bounce rate`),
    });
  });

  // ---- Backlinks (and a guard against leaked logins)
  const blWs = sheets['Backlinks']!;
  checkHeader(ctx, blWs, ['Type', 'Website', 'Live link']);
  const backlinks: BacklinkRow[] = [];
  eachDataRow(blWs, (row, n) => {
    const cells = [1, 2, 3, 4, 5, 6].map((c) => text(row.getCell(c).value));
    if (cells.slice(3).some((c) => c) || cells.some((c) => /@[\w-]+\.[a-z]{2,}/i.test(c) && !/^https?:/i.test(c))) {
      ctx.err('Backlinks', `Row ${n} has extra columns or an email address. Remove logins/passwords — clients see this sheet.`, `A${n}`);
      return;
    }
    const [type, website, link] = cells;
    if (!website && !link) return;
    backlinks.push({ type: type || 'Other', website: website.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''), link });
  });

  // ---- Highlights
  const highlights: HighlightRow[] = [];
  eachDataRow(sheets['Highlights']!, (row) => {
    const t = text(row.getCell(1).value);
    const body = text(row.getCell(2).value);
    if (!body) return;
    const type = (['Highlight', 'Action Plan', 'Note'].find((x) => x.toLowerCase() === t.toLowerCase()) ?? 'Highlight') as HighlightRow['type'];
    highlights.push({ type, text: body });
  });

  if (ctx.errors.length) return { report: null, errors: ctx.errors, warnings: ctx.warnings };

  const periodDays = ctx.num(info('days').v, 'Report Info', info('days').addr, 'Days in period');
  return {
    report: {
      info: {
        clientName,
        website: text(info('website').v),
        reportMonth: month,
        periodStart: dateOrNull('current period start'),
        periodEnd: dateOrNull('current period end'),
        periodDays,
        preparedBy: text(info('prepared by').v),
        summary: text(info('executive summary').v),
      },
      summary, behaviour, keywords, tracked, leads, regions, topPages, backlinks, highlights,
    },
    errors: ctx.errors,
    warnings: ctx.warnings,
  };
}
