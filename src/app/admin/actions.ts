'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { SESSION_COOKIE, verifySession } from '@/lib/auth';
import { parseReport } from '@/lib/parseReport';
import * as store from '@/lib/store';
import { extractImages } from '@/lib/images';
import type { MonthlyReport, ParseIssue } from '@/lib/types';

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

const MAX_UPLOAD = 40 * 1024 * 1024;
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

const emptyReport = (client: { name: string; website: string }, month: string): MonthlyReport => ({
  info: { clientName: client.name, website: client.website, reportMonth: month, periodStart: null, periodEnd: null, periodDays: null, preparedBy: '', summary: '', pdfOnly: true },
  summary: {}, behaviour: {}, keywords: [], tracked: [], leads: [], regions: [], topPages: [], backlinks: [], highlights: [],
});

/** Joins the pieces and reads the file: an Excel report (numbers + screenshots) or a PDF report. */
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
    if (buf.length > MAX_UPLOAD) return fail('The file is larger than 40 MB. Make the screenshots smaller and upload again.', at);
    const monthField = /^\d{4}-\d{2}$/.test(opts.month) ? opts.month : undefined;
    const isPdf = buf.subarray(0, 5).toString('latin1') === '%PDF-';
    const isZip = buf[0] === 0x50 && buf[1] === 0x4b;

    if (isPdf) {
      const month = monthField ?? (await store.listReportMeta(clientId)).map((r) => r.month).pop();
      if (!month) return { ...fail('For a PDF, choose the report month above, then upload again.', at), fileName };
      const existing = await store.getReport(clientId, month);
      if (!existing) await store.saveDraft({ clientId, month, fileName, warnings: 0, data: emptyReport(client, month) });
      await store.replaceAssets(clientId, month, 'pdf', [{ clientId, month, kind: 'pdf', source: 'pdf', title: fileName.replace(/\.pdf$/i, '') || 'Report', mime: 'application/pdf', sort: 0, data: buf }]);
      if (opts.publish) await store.publishReport(clientId, month);
      revalidatePath(`/admin/clients/${clientId}`);
      revalidatePath('/admin');
      const warnings: ParseIssue[] = monthField ? [] : [{ sheet: 'PDF', message: `No month was chosen, so the PDF was added to ${month}.` }];
      return { ok: true, month, replaced: !!existing, published: opts.publish, found: [{ label: 'PDF report', n: 1 }], fileName, errors: [], warnings, at };
    }
    if (!isZip || /\.(xls|ods|csv|numbers)$/i.test(fileName)) {
      return { ...fail('Upload an Excel file (.xlsx) or a PDF. In Google Sheets choose File → Download → Microsoft Excel (.xlsx).', at), fileName };
    }

    const res = await parseReport(buf, { month: monthField, clientName: client.name });
    if (!res.report) return { ok: false, errors: res.errors, warnings: res.warnings, at, fileName };
    const warnings = [...res.warnings];
    const fileClient = res.report.info.clientName.trim();
    if (fileClient && fileClient.toLowerCase() !== client.name.toLowerCase()) {
      warnings.unshift({ sheet: 'Client', message: `The file says "${fileClient}" but you are uploading to "${client.name}". Check before publishing.` });
    }
    const r = res.report;
    const month = r.info.reportMonth;
    const existing = await store.getReport(clientId, month);
    await store.saveDraft({ clientId, month, fileName, warnings: warnings.length, data: r });
    const images = await extractImages(buf);
    await store.replaceAssets(clientId, month, 'image', images.map((im) => ({ clientId, month, kind: 'image', source: im.source, title: im.title, mime: im.mime, sort: im.sort, data: im.data })));
    if (opts.publish) await store.publishReport(clientId, month);
    revalidatePath(`/admin/clients/${clientId}`);
    revalidatePath('/admin');
    const count = (s: string) => images.filter((i) => i.source === s).length;
    const found = ([
      ['headline number', Object.values(r.summary).filter((v) => v.current != null).length],
      ['keyword', r.keywords.length],
      ['tracked ranking', r.tracked.length],
      ['enquiry type', r.leads.length],
      ['region', r.regions.length],
      ['backlink', r.backlinks.length],
      ['highlight', r.highlights.length],
      ['GSC screenshot', count('gsc')],
      ['GA screenshot', count('ga')],
      ['Clarity screenshot', count('clarity')],
      ['other screenshot', count('other')],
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
