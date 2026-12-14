import 'server-only';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient as createSupabase, type SupabaseClient } from '@supabase/supabase-js';
import type { Client, MonthlyReport } from './types';

/**
 * Data access for clients and their monthly reports.
 *
 * - Production: Supabase (set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY). Schema: supabase/schema.sql.
 * - Local development: a JSON file at data/local/db.json, seeded from data/demo/*.json on first use.
 *
 * Reports are saved as 'draft' on upload and become visible on the client link only once 'published'.
 */

export type ReportStatus = 'draft' | 'published';

export interface StoredReport {
  clientId: string;
  month: string;
  status: ReportStatus;
  uploadedAt: string;
  fileName: string | null;
  warnings: number;
  data: MonthlyReport;
}

export interface ReportMeta extends Omit<StoredReport, 'data'> {}

export interface ClientWithMonths {
  client: Client;
  /** published months, oldest first */
  months: MonthlyReport[];
}

export const newShareToken = (name: string) =>
  `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'client'}-${randomBytes(9).toString('base64url')}`;

interface Backend {
  listClients(): Promise<Client[]>;
  getClient(id: string): Promise<Client | null>;
  getClientByToken(token: string): Promise<Client | null>;
  insertClient(c: Client): Promise<void>;
  updateClient(id: string, patch: Partial<Omit<Client, 'id'>>): Promise<void>;
  deleteClient(id: string): Promise<void>;
  listReports(clientId: string, opts?: { publishedOnly?: boolean; withData?: boolean }): Promise<StoredReport[]>;
  getReport(clientId: string, month: string): Promise<StoredReport | null>;
  upsertReport(r: StoredReport): Promise<void>;
  setStatus(clientId: string, month: string, status: ReportStatus): Promise<void>;
  deleteReport(clientId: string, month: string): Promise<void>;
}

// ---------------------------------------------------------------- Supabase
class SupabaseBackend implements Backend {
  constructor(private db: SupabaseClient) {}
  private static toClient(r: Record<string, unknown>): Client {
    return { id: String(r.id), name: String(r.name), website: String(r.website ?? ''), shareToken: String(r.share_token), logoUrl: (r.logo_url as string) ?? null };
  }
  private static toReport(r: Record<string, unknown>): StoredReport {
    return { clientId: String(r.client_id), month: String(r.month), status: r.status as ReportStatus, uploadedAt: String(r.uploaded_at), fileName: (r.file_name as string) ?? null, warnings: Number(r.warnings ?? 0), data: r.data as MonthlyReport };
  }
  private check<T>(res: { data: T; error: { message: string } | null }): T {
    if (res.error) throw new Error(`Database error: ${res.error.message}`);
    return res.data;
  }
  async listClients() { return (this.check(await this.db.from('clients').select('*').order('name')) ?? []).map(SupabaseBackend.toClient); }
  async getClient(id: string) { const d = this.check(await this.db.from('clients').select('*').eq('id', id).maybeSingle()); return d ? SupabaseBackend.toClient(d) : null; }
  async getClientByToken(t: string) { const d = this.check(await this.db.from('clients').select('*').eq('share_token', t).maybeSingle()); return d ? SupabaseBackend.toClient(d) : null; }
  async insertClient(c: Client) { this.check(await this.db.from('clients').insert({ id: c.id, name: c.name, website: c.website, share_token: c.shareToken, logo_url: c.logoUrl ?? null })); }
  async updateClient(id: string, p: Partial<Omit<Client, 'id'>>) {
    const row: Record<string, unknown> = {};
    if (p.name !== undefined) row.name = p.name;
    if (p.website !== undefined) row.website = p.website;
    if (p.shareToken !== undefined) row.share_token = p.shareToken;
    if (p.logoUrl !== undefined) row.logo_url = p.logoUrl;
    this.check(await this.db.from('clients').update(row).eq('id', id));
  }
  async deleteClient(id: string) { this.check(await this.db.from('clients').delete().eq('id', id)); }
  async listReports(clientId: string, opts: { publishedOnly?: boolean; withData?: boolean } = {}) {
    let q = this.db.from('reports').select(opts.withData ? '*' : 'client_id,month,status,uploaded_at,file_name,warnings').eq('client_id', clientId).order('month');
    if (opts.publishedOnly) q = q.eq('status', 'published');
    return (this.check(await q) as unknown as Record<string, unknown>[] ?? []).map(SupabaseBackend.toReport);
  }
  async getReport(clientId: string, month: string) {
    const d = this.check(await this.db.from('reports').select('*').eq('client_id', clientId).eq('month', month).maybeSingle());
    return d ? SupabaseBackend.toReport(d) : null;
  }
  async upsertReport(r: StoredReport) {
    this.check(await this.db.from('reports').upsert({ client_id: r.clientId, month: r.month, status: r.status, uploaded_at: r.uploadedAt, file_name: r.fileName, warnings: r.warnings, data: r.data }, { onConflict: 'client_id,month' }));
  }
  async setStatus(clientId: string, month: string, status: ReportStatus) { this.check(await this.db.from('reports').update({ status }).eq('client_id', clientId).eq('month', month)); }
  async deleteReport(clientId: string, month: string) { this.check(await this.db.from('reports').delete().eq('client_id', clientId).eq('month', month)); }
}

// ---------------------------------------------------------------- Local JSON file
interface LocalDb { clients: Client[]; reports: StoredReport[] }

