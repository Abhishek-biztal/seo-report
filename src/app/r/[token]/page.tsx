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
  if (!data || !data.months.length) notFound();
  return <ReportView client={data.client} months={data.months} m={m} />;
}
