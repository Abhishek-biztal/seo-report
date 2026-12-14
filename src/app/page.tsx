import Link from 'next/link';
import { listClients } from '@/lib/store';

export const dynamic = 'force-dynamic';

// Temporary index for the demo. Phase 2 replaces this with the admin panel (login required).
export default async function Home() {
  const clients = await listClients();
  return (
    <main className="page" style={{ maxWidth: 720 }}>
      <h2>SEO reports — demo</h2>
      <p className="muted">Each client has a secret share link. The admin panel for uploads comes in phase 2.</p>
      <div className="card">
        {clients.map((c) => (
          <p key={c.id}><b>{c.name}</b> — <Link href={`/r/${c.shareToken}`}>/r/{c.shareToken}</Link></p>
        ))}
      </div>
    </main>
  );
}
