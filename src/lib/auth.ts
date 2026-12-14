/**
 * Admin session: one team login (ADMIN_USERNAME + ADMIN_PASSWORD) and an HMAC-signed cookie (SESSION_SECRET).
 * Uses Web Crypto so the same code runs in middleware (edge) and in server actions (node).
 */
export const SESSION_COOKIE = 'seo_admin';
const MAX_AGE_SEC = 60 * 60 * 24 * 7; // 7 days

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV !== 'production') return 'dev-only-session-secret-change-me-0123456789';
  throw new Error('SESSION_SECRET must be set (32+ characters).');
}

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

export async function makeSession(): Promise<{ value: string; maxAge: number }> {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE_SEC;
  return { value: `${exp}.${await hmac(String(exp))}`, maxAge: MAX_AGE_SEC };
}

export async function verifySession(value: string | undefined | null): Promise<boolean> {
  if (!value) return false;
  const [exp, sig] = value.split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return false;
  return safeEqual(sig, await hmac(exp));
}

export async function checkLogin(username: string, password: string): Promise<boolean> {
  const dev = process.env.NODE_ENV !== 'production';
  const realUser = process.env.ADMIN_USERNAME || 'admin';
  const realPass = process.env.ADMIN_PASSWORD ?? (dev ? 'admin' : '');
  if (!realPass) return false;
  // compare HMACs so length differences don't leak through timing; check both before answering
  const userOk = safeEqual(await hmac('u:' + username.trim().toLowerCase()), await hmac('u:' + realUser.trim().toLowerCase()));
  const passOk = safeEqual(await hmac('pw:' + password), await hmac('pw:' + realPass));
  return userOk && passOk;
}
