import Link from 'next/link';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, verifySession } from '@/lib/auth';
import { logoutAction } from './actions';

export const metadata = { title: 'SEO reports — admin' };

const AGENCY = process.env.NEXT_PUBLIC_AGENCY_NAME ?? 'biztalbox';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const loggedIn = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  return (
    <div className="a-app">
      {loggedIn && (
        <header className="a-top">
          <div className="a-top-inner">
            <Link href="/admin" className="a-brand">
              <span className="a-logo">{AGENCY.slice(0, 1).toUpperCase()}</span>
              <span><b>{AGENCY}</b> <span className="a-brand-sub">SEO reports</span></span>
            </Link>
            <nav className="a-top-nav">
              <Link href="/admin">Clients</Link>
              <a href="/SEO_Report_Template.xlsx" download>Template</a>
              <form action={logoutAction}><button className="a-top-logout" type="submit">Log out</button></form>
            </nav>
          </div>
        </header>
      )}
      {children}
    </div>
  );
}
