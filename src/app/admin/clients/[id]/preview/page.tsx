import { notFound } from 'next/navigation';
import { getForPreview } from '@/lib/store';
import { ReportView } from '@/components/ReportView';
import { monthLabel } from '@/lib/analytics';

export const dynamic = 'force-dynamic';

export default async function Preview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string }> }) {
  const { id } = await params;
  const { m } = await searchParams;
  const data = await getForPreview(id);
  if (!data) notFound();
  if (!data.months.length) {
    return (
      <main className="page" style={{ maxWidth: 620 }}>
        <h2>{data.client.name}: no month saved yet</h2>
        <p className="muted">Nothing has been saved for this client. Go back, choose the filled template (.xlsx) and press
          <b> Upload &amp; check</b>. A month is saved only when the green “Saved as a draft” box appears.</p>
        <p><a href={`/admin/clients/${id}`}>Back to admin</a></p>
      </main>
    );
  }
  const banner = (
    <div className="preview-banner">
      Preview — includes drafts{data.drafts.length ? ` (${data.drafts.map((d) => monthLabel(d, true)).join(', ')})` : ''}. The client sees published months only.{' '}
      <a href={`/admin/clients/${id}`}>Back to admin</a>
    </div>
  );
  return <ReportView client={data.client} months={data.months} m={m} banner={banner} />;
}
