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

export async function siteUrl() {
  const env = process.env.NEXT_PUBLIC_SITE_URL;
  if (env) return env.replace(/\/$/, '');
  const h = await headers();
  return `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`;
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
  errors: ParseIssue[];
  warnings: ParseIssue[];
  at: number;
}

export async function uploadAction(clientId: string, _prev: UploadState | null, formData: FormData): Promise<UploadState> {
  await requireAdmin();
  const at = Date.now();
  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) return { ok: false, errors: [{ sheet: '(file)', message: 'Choose an .xlsx file first.' }], warnings: [], at };
  if (!/\.xlsx$/i.test(file.name)) return { ok: false, errors: [{ sheet: '(file)', message: 'Only .xlsx files made from the template are accepted.' }], warnings: [], at };
  if (file.size > 4 * 1024 * 1024) return { ok: false, errors: [{ sheet: '(file)', message: 'File is larger than 4 MB (Vercel accepts at most 4.5 MB). Remove images or extra sheets and try again.' }], warnings: [], at };
  const client = await store.getClient(clientId);
  if (!client) return { ok: false, errors: [{ sheet: '(file)', message: 'Client not found.' }], warnings: [], at };

  const res = await parseReport(Buffer.from(await file.arrayBuffer()));
  if (!res.report) return { ok: false, errors: res.errors, warnings: res.warnings, at };
  const warnings = [...res.warnings];
  if (res.report.info.clientName.toLowerCase() !== client.name.toLowerCase()) {
    warnings.unshift({ sheet: 'Report Info', message: `This file is for "${res.report.info.clientName}" but you are uploading to "${client.name}". Check before publishing.` });
  }
  const month = res.report.info.reportMonth;
  const existing = await store.getReport(clientId, month);
  await store.saveDraft({ clientId, month, fileName: file.name, warnings: warnings.length, data: res.report });
  revalidatePath(`/admin/clients/${clientId}`);
  return { ok: true, month, replaced: !!existing, errors: [], warnings, at };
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
