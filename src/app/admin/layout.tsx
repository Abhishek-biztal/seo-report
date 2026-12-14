import Link from 'next/link';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, verifySession } from '@/lib/auth';
import { logoutAction } from './actions';

export const metadata = { title: 'SEO reports — admin' };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const loggedIn = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  return (
    <>
      {loggedIn && (
        <div className="admin-bar">
          <div className="admin-bar-inner">
            <Link href="/admin">SEO reports · admin</Link>
            <div className="row">
              <a href="/SEO_Report_Template.xlsx" download style={{ fontWeight: 500 }}>Download template</a>
              <form action={logoutAction}><button className="btn btn-sm btn-ghost" type="submit">Log out</button></form>
            </div>
          </div>
        </div>
      )}
      {children}
    </>
  );
}
