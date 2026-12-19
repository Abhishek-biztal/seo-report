'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { SESSION_COOKIE, verifySession } from '@/lib/auth';
import { parseReport } from '@/lib/parseReport';
import { parsePdfReport } from '@/lib/parsePdf';
import * as store from '@/lib/store';
import { extractImages } from '@/lib/images';
import type { ParseIssue } from '@/lib/types';

async function requireAdmin() {
  const ok = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!ok) redirect('/admin/login');
}

export async function logoutAction() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/admin/login');
}

/**
 * Base address for client links. Order: NEXT_PUBLIC_SITE_URL (only if it is a real https/http address),
 * then the Vercel production domain (deployment-specific *.vercel.app addresses can sit behind
 * Vercel's login wall, so they must never end up in a client link), then the address in use.
 */
export async function siteUrl() {
  const env = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim();
  if (/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(env)) return env.replace(/\/+$/, '');
  const prod = (process.env.VERCEL_PROJECT_PRODUCTION_URL ?? '').trim();
  if (prod) return `https://${prod.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
  const h = await headers();
  return `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('x-forwarded-host') ?? h.get('host')}`;
}

const cleanUrl = (u: string) => {
  const t = u.trim();
  if (!t) return '';
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
};

export async function createClientAction(formData: FormData) {
  await requireAdmin();
  const name = String(formData.get('name') ?? '').trim();
  if (!name) return;
  const c = await store.createClient({ name, website: cleanUrl(String(formData.get('website') ?? '')) });
  redirect(`/admin/clients/${c.id}`);
}

export async function updateClientAction(id: string, formData: FormData) {
  await requireAdmin();
  const name = String(formData.get('name') ?? '').trim();
  const logo = String(formData.get('logoUrl') ?? '').trim();
  await store.updateClient(id, {
    name: name || undefined,
    website: cleanUrl(String(formData.get('website') ?? '')),
    logoUrl: /^https:\/\//i.test(logo) ? logo : null,
  });
  revalidatePath(`/admin/clients/${id}`);
}

export async function rotateTokenAction(id: string) {
  await requireAdmin();
  await store.rotateShareToken(id);
  revalidatePath(`/admin/clients/${id}`);
}

export async function deleteClientAction(id: string, formData: FormData) {
  await requireAdmin();
  const c = await store.getClient(id);
  if (!c || String(formData.get('confirm') ?? '').trim() !== c.name) return;
  await store.deleteClient(id);
  redirect('/admin');
}

export interface UploadState {
  ok: boolean;
  month?: string;
  replaced?: boolean;
  /** shown on the client link straight away */
  published?: boolean;
  /** what was read from the file, e.g. [{ label: 'keywords', n: 1000 }] */
  found?: { label: string; n: number }[];
  fileName?: string;
  errors: ParseIssue[];
  warnings: ParseIssue[];
  at: number;
}

const fail = (message: string, at: number, sheet = 'File'): UploadState => ({ ok: false, errors: [{ sheet, message }], warnings: [], at });

const MAX_UPLOAD = 80 * 1024 * 1024;
const PIECE = 3 * 1024 * 1024 + 1024;

/** One piece of a file (files are sent in 3 MB pieces, so big Excel files with screenshots fit Vercel's request limit). */
export async function uploadChunkAction(clientId: string, uploadId: string, idx: number, fd: FormData): Promise<{ ok: boolean }> {
  await requireAdmin();
  const chunk = fd.get('chunk');
  if (!/^[0-9a-f-]{36}$/i.test(uploadId) || !Number.isInteger(idx) || idx < 0 || idx > MAX_UPLOAD / (3 * 1024 * 1024) + 1) return { ok: false };
  if (!(chunk instanceof Blob) || chunk.size > PIECE) return { ok: false };
  if (!(await store.getClient(clientId))) return { ok: false };
  await store.putUploadChunk(uploadId, idx, Buffer.from(await chunk.arrayBuffer()));
  return { ok: true };
}

const normName = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');
const normSite = (t: string) => t.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#\s]/)[0];
const sameName = (a: string, b: string) => { const x = normName(a), y = normName(b); return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x)))); };

/**
 * Stops one brand's report from going into another brand: the brand name or website in the file
 * (Report Info sheet), and the file name, must not point to a different client.
 * Returns the error to show, or null when the file belongs to this client.
 */
async function brandMismatch(client: { id: string; name: string; website: string }, fileBrand: string, fileSite: string, fileName: string): Promise<string | null> {
  const brand = fileBrand.trim();
  const site = normSite(fileSite || '');
  const mySite = normSite(client.website || '');
  const nameOk = brand ? sameName(brand, client.name) : null;
  const siteOk = site && mySite ? site === mySite : null;
  const label = [brand && `“${brand}”`, site].filter(Boolean).join(' / ');
  if (nameOk === false && siteOk !== true) return `This file is for ${label}, not ${client.name}. Upload it to the right client, or fix the brand name and website in the “Report Info” sheet.`;
  if (siteOk === false && nameOk !== true) return `This file is for the website ${site}, but ${client.name} is ${mySite}. Upload it to the right client, or fix the website in the “Report Info” sheet.`;
  // the file name names another client (e.g. "Woodver December SEO Report.xlsx" uploaded to Grafdoer)
  const fn = normName(fileName.replace(/\.(xlsx|pdf)$/i, ''));
  if (!fn.includes(normName(client.name))) {
    const other = (await store.listClients()).find((c) => c.id !== client.id && normName(c.name).length >= 4 && fn.includes(normName(c.name)));
    if (other && nameOk !== true && siteOk !== true) return `The file name says ${other.name}, but you are uploading to ${client.name}. Upload it to ${other.name} instead.`;
  }
  return null;
}

/** Joins the pieces and reads the Excel report (numbers + screenshots). */
export async function finishUploadAction(clientId: string, uploadId: string, opts: { fileName: string; month: string; publish: boolean }): Promise<UploadState> {
  await requireAdmin();
  const at = Date.now();
  const fileName = String(opts.fileName ?? '').slice(0, 200);
  try {
    if (!/^[0-9a-f-]{36}$/i.test(uploadId)) return fail('Upload failed. Please choose the file again.', at);
    const client = await store.getClient(clientId);
    if (!client) return fail('This client no longer exists. Go back to the client list.', at);
    const buf = await store.takeUpload(uploadId);
    if (!buf || !buf.length) return fail('The file did not arrive completely. Please try again.', at);
    if (buf.length > MAX_UPLOAD) return fail('The file is larger than 80 MB. Make it smaller and upload again.', at);
    const monthField = /^\d{4}-\d{2}$/.test(opts.month) ? opts.month : undefined;
    // PDF readers accept the %PDF header anywhere in the first 1 KB
    const isPdf = buf.subarray(0, 1024).toString('latin1').includes('%PDF-');
    const isZip = buf[0] === 0x50 && buf[1] === 0x4b;

    if (!isPdf && (!isZip || /\.(xls|ods|csv|numbers)$/i.test(fileName))) {
      return { ...fail('Upload an Excel file (.xlsx) or a PDF. In Google Sheets choose File → Download → Microsoft Excel (.xlsx).', at), fileName };
    }

    const res = isPdf
      ? await parsePdfReport(buf, { month: monthField, clientName: client.name })
      : await parseReport(buf, { month: monthField, clientName: client.name });
    if (!res.report) return { ok: false, errors: res.errors, warnings: res.warnings, at, fileName };
    const warnings = [...res.warnings];
    const mismatch = await brandMismatch(client, res.report.info.clientName, res.report.info.website, fileName);
    if (mismatch) return { ok: false, errors: [{ sheet: 'Client', message: mismatch }], warnings: [], at, fileName };
    const r = res.report;
    const month = r.info.reportMonth;
    const existing = await store.getReport(clientId, month);
    await store.saveDraft({ clientId, month, fileName, warnings: warnings.length, data: r });
    // pictures come out of the Excel file only; a PDF leaves the month's pictures as they are
    const images = isPdf ? [] : await extractImages(buf);
    if (!isPdf) await store.replaceAssets(clientId, month, 'image', images.map((im) => ({ clientId, month, kind: 'image', source: im.source, title: im.title, mime: im.mime, sort: im.sort, data: im.data })));
    if (opts.publish) await store.publishReport(clientId, month);
    revalidatePath(`/admin/clients/${clientId}`);
    revalidatePath('/admin');
    const count = (s: string) => images.filter((i) => i.source === s).length;
    if (count('other')) warnings.unshift({ sheet: 'Screenshots', message: `${count('other')} picture${count('other') > 1 ? 's' : ''} could not be matched to Search Console, Analytics or Clarity, so ${count('other') > 1 ? 'they are' : 'it is'} not shown yet. Choose the group in “Screenshots” below (or leave logos as they are).` });
    const found = ([
      ['headline number', Object.values(r.summary).filter((v) => v.current != null).length],
      ['keyword', r.keywords.length],
      ['tracked ranking', r.tracked.length],
      ['enquiry type', r.leads.length],
      ['region', r.regions.length],
      ['backlink', r.backlinks.length],
      ['highlight', r.highlights.length],
      ['other table', r.extras?.length ?? 0],
      ['GSC screenshot', count('gsc')],
      ['GA screenshot', count('ga')],
      ['Clarity screenshot', count('clarity')],
      ['ungrouped picture', count('other')],
    ] as [string, number][]).filter(([, n]) => n > 0).map(([label, n]) => ({ label: n === 1 ? label : `${label}s`, n }));
    return { ok: true, month, replaced: !!existing, published: opts.publish, found, fileName, errors: [], warnings, at };
  } catch (e) {
    console.error('upload failed', e);
    return { ...fail('Something went wrong while saving. Please try again; if it keeps happening, send a screenshot of this message.', at), fileName };
  }
}

export async function publishAction(clientId: string, month: string) {
  await requireAdmin();
  await store.publishReport(clientId, month);
  revalidatePath(`/admin/clients/${clientId}`);
}

export async function unpublishAction(clientId: string, month: string) {
  await requireAdmin();
  await store.unpublishReport(clientId, month);
  revalidatePath(`/admin/clients/${clientId}`);
}

export async function deleteReportAction(clientId: string, month: string) {
  await requireAdmin();
  await store.deleteReport(clientId, month);
  revalidatePath(`/admin/clients/${clientId}`);
}

// ---------------------------------------------------------------- screenshots (admin)
const SHOT_SOURCES = ['gsc', 'ga', 'clarity', 'hidden'] as const;
type ShotSource = (typeof SHOT_SOURCES)[number];

function imageMime(b: Buffer): string | null {
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 6 && b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Adds one screenshot by hand (sent in pieces with uploadChunkAction first). */
export async function addScreenshotAction(clientId: string, uploadId: string, opts: { month: string; source: string; fileName: string }): Promise<{ ok: boolean; error?: string }> {
  await requireAdmin();
  if (!/^[0-9a-f-]{36}$/i.test(uploadId) || !/^\d{4}-\d{2}$/.test(opts.month)) return { ok: false, error: 'Choose a month first.' };
  const source = (SHOT_SOURCES as readonly string[]).includes(opts.source) && opts.source !== 'hidden' ? (opts.source as ShotSource) : null;
  if (!source) return { ok: false, error: 'Choose Search Console, Analytics or Clarity.' };
  const report = await store.getReport(clientId, opts.month);
  if (!report) return { ok: false, error: 'Upload the Excel or PDF for this month first.' };
  const buf = await store.takeUpload(uploadId);
  if (!buf) return { ok: false, error: 'The image did not arrive completely. Please try again.' };
  if (buf.length > 20 * 1024 * 1024) return { ok: false, error: 'The image is larger than 20 MB.' };
  const mime = imageMime(buf);
  if (!mime) return { ok: false, error: 'Use a PNG, JPG, GIF or WEBP image.' };
  const existing = (await store.listAssets(clientId)).filter((a) => a.month === opts.month);
  await store.addAsset({ clientId, month: opts.month, kind: 'upload', source, title: String(opts.fileName ?? '').replace(/\.[a-z0-9]+$/i, '').slice(0, 200) || 'Screenshot', mime, sort: 1000 + existing.length, data: buf });
  revalidatePath(`/admin/clients/${clientId}`);
  return { ok: true };
}

/** Moves a screenshot to another group, or hides it from the client link. */
export async function setShotSourceAction(clientId: string, id: string, source: string) {
  await requireAdmin();
  if (!(SHOT_SOURCES as readonly string[]).includes(source)) return;
  const a = await store.getAsset(id);
  if (!a || a.clientId !== clientId || a.kind === 'pdf') return;
  await store.updateAsset(id, { source: source as ShotSource });
  revalidatePath(`/admin/clients/${clientId}`);
}

export async function deleteAssetAction(clientId: string, id: string) {
  await requireAdmin();
  const a = await store.getAsset(id);
  if (!a || a.clientId !== clientId) return;
  await store.deleteAsset(id);
  revalidatePath(`/admin/clients/${clientId}`);
}
