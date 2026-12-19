import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, checkLogin, makeSession } from '@/lib/auth';
import { AGENCY } from '@/lib/agency';

export const metadata = { title: 'Admin login' };

async function login(formData: FormData) {
  'use server';
  const ok = await checkLogin(String(formData.get('username') ?? ''), String(formData.get('password') ?? ''));
  const next = String(formData.get('next') ?? '/admin');
  if (!ok) {
    await new Promise((r) => setTimeout(r, 800)); // slow down guessing
    redirect(`/admin/login?error=1${next ? `&next=${encodeURIComponent(next)}` : ''}`);
  }
  const s = await makeSession();
  (await cookies()).set(SESSION_COOKIE, s.value, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: s.maxAge });
  redirect(next.startsWith('/admin') ? next : '/admin');
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  return (
    <main className="a-login">
      <div className="a-login-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/biztal-logo.png" alt={AGENCY} className="a-login-logo" width={150} height={67} />
        <h1>SEO reports</h1>
        <p>Team login. Clients don’t need this — they open their own link.</p>
        <form action={login} className="a-stack" style={{ marginTop: 18 }}>
          <input type="hidden" name="next" value={next ?? '/admin'} />
          <label className="a-field"><span>Username</span>
            <input className="a-input" type="text" name="username" autoComplete="username" autoFocus required /></label>
          <label className="a-field"><span>Password</span>
            <input className="a-input" type="password" name="password" autoComplete="current-password" required /></label>
          {error && <div className="a-alert a-alert-bad a-alert-sm"><div>Wrong username or password.</div></div>}
          <button className="a-btn a-btn-primary a-btn-block" type="submit">Log in</button>
        </form>
      </div>
    </main>
  );
}
