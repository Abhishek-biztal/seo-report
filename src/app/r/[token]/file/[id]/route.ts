import { cookies } from 'next/headers';
import { SESSION_COOKIE, verifySession } from '@/lib/auth';
import { getAssetForLink } from '@/lib/store';

export const dynamic = 'force-dynamic';

const SAFE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf']);

/** A screenshot or PDF of a published month (drafts only for a signed-in team member). */
export async function GET(req: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  const isAdmin = await verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  const a = await getAssetForLink(token, id, isAdmin);
  if (!a || !SAFE.has(a.mime)) return new Response('Not found', { status: 404 });
  const download = new URL(req.url).searchParams.has('download');
  const ext = a.mime === 'application/pdf' ? 'pdf' : a.mime.split('/')[1].replace('jpeg', 'jpg');
  const name = `${(a.title || 'file').replace(/[^\w .-]+/g, '').trim().slice(0, 80) || 'file'}.${ext}`;
  return new Response(new Uint8Array(a.data), {
    headers: {
      'Content-Type': a.mime,
      'Content-Length': String(a.data.length),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${name}"`,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
