import Link from 'next/link';
import { listClients, listReportMeta, usingSupabase } from '@/lib/store';
import { monthLabel } from '@/lib/analytics';
import { createClientAction } from './actions';

export const dynamic = 'force-dynamic';

export default async function AdminHome() {
  const clients = await listClients();
  const metas = await Promise.all(clients.map((c) => listReportMeta(c.id)));
  return (
    <main className="page">
      {!usingSupabase() && (
        <div className="notice">Running on the local file store (no Supabase keys set). Fine for testing; set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before going live.</div>
      )}
      <section className="section">
        <div className="section-head"><h2>Clients</h2><p>Open a client to upload a month, preview it and publish it to their link.</p></div>
        <div className="card" style={{ padding: 0 }}>
          <table className="t">
            <thead><tr><th>Client</th><th>Website</th><th>Latest published</th><th>Drafts</th><th></th></tr></thead>
            <tbody>
              {clients.length === 0 && <tr><td colSpan={5} className="muted">No clients yet — add the first one below.</td></tr>}
              {clients.map((c, i) => {
                const pub = metas[i].filter((m) => m.status === 'published');
                const drafts = metas[i].filter((m) => m.status === 'draft').length;
                return (
                  <tr key={c.id}>
                    <td><Link href={`/admin/clients/${c.id}`}><b>{c.name}</b></Link></td>
                    <td className="muted">{c.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</td>
                    <td>{pub.length ? monthLabel(pub[pub.length - 1].month) : <span className="muted">—</span>}</td>
                    <td>{drafts ? <span className="status draft">{drafts} draft{drafts > 1 ? 's' : ''}</span> : <span className="muted">—</span>}</td>
                    <td className="r"><Link className="btn btn-sm" style={{ textDecoration: 'none' }} href={`/admin/clients/${c.id}`}>Open</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section className="section">
        <div className="card" style={{ maxWidth: 640 }}>
          <h3>Add a client</h3>
          <form action={createClientAction} className="stack" style={{ marginTop: 10 }}>
            <label className="field">Client name<input className="input" name="name" placeholder="Grafdoer" required /></label>
            <label className="field">Website<input className="input" name="website" placeholder="https://grafdoer.com/" /></label>
            <div><button className="btn btn-primary" type="submit">Add client</button></div>
          </form>
        </div>
      </section>
    </main>
  );
}
