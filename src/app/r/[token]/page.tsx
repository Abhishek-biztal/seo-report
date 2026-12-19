import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getByShareToken } from '@/lib/store';
import { ReportView } from '@/components/ReportView';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ m?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const data = await getByShareToken(token);
  return { title: data ? `${data.client.name} — SEO report` : 'SEO report', robots: { index: false, follow: false } };
}

export default async function ReportPage({ params, searchParams }: Props) {
  const { token } = await params;
  const { m } = await searchParams;
  const data = await getByShareToken(token);
  if (!data) notFound();
  if (!data.months.length) {
    // valid link, nothing published yet
    return (
      <main className="page" style={{ maxWidth: 560 }}>
        <h2>{data.client.name} — SEO report</h2>
        <p className="muted">The first monthly report is not published yet. Please check back soon.</p>
      </main>
    );
  }
  return <ReportView client={data.client} months={data.months} m={m} assets={data.assets} fileBase={`/r/${token}/file`} />;
}
