import { notFound } from 'next/navigation';
import { getForPreview } from '@/lib/store';
import { ReportView } from '@/components/ReportView';
import { monthLabel } from '@/lib/analytics';
import { siteUrl } from '../../../actions';

export const dynamic = 'force-dynamic';

export default async function Preview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string }> }) {
  const { id } = await params;
  const { m } = await searchParams;
  const data = await getForPreview(id);
  if (!data) notFound();
  if (!data.months.length) {
    return (
      <main className="a-page" style={{ maxWidth: 620 }}>
        <div className="a-empty">
          <div className="a-empty-title">{data.client.name}: no month uploaded yet</div>
          <p>Upload the Excel file on the client page. A month is saved when the green “saved as a draft” box appears.</p>
          <p><a className="a-btn a-btn-primary" href={`/admin/clients/${id}`}>Back to {data.client.name}</a></p>
        </div>
      </main>
    );
  }
  const shareUrl = `${await siteUrl()}/r/${data.client.shareToken}`;
  const banner = (
    <div className="preview-banner">
      Team preview (needs login{data.drafts.length ? `, includes drafts: ${data.drafts.map((d) => monthLabel(d, true)).join(', ')}` : ''}). Do not send this page; send the{' '}
      <a href={shareUrl} target="_blank" rel="noopener noreferrer">public client link ↗</a> instead.{' '}
      <a href={`/admin/clients/${id}`}>Back to admin</a>
    </div>
  );
  return <ReportView client={data.client} months={data.months} m={m} banner={banner} assets={data.assets} fileBase={`/r/${data.client.shareToken}/file`} />;
}
