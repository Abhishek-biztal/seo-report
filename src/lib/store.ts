import 'server-only';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import mysql, { type Pool, type RowDataPacket } from 'mysql2/promise';
import type { Client, MonthlyReport } from './types';

/**
 * Data access for clients and their monthly reports.
 *
 * - Production: MySQL / MariaDB (set DATABASE_URL=mysql://user:pass@host:3306/dbname). Schema: db/schema.sql.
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

/** image: taken from the Excel file (replaced on every Excel upload) · upload: added by hand in the admin · pdf */
export type AssetKind = 'image' | 'upload' | 'pdf';
export type AssetSource = 'gsc' | 'ga' | 'clarity' | 'other' | 'hidden' | 'pdf';
export interface AssetMeta {
  id: string;
  clientId: string;
  month: string;
  kind: AssetKind;
  source: AssetSource;
  title: string;
  mime: string;
  size: number;
  sort: number;
}
export interface NewAsset extends Omit<AssetMeta, 'id' | 'size'> { data: Buffer }

export interface ReportMeta extends Omit<StoredReport, 'data'> {}

export interface ClientWithMonths {
  client: Client;
  /** published months, oldest first */
  months: MonthlyReport[];
  /** screenshots and PDFs of those months */
  assets: AssetMeta[];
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
  listAssets(clientId: string): Promise<AssetMeta[]>;
  getAsset(id: string): Promise<(AssetMeta & { data: Buffer }) | null>;
  /** replaces every asset of this kind for the month */
  replaceAssets(clientId: string, month: string, kind: AssetKind, assets: NewAsset[]): Promise<void>;
  deleteAssets(clientId: string, month: string): Promise<void>;
  addAsset(a: NewAsset): Promise<void>;
  updateAsset(id: string, patch: { source?: AssetSource; title?: string }): Promise<void>;
  deleteAsset(id: string): Promise<void>;
  putChunk(uploadId: string, idx: number, data: Buffer): Promise<void>;
  /** joins the chunks of an upload and removes them */
  takeUpload(uploadId: string): Promise<Buffer | null>;
}

const CHUNK = 2 * 1024 * 1024;
const split = (b: Buffer) => { const out: Buffer[] = []; for (let i = 0; i < b.length; i += CHUNK) out.push(b.subarray(i, i + CHUNK)); return out.length ? out : [Buffer.alloc(0)]; };

// ---------------------------------------------------------------- MySQL
type Row = RowDataPacket & Record<string, unknown>;

