import Link from 'next/link';
import { listClients, listReportMeta, usingDatabase } from '@/lib/store';
import { monthLabel } from '@/lib/analytics';
import { createClientAction, siteUrl } from './actions';
import { CopyLink } from './AdminClient';

export const dynamic = 'force-dynamic';

export default async function AdminHome() {
  const clients = await listClients();
  const metas = await Promise.all(clients.map((c) => listReportMeta(c.id)));
  const base = await siteUrl();
  const totalPublished = metas.flat().filter((m) => m.status === 'published').length;
  const totalDrafts = metas.flat().filter((m) => m.status === 'draft').length;

  return (
    <main className="a-page">
      {!usingDatabase() && (
        <div className="a-alert a-alert-warn"><div className="a-alert-icon">i</div><div>Test mode: data is kept in a local file because DATABASE_URL is not set.</div></div>
      )}

      <div className="a-pagehead">
        <div>
          <h1>Clients</h1>
          <p>Upload each month’s report, check it, publish it, and share the client’s link.</p>
        </div>
        <a href="#add" className="a-btn a-btn-primary">+ Add client</a>
      </div>

      <div className="a-stats">
        <div className="a-stat"><span>{clients.length}</span>clients</div>
        <div className="a-stat"><span>{totalPublished}</span>published reports</div>
        <div className="a-stat"><span>{totalDrafts}</span>drafts waiting</div>
      </div>

      {clients.length === 0 ? (
        <div className="a-empty">
          <div className="a-empty-title">No clients yet</div>
          <p>Add your first client below. Each client gets one private link that always shows their latest reports.</p>
        </div>
      ) : (
        <div className="a-cards">
          {clients.map((c, i) => {
            const pub = metas[i].filter((m) => m.status === 'published');
            const drafts = metas[i].filter((m) => m.status === 'draft');
            const latest = pub[pub.length - 1];
            return (
              <div className="a-card a-client" key={c.id}>
                <Link href={`/admin/clients/${c.id}`} className="a-client-main">
                  <span className="a-avatar">{c.name.slice(0, 1).toUpperCase()}</span>
                  <span style={{ minWidth: 0 }}>
                    <span className="a-client-name">{c.name}</span>
                    <span className="a-client-site">{c.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') || 'no website'}</span>
                  </span>
                </Link>
                <div className="a-client-meta">
                  {latest ? <span className="a-pill a-pill-good">Live · {monthLabel(latest.month, true)}</span> : <span className="a-pill">Nothing published</span>}
                  {drafts.length > 0 && <span className="a-pill a-pill-warn">{drafts.length} draft{drafts.length > 1 ? 's' : ''}</span>}
                  <span className="a-pill a-pill-soft">{metas[i].length} month{metas[i].length === 1 ? '' : 's'}</span>
                </div>
                <div className="a-client-actions">
                  <Link href={`/admin/clients/${c.id}`} className="a-btn a-btn-sm a-btn-primary">Upload / manage</Link>
                  <CopyLink url={`${base}/r/${c.shareToken}`} compact />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <section className="a-card a-add" id="add">
        <h2>Add a client</h2>
        <form action={createClientAction} className="a-form-row">
          <label className="a-field"><span>Client name</span><input className="a-input" name="name" placeholder="e.g. Grafdoer" required /></label>
          <label className="a-field"><span>Website</span><input className="a-input" name="website" placeholder="grafdoer.com" /></label>
          <button className="a-btn a-btn-primary" type="submit">Add client</button>
        </form>
      </section>
    </main>
  );
}