class LocalBackend implements Backend {
  private file = join(process.cwd(), 'data', 'local', 'db.json');
  private read(): LocalDb {
    if (!existsSync(this.file)) {
      const db: LocalDb = { clients: [], reports: [] };
      const demoDir = join(process.cwd(), 'data', 'demo');
      if (existsSync(demoDir)) {
        for (const f of readdirSync(demoDir).filter((x) => x.endsWith('.json'))) {
          const raw = JSON.parse(readFileSync(join(demoDir, f), 'utf8')) as { client: Client; months: Record<string, MonthlyReport> };
          db.clients.push(raw.client);
          for (const [month, data] of Object.entries(raw.months)) {
            db.reports.push({ clientId: raw.client.id, month, status: 'published', uploadedAt: new Date().toISOString(), fileName: null, warnings: 0, data });
          }
        }
      }
      this.write(db);
      return db;
    }
    return JSON.parse(readFileSync(this.file, 'utf8')) as LocalDb;
  }
  private write(db: LocalDb) {
    mkdirSync(join(process.cwd(), 'data', 'local'), { recursive: true });
    writeFileSync(this.file, JSON.stringify(db));
  }
  async listClients() { return [...this.read().clients].sort((a, b) => a.name.localeCompare(b.name)); }
  async getClient(id: string) { return this.read().clients.find((c) => c.id === id) ?? null; }
  async getClientByToken(t: string) { return this.read().clients.find((c) => c.shareToken === t) ?? null; }
  async insertClient(c: Client) { const db = this.read(); db.clients.push(c); this.write(db); }
  async updateClient(id: string, p: Partial<Omit<Client, 'id'>>) {
    const db = this.read();
    db.clients = db.clients.map((c) => (c.id === id ? { ...c, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) } : c));
    this.write(db);
  }
  async deleteClient(id: string) { const db = this.read(); db.clients = db.clients.filter((c) => c.id !== id); db.reports = db.reports.filter((r) => r.clientId !== id); this.write(db); }
  async listReports(clientId: string, opts: { publishedOnly?: boolean; withData?: boolean } = {}) {
    return this.read().reports
      .filter((r) => r.clientId === clientId && (!opts.publishedOnly || r.status === 'published'))
      .sort((a, b) => a.month.localeCompare(b.month));
  }
  async getReport(clientId: string, month: string) { return this.read().reports.find((r) => r.clientId === clientId && r.month === month) ?? null; }
  async upsertReport(r: StoredReport) {
    const db = this.read();
    db.reports = db.reports.filter((x) => !(x.clientId === r.clientId && x.month === r.month));
    db.reports.push(r);
    this.write(db);
  }
  async setStatus(clientId: string, month: string, status: ReportStatus) {
    const db = this.read();
    db.reports.forEach((r) => { if (r.clientId === clientId && r.month === month) r.status = status; });
    this.write(db);
  }
  async deleteReport(clientId: string, month: string) { const db = this.read(); db.reports = db.reports.filter((r) => !(r.clientId === clientId && r.month === month)); this.write(db); }
}

let backend: Backend | null = null;
function db(): Backend {
  if (backend) return backend;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && key) {
    backend = new SupabaseBackend(createSupabase(url, key, { auth: { persistSession: false, autoRefreshToken: false } }));
  } else {
    if (process.env.NODE_ENV === 'production' && process.env.VERCEL) {
      throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in production.');
    }
    backend = new LocalBackend();
  }
  return backend;
}

export const usingSupabase = () => !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

// ---------------------------------------------------------------- public API
export async function getByShareToken(token: string): Promise<ClientWithMonths | null> {
  if (!token || token.length < 8) return null;
  const client = await db().getClientByToken(token);
  if (!client) return null;
  const reports = await db().listReports(client.id, { publishedOnly: true, withData: true });
  return { client, months: reports.map((r) => r.data) };
}

/** All months (drafts included) for the admin preview. */
export async function getForPreview(clientId: string): Promise<{ client: Client; months: MonthlyReport[]; drafts: string[] } | null> {
  const client = await db().getClient(clientId);
  if (!client) return null;
  const reports = await db().listReports(clientId, { withData: true });
  return { client, months: reports.map((r) => r.data), drafts: reports.filter((r) => r.status === 'draft').map((r) => r.month) };
}

export const listClients = () => db().listClients();
export const getClient = (id: string) => db().getClient(id);

export async function createClient(input: { name: string; website: string }): Promise<Client> {
  const c: Client = { id: randomUUID(), name: input.name.trim(), website: input.website.trim(), shareToken: newShareToken(input.name), logoUrl: null };
  await db().insertClient(c);
  return c;
}
export const updateClient = (id: string, patch: Partial<Omit<Client, 'id'>>) => db().updateClient(id, patch);
export const deleteClient = (id: string) => db().deleteClient(id);
export async function rotateShareToken(id: string) {
  const c = await db().getClient(id);
  if (!c) return;
  await db().updateClient(id, { shareToken: newShareToken(c.name) });
}

export async function listReportMeta(clientId: string): Promise<ReportMeta[]> {
  return (await db().listReports(clientId)).map(({ data: _d, ...meta }) => meta);
}
export const getReport = (clientId: string, month: string) => db().getReport(clientId, month);
export const saveDraft = (r: Omit<StoredReport, 'status' | 'uploadedAt'>) => db().upsertReport({ ...r, status: 'draft', uploadedAt: new Date().toISOString() });
export const publishReport = (clientId: string, month: string) => db().setStatus(clientId, month, 'published');
export const unpublishReport = (clientId: string, month: string) => db().setStatus(clientId, month, 'draft');
export const deleteReport = (clientId: string, month: string) => db().deleteReport(clientId, month);