const SCHEMA = [
  `
CREATE TABLE IF NOT EXISTS clients (
  id          CHAR(36)      NOT NULL PRIMARY KEY,
  name        VARCHAR(200)  NOT NULL,
  website     VARCHAR(500)  NOT NULL DEFAULT '',
  share_token VARCHAR(100)  NOT NULL,
  logo_url    VARCHAR(1000) NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY clients_share_token (share_token)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS reports (
  client_id   CHAR(36)     NOT NULL,
  month       CHAR(7)      NOT NULL,          -- YYYY-MM
  status      ENUM('draft','published') NOT NULL DEFAULT 'draft',
  uploaded_at DATETIME(3)  NOT NULL,          -- UTC
  file_name   VARCHAR(255) NULL,
  warnings    INT          NOT NULL DEFAULT 0,
  data        LONGTEXT     NOT NULL,          -- the parsed report as JSON
  PRIMARY KEY (client_id, month),
  KEY reports_client_status (client_id, status),
  CONSTRAINT reports_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS report_assets (
  id          CHAR(36)     NOT NULL PRIMARY KEY,
  client_id   CHAR(36)     NOT NULL,
  month       CHAR(7)      NOT NULL,
  kind        VARCHAR(10)  NOT NULL,          -- image | pdf
  source      VARCHAR(10)  NOT NULL,          -- gsc | ga | clarity | other | pdf
  title       VARCHAR(200) NOT NULL DEFAULT '',
  mime        VARCHAR(60)  NOT NULL,
  size        INT          NOT NULL DEFAULT 0,
  sort        INT          NOT NULL DEFAULT 0,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY report_assets_month (client_id, month),
  CONSTRAINT report_assets_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS asset_chunks (
  asset_id CHAR(36)  NOT NULL,
  idx      INT       NOT NULL,
  data     LONGBLOB  NOT NULL,                -- 2 MB pieces (keeps every row small)
  PRIMARY KEY (asset_id, idx),
  CONSTRAINT asset_chunks_asset FOREIGN KEY (asset_id) REFERENCES report_assets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS upload_chunks (
  upload_id  CHAR(36)  NOT NULL,
  idx        INT       NOT NULL,
  data       LONGBLOB  NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (upload_id, idx)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

class MysqlBackend implements Backend {
  private ready: Promise<void> | null = null;
  constructor(private pool: Pool) {}
  /** Creates the tables on first use (same as db/schema.sql), so nobody has to run SQL by hand. */
  private ensureSchema() {
    this.ready ??= (async () => { for (const q of SCHEMA) await this.pool.query(q); })().catch((e) => { this.ready = null; throw e; });
    return this.ready;
  }
  private static toClient(r: Row): Client {
    return { id: String(r.id), name: String(r.name), website: String(r.website ?? ''), shareToken: String(r.share_token), logoUrl: (r.logo_url as string | null) ?? null };
  }
  private static toReport(r: Row): StoredReport {
    const up = r.uploaded_at instanceof Date ? r.uploaded_at.toISOString() : String(r.uploaded_at);
    const data = r.data === undefined ? (undefined as unknown as MonthlyReport) : (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) as MonthlyReport;
    return { clientId: String(r.client_id), month: String(r.month), status: r.status as ReportStatus, uploadedAt: up, fileName: (r.file_name as string | null) ?? null, warnings: Number(r.warnings ?? 0), data };
  }
  private async rows(sql: string, params: unknown[] = []) {
    await this.ensureSchema();
    const [rows] = await this.pool.query<Row[]>(sql, params);
    return rows;
  }
  private async exec(sql: string, params: unknown[] = []) {
    await this.ensureSchema();
    await this.pool.execute(sql, params as (string | number | null)[]);
  }
  async listClients() { return (await this.rows('SELECT * FROM clients ORDER BY name')).map(MysqlBackend.toClient); }
  async getClient(id: string) { const [r] = await this.rows('SELECT * FROM clients WHERE id = ?', [id]); return r ? MysqlBackend.toClient(r) : null; }
  async getClientByToken(t: string) { const [r] = await this.rows('SELECT * FROM clients WHERE share_token = ? LIMIT 1', [t]); return r ? MysqlBackend.toClient(r) : null; }
  async insertClient(c: Client) {
    await this.exec('INSERT INTO clients (id, name, website, share_token, logo_url) VALUES (?, ?, ?, ?, ?)', [c.id, c.name, c.website, c.shareToken, c.logoUrl ?? null]);
  }
  async updateClient(id: string, p: Partial<Omit<Client, 'id'>>) {
    const cols: Record<string, unknown> = { name: p.name, website: p.website, share_token: p.shareToken, logo_url: p.logoUrl };
    const set = Object.entries(cols).filter(([, v]) => v !== undefined);
    if (!set.length) return;
    await this.exec(`UPDATE clients SET ${set.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`, [...set.map(([, v]) => v ?? null), id]);
  }
  async deleteClient(id: string) { await this.exec('DELETE FROM clients WHERE id = ?', [id]); } // reports go via ON DELETE CASCADE
  async listReports(clientId: string, opts: { publishedOnly?: boolean; withData?: boolean } = {}) {
    const cols = opts.withData ? '*' : 'client_id, month, status, uploaded_at, file_name, warnings';
    const where = opts.publishedOnly ? " AND status = 'published'" : '';
    return (await this.rows(`SELECT ${cols} FROM reports WHERE client_id = ?${where} ORDER BY month`, [clientId])).map(MysqlBackend.toReport);
  }
  async getReport(clientId: string, month: string) {
    const [r] = await this.rows('SELECT * FROM reports WHERE client_id = ? AND month = ?', [clientId, month]);
    return r ? MysqlBackend.toReport(r) : null;
  }
  async upsertReport(r: StoredReport) {
    await this.exec(
      `INSERT INTO reports (client_id, month, status, uploaded_at, file_name, warnings, data) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE status = VALUES(status), uploaded_at = VALUES(uploaded_at), file_name = VALUES(file_name), warnings = VALUES(warnings), data = VALUES(data)`,
      [r.clientId, r.month, r.status, new Date(r.uploadedAt).toISOString().slice(0, 23).replace('T', ' '), r.fileName, r.warnings, JSON.stringify(r.data)],
    );
  }
  async setStatus(clientId: string, month: string, status: ReportStatus) { await this.exec('UPDATE reports SET status = ? WHERE client_id = ? AND month = ?', [status, clientId, month]); }
  async deleteReport(clientId: string, month: string) {
    await this.exec('DELETE FROM reports WHERE client_id = ? AND month = ?', [clientId, month]);
    await this.deleteAssets(clientId, month);
  }
  private static toAsset(r: Row): AssetMeta {
    return { id: String(r.id), clientId: String(r.client_id), month: String(r.month), kind: r.kind as AssetKind, source: r.source as AssetSource, title: String(r.title ?? ''), mime: String(r.mime), size: Number(r.size ?? 0), sort: Number(r.sort ?? 0) };
  }
  async listAssets(clientId: string) {
    return (await this.rows('SELECT id, client_id, month, kind, source, title, mime, size, sort FROM report_assets WHERE client_id = ? ORDER BY month, sort', [clientId])).map(MysqlBackend.toAsset);
  }
  async getAsset(id: string) {
    const [r] = await this.rows('SELECT * FROM report_assets WHERE id = ?', [id]);
    if (!r) return null;
    const parts = await this.rows('SELECT data FROM asset_chunks WHERE asset_id = ? ORDER BY idx', [id]);
    return { ...MysqlBackend.toAsset(r), data: Buffer.concat(parts.map((p) => p.data as Buffer)) };
  }
  async replaceAssets(clientId: string, month: string, kind: AssetKind, assets: NewAsset[]) {
    await this.exec('DELETE FROM report_assets WHERE client_id = ? AND month = ? AND kind = ?', [clientId, month, kind]);
    for (const a of assets) await this.insertOne(a);
  }
  async deleteAssets(clientId: string, month: string) { await this.exec('DELETE FROM report_assets WHERE client_id = ? AND month = ?', [clientId, month]); }
  private async insertOne(a: NewAsset) {
    const id = randomUUID();
    await this.exec('INSERT INTO report_assets (id, client_id, month, kind, source, title, mime, size, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, a.clientId, a.month, a.kind, a.source, a.title.slice(0, 200), a.mime, a.data.length, a.sort]);
    let i = 0;
    for (const part of split(a.data)) await this.pool.query('INSERT INTO asset_chunks (asset_id, idx, data) VALUES (?, ?, ?)', [id, i++, part]);
  }
  async addAsset(a: NewAsset) { await this.insertOne(a); }
  async updateAsset(id: string, p: { source?: AssetSource; title?: string }) {
    if (p.source) await this.exec('UPDATE report_assets SET source = ? WHERE id = ?', [p.source, id]);
    if (p.title != null) await this.exec('UPDATE report_assets SET title = ? WHERE id = ?', [p.title.slice(0, 200), id]);
  }
  async deleteAsset(id: string) { await this.exec('DELETE FROM report_assets WHERE id = ?', [id]); }
  async putChunk(uploadId: string, idx: number, data: Buffer) {
    if (idx === 0) await this.exec('DELETE FROM upload_chunks WHERE created_at < (CURRENT_TIMESTAMP - INTERVAL 1 DAY)');
    await this.ensureSchema();
    await this.pool.query('REPLACE INTO upload_chunks (upload_id, idx, data) VALUES (?, ?, ?)', [uploadId, idx, data]);
  }
  async takeUpload(uploadId: string) {
    const parts = await this.rows('SELECT idx, data FROM upload_chunks WHERE upload_id = ? ORDER BY idx', [uploadId]);
    await this.exec('DELETE FROM upload_chunks WHERE upload_id = ?', [uploadId]);
    if (!parts.length || parts.some((p, i) => Number(p.idx) !== i)) return null;
    return Buffer.concat(parts.map((p) => p.data as Buffer));
  }
}

// ---------------------------------------------------------------- Local JSON file
interface LocalDb { clients: Client[]; reports: StoredReport[]; assets?: AssetMeta[] }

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
  async deleteClient(id: string) { const db = this.read(); db.assets = (db.assets ?? []).filter((a) => a.clientId !== id); db.clients = db.clients.filter((c) => c.id !== id); db.reports = db.reports.filter((r) => r.clientId !== id); this.write(db); }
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
  async deleteReport(clientId: string, month: string) {
    const db = this.read(); db.reports = db.reports.filter((r) => !(r.clientId === clientId && r.month === month)); this.write(db);
    await this.deleteAssets(clientId, month);
  }
  private dir(sub: string) { const d = join(process.cwd(), 'data', 'local', sub); mkdirSync(d, { recursive: true }); return d; }
  async listAssets(clientId: string) {
    return (this.read().assets ?? []).filter((a) => a.clientId === clientId).sort((a, b) => a.month.localeCompare(b.month) || a.sort - b.sort);
  }
  async getAsset(id: string) {
    const a = (this.read().assets ?? []).find((x) => x.id === id);
    const f = a && join(this.dir('assets'), a.id);
    return a && f && existsSync(f) ? { ...a, data: readFileSync(f) } : null;
  }
  async replaceAssets(clientId: string, month: string, kind: AssetKind, assets: NewAsset[]) {
    const db = this.read();
    const keep = (db.assets ?? []).filter((a) => !(a.clientId === clientId && a.month === month && a.kind === kind));
    for (const a of (db.assets ?? []).filter((x) => !keep.includes(x))) rmSync(join(this.dir('assets'), a.id), { force: true });
    for (const { data, ...a } of assets) {
      const id = randomUUID();
      writeFileSync(join(this.dir('assets'), id), data);
      keep.push({ ...a, id, size: data.length });
    }
    db.assets = keep; this.write(db);
  }
  async deleteAssets(clientId: string, month: string) {
    const db = this.read();
    for (const a of (db.assets ?? []).filter((x) => x.clientId === clientId && x.month === month)) rmSync(join(this.dir('assets'), a.id), { force: true });
    db.assets = (db.assets ?? []).filter((x) => !(x.clientId === clientId && x.month === month)); this.write(db);
  }
  async addAsset({ data, ...a }: NewAsset) {
    const db = this.read();
    const id = randomUUID();
    writeFileSync(join(this.dir('assets'), id), data);
    db.assets = [...(db.assets ?? []), { ...a, id, size: data.length }]; this.write(db);
  }
  async updateAsset(id: string, p: { source?: AssetSource; title?: string }) {
    const db = this.read();
    db.assets = (db.assets ?? []).map((a) => (a.id === id ? { ...a, ...(p.source ? { source: p.source } : {}), ...(p.title != null ? { title: p.title.slice(0, 200) } : {}) } : a));
    this.write(db);
  }
  async deleteAsset(id: string) {
    const db = this.read(); db.assets = (db.assets ?? []).filter((a) => a.id !== id); this.write(db);
    rmSync(join(this.dir('assets'), id), { force: true });
  }
  async putChunk(uploadId: string, idx: number, data: Buffer) { writeFileSync(join(this.dir('uploads'), `${uploadId}.${idx}`), data); }
  async takeUpload(uploadId: string) {
    const d = this.dir('uploads');
    const parts: Buffer[] = [];
    for (let i = 0; existsSync(join(d, `${uploadId}.${i}`)); i++) { parts.push(readFileSync(join(d, `${uploadId}.${i}`))); rmSync(join(d, `${uploadId}.${i}`)); }
    return parts.length ? Buffer.concat(parts) : null;
  }
}

let backend: Backend | null = null;
function db(): Backend {
  if (backend) return backend;
  const url = process.env.DATABASE_URL;
  if (url) {
    const u = new URL(url);
    // Query options some providers append (e.g. ?sslaccept=strict) are for other drivers; SSL is decided here instead.
    u.search = '';
    // SSL: on for known cloud hosts and when DATABASE_SSL=true; off when DATABASE_SSL=false (e.g. a cPanel server without SSL).
    const cloud = /(tidbcloud\.com|psdb\.cloud|aivencloud\.com|rds\.amazonaws\.com)$/i.test(u.hostname);
    const wantSsl = process.env.DATABASE_SSL ? process.env.DATABASE_SSL === 'true' : cloud;
    const ssl = wantSsl ? { rejectUnauthorized: true, minVersion: 'TLSv1.2' } : undefined;
    // Small pool: on Vercel every running function instance opens its own connections.
    const pool = mysql.createPool({ uri: u.toString(), ssl, connectionLimit: 3, maxIdle: 1, idleTimeout: 60_000, timezone: 'Z', dateStrings: false, charset: 'utf8mb4' });
    backend = new MysqlBackend(pool);
  } else {
    if (process.env.NODE_ENV === 'production' && process.env.VERCEL) {
      throw new Error('DATABASE_URL must be set in production.');
    }
    backend = new LocalBackend();
  }
  return backend;
}

export const usingDatabase = () => !!process.env.DATABASE_URL;

// ---------------------------------------------------------------- public API
export async function getByShareToken(token: string): Promise<ClientWithMonths | null> {
  if (!token || token.length < 8) return null;
  const client = await db().getClientByToken(token);
  if (!client) return null;
  // months that were uploaded as a PDF only are no longer shown
  const reports = (await db().listReports(client.id, { publishedOnly: true, withData: true })).filter((r) => !r.data.info.pdfOnly);
  const live = new Set(reports.map((r) => r.month));
  const assets = reports.length ? (await db().listAssets(client.id)).filter((a) => live.has(a.month)) : [];
  return { client, months: reports.map((r) => r.data), assets };
}

/** All months (drafts included) for the admin preview. */
export async function getForPreview(clientId: string): Promise<{ client: Client; months: MonthlyReport[]; drafts: string[]; assets: AssetMeta[] } | null> {
  const client = await db().getClient(clientId);
  if (!client) return null;
  const reports = await db().listReports(clientId, { withData: true });
  return { client, months: reports.map((r) => r.data), drafts: reports.filter((r) => r.status === 'draft').map((r) => r.month), assets: await db().listAssets(clientId) };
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

export const listAssets = (clientId: string) => db().listAssets(clientId);
export const replaceAssets = (clientId: string, month: string, kind: AssetKind, assets: NewAsset[]) => db().replaceAssets(clientId, month, kind, assets);
export const getAsset = (id: string) => db().getAsset(id);
export const addAsset = (a: NewAsset) => db().addAsset(a);
export const updateAsset = (id: string, patch: { source?: AssetSource; title?: string }) => db().updateAsset(id, patch);
export const deleteAsset = (id: string) => db().deleteAsset(id);
export const putUploadChunk = (uploadId: string, idx: number, data: Buffer) => db().putChunk(uploadId, idx, data);
export const takeUpload = (uploadId: string) => db().takeUpload(uploadId);

/** A file for the client link: only when it belongs to this link's client and its month is live (or the viewer is on the team). */
export async function getAssetForLink(token: string, id: string, isAdmin: boolean) {
  if (!token || token.length < 8 || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const client = await db().getClientByToken(token);
  if (!client) return null;
  const a = await db().getAsset(id);
  if (!a || a.clientId !== client.id) return null;
  const rep = await db().getReport(client.id, a.month);
  if (!rep || (rep.status !== 'published' && !isAdmin)) return null;
  return a;
}
