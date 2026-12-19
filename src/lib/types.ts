export type Unit = 'count' | 'percent' | 'position' | 'seconds' | 'number';

export interface MetricDef {
  key: string;
  label: string;
  unit: Unit;
  /** true when a smaller number is better (average position) */
  lowerIsBetter?: boolean;
}

export const SUMMARY_METRICS: MetricDef[] = [
  { key: 'impressions', label: 'Impressions', unit: 'count' },
  { key: 'clicks', label: 'Clicks', unit: 'count' },
  { key: 'ctr', label: 'Average CTR', unit: 'percent' },
  { key: 'avg_position', label: 'Average position', unit: 'position', lowerIsBetter: true },
  { key: 'ai_impressions', label: 'AI Overview impressions', unit: 'count' },
  { key: 'ai_clicks', label: 'AI Overview clicks', unit: 'count' },
  { key: 'image_impressions', label: 'Image search impressions', unit: 'count' },
  { key: 'image_clicks', label: 'Image search clicks', unit: 'count' },
  { key: 'image_position', label: 'Image search position', unit: 'position', lowerIsBetter: true },
  { key: 'active_users', label: 'Active users', unit: 'count' },
  { key: 'new_users', label: 'New users', unit: 'count' },
  { key: 'engagement_sec', label: 'Avg. engagement time', unit: 'seconds' },
];

export const BEHAVIOUR_METRICS: MetricDef[] = [
  { key: 'sessions', label: 'Sessions', unit: 'count' },
  { key: 'bot_sessions', label: 'Bot sessions excluded', unit: 'count' },
  { key: 'unique_users', label: 'Unique users', unit: 'count' },
  { key: 'new_user_sessions_pct', label: 'Sessions with new users', unit: 'percent' },
  { key: 'returning_sessions_pct', label: 'Sessions with returning users', unit: 'percent' },
  { key: 'pages_per_session', label: 'Pages per session', unit: 'number' },
  { key: 'scroll_depth_pct', label: 'Scroll depth', unit: 'percent' },
  { key: 'active_time_sec', label: 'Active time per session', unit: 'seconds' },
  { key: 'rage_clicks_pct', label: 'Rage clicks', unit: 'percent', lowerIsBetter: true },
  { key: 'dead_clicks_pct', label: 'Dead clicks', unit: 'percent', lowerIsBetter: true },
  { key: 'quick_backs_pct', label: 'Quick backs', unit: 'percent', lowerIsBetter: true },
  { key: 'excessive_scroll_pct', label: 'Excessive scrolling', unit: 'percent', lowerIsBetter: true },
];

export type Num = number | null;

export interface ReportInfo {
  clientName: string;
  website: string;
  /** YYYY-MM */
  reportMonth: string;
  periodStart: string | null;
  periodEnd: string | null;
  periodDays: number | null;
  preparedBy: string;
  summary: string;
  /** month uploaded as a PDF only (no Excel numbers) */
  pdfOnly?: boolean;
}

export interface KeywordRow { query: string; clicks: number; impressions: number; ctr: number; position: Num }
export interface TrackedRow { keyword: string; targetUrl: string; page: Num; rank: Num; position: Num }
export interface LeadRow { event: string; sessions: Num; isEnquiry: boolean }
export interface RegionRow { region: string; sessions: number }
export interface TopPageRow { page: string; views: Num; activeUsers: Num; bounceRate: Num }
export interface BacklinkRow { type: string; website: string; link: string }
/** A table from the file that the dashboard has no special section for; shown as it is in the tab it fits. */
export interface ExtraTable { title: string; sheet: string; tab: string; headers: string[]; rows: string[][] }
export interface HighlightRow { type: 'Highlight' | 'Action Plan' | 'Note'; text: string }

export interface MonthlyReport {
  info: ReportInfo;
  /** key -> [previous, current] */
  summary: Record<string, { previous: Num; current: Num }>;
  behaviour: Record<string, Num>;
  keywords: KeywordRow[];
  tracked: TrackedRow[];
  leads: LeadRow[];
  regions: RegionRow[];
  topPages: TopPageRow[];
  backlinks: BacklinkRow[];
  highlights: HighlightRow[];
  extras?: ExtraTable[];
}

export interface ParseIssue {
  sheet: string;
  cell?: string;
  message: string;
}

export interface ParseResult {
  report: MonthlyReport | null;
  errors: ParseIssue[];
  warnings: ParseIssue[];
}

export interface Client {
  id: string;
  name: string;
  website: string;
  /** secret share token used in /r/<token> */
  shareToken: string;
  logoUrl?: string | null;
}
