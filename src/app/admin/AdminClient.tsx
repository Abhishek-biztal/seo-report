'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import type { UploadState } from './actions';

export function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="row" style={{ alignItems: 'stretch' }}>
      <div className="copy" style={{ flex: 1, minWidth: 220 }}>{url}</div>
      <button type="button" className="btn btn-sm" onClick={async () => { await navigator.clipboard.writeText(url); setDone(true); setTimeout(() => setDone(false), 1500); }}>
        {done ? 'Copied ✓' : 'Copy link'}
      </button>
      <a className="btn btn-sm" href={url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>Open</a>
    </div>
  );
}

function SubmitBtn({ children, className = 'btn btn-primary' }: { children: React.ReactNode; className?: string }) {
  const { pending } = useFormStatus();
  return <button className={className} type="submit" disabled={pending}>{pending ? 'Working…' : children}</button>;
}

export function ConfirmButton({ action, label, confirmText, className = 'btn btn-sm' }: { action: () => Promise<void>; label: string; confirmText: string; className?: string }) {
  return (
    <form action={action} onSubmit={(e) => { if (!window.confirm(confirmText)) e.preventDefault(); }} style={{ display: 'inline' }}>
      <SubmitBtn className={className}>{label}</SubmitBtn>
    </form>
  );
}

export function UploadForm({ action, previewHref }: { action: (prev: UploadState | null, fd: FormData) => Promise<UploadState>; previewHref: string }) {
  const [state, formAction] = useActionState(action, null);
  return (
    <div className="stack">
      <form action={formAction} className="row">
        <input className="input" style={{ maxWidth: 420, padding: 7 }} type="file" name="file" accept=".xlsx" required />
        <SubmitBtn>Upload &amp; check</SubmitBtn>
      </form>
      {state && !state.ok && (
        <div className="notice" style={{ background: 'var(--bad-soft)', borderColor: '#f3c6c1', color: '#8a2219' }}>
          <b>Not saved — fix these in the Excel file and upload again:</b>
          <ul className="issues">{state.errors.map((e, i) => <li key={i}><b>{e.sheet}{e.cell ? ` ${e.cell}` : ''}:</b> {e.message}</li>)}</ul>
        </div>
      )}
      {state?.ok && (
        <div className="notice" style={{ background: 'var(--good-soft)', borderColor: '#b9e4d2', color: '#0c5c42' }}>
          <b>Saved as a draft for {state.month}{state.replaced ? ' (replaces the earlier upload for this month)' : ''}.</b>{' '}
          The client does not see it yet. <a href={`${previewHref}?m=${state.month}`} target="_blank" rel="noopener noreferrer">Preview it</a>, then press <b>Publish</b> in the table below.
        </div>
      )}
      {state && state.warnings.length > 0 && (
        <div className="notice">
          <b>{state.warnings.length} warning{state.warnings.length > 1 ? 's' : ''} (saved anyway — worth a look):</b>
          <ul className="issues">{state.warnings.slice(0, 25).map((e, i) => <li key={i}><b>{e.sheet}{e.cell ? ` ${e.cell}` : ''}:</b> {e.message}</li>)}</ul>
          {state.warnings.length > 25 && <p className="small" style={{ margin: 0 }}>…and {state.warnings.length - 25} more.</p>}
        </div>
      )}
    </div>
  );
}
