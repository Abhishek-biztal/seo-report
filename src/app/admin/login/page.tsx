import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, checkLogin, makeSession } from '@/lib/auth';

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
    <main className="page" style={{ maxWidth: 420, paddingTop: 80 }}>
      <div className="card">
        <h2>SEO reports — admin</h2>
        <p className="muted small">Team login. Clients use their own share links and never need this.</p>
        <form action={login} style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
          <input type="hidden" name="next" value={next ?? '/admin'} />
          <input className="input" style={{ maxWidth: 'none' }} type="text" name="username" placeholder="Username" autoComplete="username" autoFocus required />
          <input className="input" style={{ maxWidth: 'none' }} type="password" name="password" placeholder="Password" autoComplete="current-password" required />
          {error && <p className="bad-text small" style={{ margin: 0 }}>Wrong username or password.</p>}
          <button className="btn btn-primary" type="submit">Log in</button>
        </form>
      </div>
    </main>
  );
}
