import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getClient, listReportMeta } from '@/lib/store';
import { monthLabel } from '@/lib/analytics';
import {
  deleteClientAction, deleteReportAction, publishAction, rotateTokenAction, siteUrl, unpublishAction, updateClientAction, uploadAction,
} from '../../actions';
import { ConfirmButton, CopyLink, UploadForm } from '../../AdminClient';

export const dynamic = 'force-dynamic';

export default async function ClientAdmin({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const client = await getClient(id);
  if (!client) notFound();
  const reports = (await listReportMeta(id)).reverse();
  const shareUrl = `${await siteUrl()}/r/${client.shareToken}`;
  const published = reports.filter((r) => r.status === 'published').length;

  return (
    <main className="page">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <div className="small"><Link href="/admin">← All clients</Link></div>
          <h2 style={{ fontSize: 26, marginTop: 6 }}>{client.name}</h2>
          <div className="muted">{client.website}</div>
        </div>
        <Link className="btn" style={{ textDecoration: 'none' }} href={`/admin/clients/${id}/preview`} target="_blank">Preview dashboard (with drafts)</Link>
      </div>

      <div className="card">
        <h3>Client link</h3>
        <p className="muted small" style={{ margin: '4px 0 10px' }}>
          Send this to the client. It shows only published months{published ? '' : ' — nothing is published yet, so it shows a “not found” page'}. Anyone with the link can see the report.
        </p>
        <CopyLink url={shareUrl} />
        <div style={{ marginTop: 10 }}>
          <ConfirmButton action={rotateTokenAction.bind(null, id)} label="Make a new link" confirmText="The current link will stop working immediately. Continue?" />
          <span className="muted small" style={{ marginLeft: 8 }}>Use this if the link reached the wrong person.</span>
        </div>
      </div>

      <div className="card">
        <h3>Upload a month</h3>
        <p className="muted small" style={{ margin: '4px 0 10px' }}>
          Fill the <a href="/SEO_Report_Template.xlsx" download>template</a> and upload it. The file is checked first; if it passes it is saved as a draft.
          Uploading the same month again replaces it.
        </p>
        <UploadForm action={uploadAction.bind(null, id)} previewHref={`/admin/clients/${id}/preview`} />
      </div>

      <div className="card" style={{ padding: 0 }}>
        <div style={{ padding: '16px 18px 6px' }}><h3>Reports</h3></div>
        <table className="t">
          <thead><tr><th>Month</th><th>Status</th><th>Uploaded</th><th>File</th><th className="r">Warnings</th><th></th></tr></thead>
          <tbody>
            {reports.length === 0 && <tr><td colSpan={6} className="muted">No reports yet.</td></tr>}
            {reports.map((r) => (
              <tr key={r.month}>
                <td><b>{monthLabel(r.month)}</b></td>
                <td><span className={`status ${r.status}`}>{r.status === 'published' ? 'Published' : 'Draft'}</span></td>
                <td className="muted">{new Date(r.uploadedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}</td>
                <td className="muted">{r.fileName ?? '—'}</td>
                <td className="r">{r.warnings || '—'}</td>
                <td className="r">
                  <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                    <Link className="btn btn-sm" style={{ textDecoration: 'none' }} href={`/admin/clients/${id}/preview?m=${r.month}`} target="_blank">Preview</Link>
                    {r.status === 'draft'
                      ? <ConfirmButton className="btn btn-sm btn-primary" action={publishAction.bind(null, id, r.month)} label="Publish" confirmText={`Publish ${monthLabel(r.month)}? The client will see it on their link.`} />
                      : <ConfirmButton action={unpublishAction.bind(null, id, r.month)} label="Unpublish" confirmText={`Hide ${monthLabel(r.month)} from the client link?`} />}
                    <ConfirmButton className="btn btn-sm btn-danger" action={deleteReportAction.bind(null, id, r.month)} label="Delete" confirmText={`Delete ${monthLabel(r.month)} permanently?`} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <details className="card">
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Client settings</summary>
        <form action={updateClientAction.bind(null, id)} className="stack" style={{ marginTop: 12, maxWidth: 560 }}>
          <label className="field">Name<input className="input" name="name" defaultValue={client.name} required /></label>
          <label className="field">Website<input className="input" name="website" defaultValue={client.website} /></label>
          <label className="field">Logo URL (https, optional)<input className="input" name="logoUrl" defaultValue={client.logoUrl ?? ''} placeholder="https://…/logo.png" /></label>
          <div><button className="btn btn-primary" type="submit">Save</button></div>
        </form>
        <form action={deleteClientAction.bind(null, id)} className="row" style={{ marginTop: 22, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
          <span className="small">Delete this client and all its reports — type <b>{client.name}</b> to confirm:</span>
          <input className="input" name="confirm" style={{ maxWidth: 200 }} />
          <button className="btn btn-sm btn-danger" type="submit">Delete client</button>
        </form>
      </details>
    </main>
  );
}
