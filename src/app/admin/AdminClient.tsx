'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { publishAction, type UploadState } from './actions';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (ym: string) => { const [y, m] = ym.split('-'); return `${MONTHS[+m - 1]} ${y}`; };

export function CopyLink({ url, compact = false }: { url: string; compact?: boolean }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); } catch {
      const t = document.createElement('textarea'); t.value = url; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
    }
    setDone(true); setTimeout(() => setDone(false), 1600);
  };
  if (compact) return <button type="button" className="a-btn a-btn-sm" onClick={copy}>{done ? '✓ Copied' : 'Copy link'}</button>;
  return (
    <div className="a-linkbox">
      <span className="a-linkbox-url" title={url}>{url}</span>
      <button type="button" className="a-btn a-btn-primary a-btn-sm" onClick={copy}>{done ? '✓ Copied' : 'Copy link'}</button>
      <a className="a-btn a-btn-sm" href={url} target="_blank" rel="noopener noreferrer">Open ↗</a>
    </div>
  );
}

function SubmitBtn({ children, className = 'a-btn a-btn-primary', pendingText = 'Working…' }: { children: React.ReactNode; className?: string; pendingText?: string }) {
  const { pending } = useFormStatus();
  return <button className={className} type="submit" disabled={pending}>{pending ? <><span className="a-spin" /> {pendingText}</> : children}</button>;
}

/** A one-button form; asks first when confirmText is given. */
export function ActionButton({ action, label, confirmText, className = 'a-btn a-btn-sm', pendingText = '…' }: { action: () => Promise<void>; label: string; confirmText?: string; className?: string; pendingText?: string }) {
  return (
    <form action={action} onSubmit={(e) => { if (confirmText && !window.confirm(confirmText)) e.preventDefault(); }} style={{ display: 'inline' }}>
      <SubmitBtn className={className} pendingText={pendingText}>{label}</SubmitBtn>
    </form>
  );
}
/** kept for older imports */
export const ConfirmButton = ActionButton;

function recentMonths(n = 18) {
  const out: string[] = [];
  const d = new Date();
  for (let i = 0; i < n; i++) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

function UploadFields({ fileName, setFileName, formRef }: { fileName: string; setFileName: (s: string) => void; formRef: React.RefObject<HTMLFormElement | null> }) {
  const { pending } = useFormStatus();
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const pick = (files: FileList | null) => {
    if (!files?.length || !inputRef.current) return;
    if (inputRef.current.files !== files) {
      const dt = new DataTransfer();
      dt.items.add(files[0]);
      inputRef.current.files = dt.files;
    }
    setFileName(files[0].name);
    formRef.current?.requestSubmit();
  };
  return (
    <>
      <label
        className={`a-drop${drag ? ' is-drag' : ''}${pending ? ' is-busy' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); if (!pending) pick(e.dataTransfer.files); }}
      >
        <input ref={inputRef} type="file" name="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden disabled={pending}
          onChange={(e) => pick(e.currentTarget.files)} />
        {pending ? (
          <>
            <span className="a-spin a-spin-lg" />
            <div className="a-drop-title">Reading {fileName || 'your file'}…</div>
            <div className="a-drop-sub">Checking every sheet. This takes a few seconds.</div>
          </>
        ) : (
          <>
            <div className="a-drop-icon" aria-hidden>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M20 16v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-3" /></svg>
            </div>
            <div className="a-drop-title">Drop the Excel file here, or <u>click to choose</u></div>
            <div className="a-drop-sub">Your Google Sheet (File → Download → Microsoft Excel .xlsx) or the SEO template</div>
          </>
        )}
      </label>
    </>
  );
}

export function UploadForm({ action, clientId, shareUrl }: { action: (prev: UploadState | null, fd: FormData) => Promise<UploadState>; clientId: string; shareUrl?: string }) {
  const [state, formAction] = useActionState(action, null);
  const [fileName, setFileName] = useState('');
  const [showWarnings, setShowWarnings] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => { setShowWarnings(false); }, [state?.at]);
  const months = recentMonths();

  return (
    <div className="a-stack">
      <form ref={formRef} action={formAction} className="a-stack">
        <div className="a-upload-opts">
          <label className="a-inline-field">
            <span>Report month</span>
            <select name="month" className="a-select" defaultValue="">
              <option value="">Detect from the file</option>
              {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
            </select>
          </label>
          <span className="a-hint">Leave on “Detect” unless the month comes out wrong.</span>
          <label className="a-inline-field a-check">
            <input type="checkbox" name="publish" defaultChecked />
            <span>Show on the client link right away</span>
          </label>
        </div>
        <UploadFields fileName={fileName} setFileName={setFileName} formRef={formRef} />
      </form>

      {state && !state.ok && (
        <div className="a-alert a-alert-bad" role="alert">
          <div className="a-alert-icon">!</div>
          <div>
            <div className="a-alert-title">{state.fileName ? `“${state.fileName}” was not saved` : 'Not saved'}</div>
            <ul className="a-issues">{state.errors.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
          </div>
        </div>
      )}

      {state?.ok && state.month && (
        <div className="a-alert a-alert-good" role="status">
          <div className="a-alert-icon">✓</div>
          <div style={{ flex: 1 }}>
            <div className="a-alert-title">
              {monthName(state.month)} {state.published ? 'is live on the client link' : 'saved as a draft'}{state.replaced ? ' (replaced the earlier upload)' : ''}
            </div>
            {state.found && state.found.length > 0 && (
              <div className="a-found">{state.found.map((f) => <span key={f.label} className="a-found-chip"><b>{f.n.toLocaleString('en-IN')}</b> {f.label}</span>)}</div>
            )}
            <div className="a-alert-actions">
              {state.published && shareUrl ? (
                <>
                  <a className="a-btn a-btn-sm a-btn-good" href={`${shareUrl}?m=${state.month}`} target="_blank" rel="noopener noreferrer">Open client link ↗</a>
                  <CopyLink url={shareUrl} compact />
                </>
              ) : (
                <>
                  <a className="a-btn a-btn-sm" href={`/admin/clients/${clientId}/preview?m=${state.month}`} target="_blank" rel="noopener noreferrer">Preview ↗</a>
                  <ActionButton action={publishAction.bind(null, clientId, state.month)} label="Publish to client link" className="a-btn a-btn-sm a-btn-good" pendingText="Publishing…" />
                  <span className="a-hint">The client sees it only after you publish.</span>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {state && state.warnings.length > 0 && (
        <div className="a-alert a-alert-warn">
          <div className="a-alert-icon">i</div>
          <div style={{ flex: 1 }}>
            <button type="button" className="a-linkbtn" onClick={() => setShowWarnings((v) => !v)}>
              {state.warnings.length} note{state.warnings.length > 1 ? 's' : ''} about this file {showWarnings ? '▴' : '▾'}
            </button>
            {showWarnings && <ul className="a-issues">{state.warnings.slice(0, 30).map((e, i) => <li key={i}><b>{e.sheet}:</b> {e.message}</li>)}</ul>}
          </div>
        </div>
      )}
    </div>
  );
}
