import Link from 'next/link';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, verifySession } from '@/lib/auth';
import { logoutAction } from './actions';
import { AGENCY } from '@/lib/agency';

export const metadata = { title: 'SEO reports — admin' };


export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const loggedIn = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  return (
    <div className="a-app">
      {loggedIn && (
        <header className="a-top">
          <div className="a-top-inner">
            <Link href="/admin" className="a-brand">
              <b className="a-brand-name">{AGENCY}</b>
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
