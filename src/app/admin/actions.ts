'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { SESSION_COOKIE, verifySession } from '@/lib/auth';
import { parseReport } from '@/lib/parseReport';
import * as store from '@/lib/store';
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

export async function uploadAction(clientId: string, _prev: UploadState | null, formData: FormData): Promise<UploadState> {
  await requireAdmin();
  const at = Date.now();
  try {
    const file = formData.get('file');
    if (!(file instanceof File) || file.size === 0) return fail('Choose an Excel file first.', at);
    if (/\.(xls|ods|csv|numbers)$/i.test(file.name)) {
      return fail('This is not an .xlsx file. In Google Sheets choose File → Download → Microsoft Excel (.xlsx); in Excel choose Save As → Excel Workbook (.xlsx).', at);
    }
    if (file.size > 4 * 1024 * 1024) return fail('The file is larger than 4 MB. Remove screenshots/images from the sheet (the numbers are enough) and upload again.', at);
    const client = await store.getClient(clientId);
    if (!client) return fail('This client no longer exists. Go back to the client list.', at);

    const monthField = String(formData.get('month') ?? '').trim();
    const res = await parseReport(Buffer.from(await file.arrayBuffer()), {
      month: /^\d{4}-\d{2}$/.test(monthField) ? monthField : undefined,
      clientName: client.name,
    });
    if (!res.report) return { ok: false, errors: res.errors, warnings: res.warnings, at, fileName: file.name };
    const warnings = [...res.warnings];
    const fileClient = res.report.info.clientName.trim();
    if (fileClient && fileClient.toLowerCase() !== client.name.toLowerCase()) {
      warnings.unshift({ sheet: 'Client', message: `The file says "${fileClient}" but you are uploading to "${client.name}". Check before publishing.` });
    }
    const r = res.report;
    const month = r.info.reportMonth;
    const existing = await store.getReport(clientId, month);
    await store.saveDraft({ clientId, month, fileName: file.name, warnings: warnings.length, data: r });
    const publish = formData.get('publish') === 'on';
    if (publish) await store.publishReport(clientId, month);
    revalidatePath(`/admin/clients/${clientId}`);
    revalidatePath('/admin');
    const found = ([
      ['headline number', Object.values(r.summary).filter((v) => v.current != null).length],
      ['keyword', r.keywords.length],
      ['tracked ranking', r.tracked.length],
      ['enquiry type', r.leads.length],
      ['region', r.regions.length],
      ['backlink', r.backlinks.length],
      ['highlight', r.highlights.length],
    ] as [string, number][]).filter(([, n]) => n > 0).map(([label, n]) => ({ label: n === 1 ? label : `${label}s`, n }));
    return { ok: true, month, replaced: !!existing, published: publish, found, fileName: file.name, errors: [], warnings, at };
  } catch (e) {
    console.error('upload failed', e);
    return fail('Something went wrong while saving. Please try again; if it keeps happening, send a screenshot of this message.', at);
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
