import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getClient, listAssets, listReportMeta } from '@/lib/store';
import { monthLabel } from '@/lib/analytics';
import {
  deleteClientAction, deleteReportAction, publishAction, rotateTokenAction, siteUrl, unpublishAction, updateClientAction,
} from '../../actions';
import { ActionButton, CopyLink, ScreenshotManager, UploadForm } from '../../AdminClient';

export const maxDuration = 120;
export const dynamic = 'force-dynamic';

export default async function ClientAdmin({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const client = await getClient(id);
  if (!client) notFound();
  const reports = (await listReportMeta(id)).reverse();
  const shots = (await listAssets(id)).filter((a) => a.kind !== 'pdf').map((a) => ({ id: a.id, month: a.month, kind: a.kind, source: a.source, title: a.title }));
  const shareUrl = `${await siteUrl()}/r/${client.shareToken}`;
  const published = reports.filter((r) => r.status === 'published');
  const site = client.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

  return (
    <main className="a-page">
      <Link href="/admin" className="a-back">← All clients</Link>
      <div className="a-pagehead">
        <div className="a-row" style={{ gap: 14 }}>
          <div>
            <h1>{client.name}</h1>
            <p>{site ? <a href={client.website} target="_blank" rel="noopener noreferrer">{site}</a> : 'No website set'}
              {' · '}{published.length ? `${published.length} month${published.length > 1 ? 's' : ''} live` : 'nothing live yet'}</p>
          </div>
        </div>
        <div className="a-row">
          {reports.length > 0 && <Link className="a-btn" href={`/admin/clients/${id}/preview`} target="_blank">Team preview ↗</Link>}
          {published.length > 0 && <a className="a-btn a-btn-primary" href={shareUrl} target="_blank" rel="noopener noreferrer">Open client report ↗</a>}
        </div>
      </div>

      <div className="a-grid-main">
        <div className="a-stack-lg">
          <section className="a-card">
            <div className="a-card-head">
              <div className="a-step">1</div>
              <div>
                <h2>Upload this month’s report</h2>
                <p>Upload the Excel (numbers + GSC / GA / Clarity screenshots) or a PDF. With the box below ticked it goes live on the client link straight away; untick it to keep it as a draft and check it first.</p>
              </div>
            </div>
            <UploadForm clientId={id} shareUrl={shareUrl} />
          </section>

          <section className="a-card">
            <div className="a-card-head">
              <div className="a-step">2</div>
              <div>
                <h2>Months</h2>
                <p>Publish a month to show it on the client link. Uploading the same month again replaces it.</p>
              </div>
            </div>
            {reports.length === 0 ? (
              <div className="a-empty a-empty-sm">No months uploaded yet. Upload the first report above.</div>
            ) : (
              <ul className="a-months">
                {reports.map((r) => (
                  <li key={r.month} className="a-month">
                    <div className="a-month-main">
                      <div className="a-month-name">{monthLabel(r.month)}</div>
                      <div className="a-month-sub">
                        Uploaded {new Date(r.uploadedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}
                        {r.fileName ? ` · ${r.fileName}` : ''}
                      </div>
                    </div>
                    <span className={`a-pill ${r.status === 'published' ? 'a-pill-good' : 'a-pill-warn'}`}>{r.status === 'published' ? '● Live' : 'Draft'}</span>
                    <div className="a-month-actions">
                      <Link className="a-btn a-btn-sm" href={`/admin/clients/${id}/preview?m=${r.month}`} target="_blank">Preview</Link>
                      {r.status === 'draft'
                        ? <ActionButton className="a-btn a-btn-sm a-btn-good" action={publishAction.bind(null, id, r.month)} label="Publish" pendingText="Publishing…" />
                        : <ActionButton action={unpublishAction.bind(null, id, r.month)} label="Unpublish" confirmText={`Hide ${monthLabel(r.month)} from the client link?`} />}
                      <ActionButton className="a-btn a-btn-sm a-btn-quiet" action={deleteReportAction.bind(null, id, r.month)} label="Delete" confirmText={`Delete ${monthLabel(r.month)} permanently?`} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="a-card">
            <div className="a-card-head">
              <div className="a-step">3</div>
              <div>
                <h2>Screenshots</h2>
                <p>Screenshots from the Excel file go into Search Console, Analytics or Clarity. Fix a wrong group here, hide one, or add more.</p>
              </div>
            </div>
            <ScreenshotManager clientId={id} token={client.shareToken} months={reports.map((r) => r.month)} shots={shots} />
          </section>
        </div>

        <aside className="a-stack-lg">
          <section className="a-card a-share">
            <div className="a-card-head">
              <div className="a-step">3</div>
              <div>
                <h2>Share with the client</h2>
                <p>{published.length ? 'This link shows every published month.' : 'Publish a month first; until then the link shows “not published yet”.'}</p>
              </div>
            </div>
            <CopyLink url={shareUrl} />
            <div className="a-share-foot">
              <span className="a-hint">Anyone with this link can view the report. No login needed.</span>
            </div>
            <div className="a-share-foot">
              <ActionButton action={rotateTokenAction.bind(null, id)} label="Make a new link" className="a-btn a-btn-sm a-btn-quiet" confirmText="The current link will stop working immediately. Continue?" />
              <span className="a-hint">Only if the link reached the wrong person.</span>
            </div>
          </section>

          <details className="a-card a-settings">
            <summary>Client settings</summary>
            <form action={updateClientAction.bind(null, id)} className="a-stack" style={{ marginTop: 14 }}>
              <label className="a-field"><span>Name</span><input className="a-input" name="name" defaultValue={client.name} required /></label>
              <label className="a-field"><span>Website</span><input className="a-input" name="website" defaultValue={client.website} /></label>
              <label className="a-field"><span>Logo URL (optional, https)</span><input className="a-input" name="logoUrl" defaultValue={client.logoUrl ?? ''} placeholder="https://…/logo.png" /></label>
              <div><button className="a-btn a-btn-primary a-btn-sm" type="submit">Save</button></div>
            </form>
            <form action={deleteClientAction.bind(null, id)} className="a-danger">
              <span>Delete this client and all months. Type <b>{client.name}</b> to confirm:</span>
              <div className="a-row">
                <input className="a-input" name="confirm" autoComplete="off" />
                <button className="a-btn a-btn-sm a-btn-danger" type="submit">Delete</button>
              </div>
            </form>
          </details>
        </aside>
      </div>
    </main>
  );
}
