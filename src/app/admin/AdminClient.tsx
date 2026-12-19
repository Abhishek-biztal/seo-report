'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useFormStatus } from 'react-dom';
import { addScreenshotAction, createClientAction, deleteAssetAction, deleteClientAction, finishUploadAction, publishAction, setShotSourceAction, uploadChunkAction, type UploadState } from './actions';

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

const PIECE = 3 * 1024 * 1024;

export function UploadForm({ clientId, shareUrl }: { clientId: string; shareUrl?: string }) {
  const [state, setState] = useState<UploadState | null>(null);
  const [busy, setBusy] = useState<null | { name: string; pct: number; step: 'upload' | 'read' }>(null);
  const [drag, setDrag] = useState(false);
  const [showWarnings, setShowWarnings] = useState(false);
  const monthRef = useRef<HTMLSelectElement>(null);
  const publishRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { setShowWarnings(false); }, [state?.at]);
  const months = recentMonths();

  const send = async (file: File) => {
    if (busy) return;
    const at = Date.now();
    const bad = (message: string) => setState({ ok: false, errors: [{ sheet: 'File', message }], warnings: [], at, fileName: file.name });
    if (!/\.(xlsx|pdf)$/i.test(file.name)) return bad('Upload the Excel file (.xlsx) or a PDF. In Google Sheets choose File → Download → Microsoft Excel (.xlsx) or PDF.');
    if (file.size > 80 * 1024 * 1024) return bad('The file is larger than 80 MB. Make it smaller and upload again.');
    setState(null);
    setBusy({ name: file.name, pct: 0, step: 'upload' });
    try {
      const uploadId = crypto.randomUUID();
      const total = Math.max(1, Math.ceil(file.size / PIECE));
      for (let i = 0; i < total; i++) {
        const fd = new FormData();
        fd.append('chunk', file.slice(i * PIECE, (i + 1) * PIECE));
        let res: { ok: boolean } | null = null;
        for (let attempt = 0; attempt < 3 && !res?.ok; attempt++) {
          try { res = await uploadChunkAction(clientId, uploadId, i, fd); } catch { res = null; await new Promise((r) => setTimeout(r, 800 * (attempt + 1))); }
        }
        if (!res?.ok) throw new Error(`part ${i + 1} of ${total}`);
        setBusy({ name: file.name, pct: Math.round(((i + 1) / total) * 100), step: 'upload' });
      }
      setBusy({ name: file.name, pct: 100, step: 'read' });
      setState(await finishUploadAction(clientId, uploadId, { fileName: file.name, month: monthRef.current?.value ?? '', publish: !!publishRef.current?.checked }));
      router.refresh();
    } catch (e) {
      bad(`The upload stopped${e instanceof Error && e.message.startsWith('part') ? ` at ${e.message}` : ''} (internet connection?). Please try again.`);
    } finally {
      setBusy(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  };
  const router = useRouter();

  return (
    <div className="a-stack">
      <div className="a-stack">
        <div className="a-upload-opts">
          <label className="a-inline-field">
            <span>Report month</span>
            <select ref={monthRef} className="a-select" defaultValue="" disabled={!!busy}>
              <option value="">Detect from the file</option>
              {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
            </select>
          </label>
          <span className="a-hint">Leave on “Detect” unless the month comes out wrong.</span>
          <label className="a-inline-field a-check">
            <input ref={publishRef} type="checkbox" defaultChecked disabled={!!busy} />
            <span>Show on the client link right away</span>
          </label>
        </div>
        <label
          className={`a-drop${drag ? ' is-drag' : ''}${busy ? ' is-busy' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) send(f); }}
        >
          <input ref={inputRef} type="file" accept=".xlsx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden disabled={!!busy}
            onChange={(e) => { const f = e.currentTarget.files?.[0]; if (f) send(f); }} />
          {busy ? (
            <>
              <span className="a-spin a-spin-lg" />
              <div className="a-drop-title">{busy.step === 'upload' ? `Uploading ${busy.name}… ${busy.pct}%` : `Reading ${busy.name}…`}</div>
              <div className="a-progress"><i style={{ width: `${busy.step === 'read' ? 100 : busy.pct}%` }} /></div>
              <div className="a-drop-sub">{busy.step === 'upload' ? 'Big files with screenshots take a little longer.' : 'Checking every sheet and saving the screenshots.'}</div>
            </>
          ) : (
            <>
              <div className="a-drop-icon" aria-hidden>
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M20 16v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-3" /></svg>
              </div>
              <div className="a-drop-title">Drop the Excel or PDF file here, or <u>click to choose</u></div>
              <div className="a-drop-sub">Excel (.xlsx) or PDF · up to 80 MB · Excel also brings its pictures</div>
              
            </>
          )}
        </label>
      </div>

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

/** "+ Add client" opens a small window with the form (also opens when the address ends in #add). */
export function AddClientButton({ label = '+ Add client', className = 'a-btn a-btn-primary' }: { label?: string; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const open = () => { ref.current?.showModal(); setTimeout(() => ref.current?.querySelector<HTMLInputElement>('input[name=name]')?.focus(), 30); };
  useEffect(() => {
    const check = () => { if (location.hash === '#add') { open(); history.replaceState(null, '', location.pathname + location.search); } };
    check();
    window.addEventListener('hashchange', check);
    return () => window.removeEventListener('hashchange', check);
  }, []);
  return (
    <>
      <button type="button" className={className} onClick={open}>{label}</button>
      <dialog ref={ref} className="a-modal" onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
        <form action={createClientAction} className="a-modal-body">
          <div className="a-modal-head">
            <h2>Add a client</h2>
            <button type="button" className="a-modal-x" aria-label="Close" onClick={() => ref.current?.close()}>×</button>
          </div>
          <label className="a-field"><span>Client name</span><input className="a-input" name="name" placeholder="e.g. Grafdoer" required maxLength={200} /></label>
          <label className="a-field"><span>Website</span><input className="a-input" name="website" placeholder="grafdoer.com" maxLength={500} /></label>
          <div className="a-modal-actions">
            <button type="button" className="a-btn" onClick={() => ref.current?.close()}>Cancel</button>
            <SubmitBtn pendingText="Adding…">Add client</SubmitBtn>
          </div>
        </form>
      </dialog>
    </>
  );
}


export interface ShotRow { id: string; month: string; kind: string; source: string; title: string }

/** Screenshots per month: change the group, hide, delete, or add one by hand. */
const TOOLS = [
  { id: 'gsc', label: 'Google Search Console', short: 'Search Console' },
  { id: 'ga', label: 'Google Analytics', short: 'Analytics' },
  { id: 'clarity', label: 'Microsoft Clarity', short: 'Clarity' },
] as const;

/** One box per tool: drop that tool's screenshots in its box. Pictures found in the Excel file land here too. */
export function ScreenshotManager({ clientId, token, months, shots }: { clientId: string; token: string; months: string[]; shots: ShotRow[] }) {
  const router = useRouter();
  const [picked, setMonth] = useState(months[0] ?? '');
  const month = months.includes(picked) ? picked : (months[0] ?? '');
  const [busy, setBusy] = useState<string>('');
  const [drag, setDrag] = useState('');
  const [err, setErr] = useState('');
  const list = shots.filter((s) => s.month === month);
  const loose = list.filter((s) => !TOOLS.some((t) => t.id === s.source));

  const addFiles = async (source: string, files: FileList | File[] | null) => {
    const arr = Array.from(files ?? []).filter((f) => /^image\//.test(f.type) || /\.(png|jpe?g|gif|webp)$/i.test(f.name));
    if (!arr.length || busy) return;
    setErr('');
    for (const [n, file] of arr.entries()) {
      setBusy(`${source}:${n + 1}/${arr.length}`);
      try {
        const uploadId = crypto.randomUUID();
        const total = Math.max(1, Math.ceil(file.size / PIECE));
        for (let i = 0; i < total; i++) {
          const fd = new FormData();
          fd.append('chunk', file.slice(i * PIECE, (i + 1) * PIECE));
          const r = await uploadChunkAction(clientId, uploadId, i, fd);
          if (!r.ok) throw new Error('upload');
        }
        const res = await addScreenshotAction(clientId, uploadId, { month, source, fileName: file.name });
        if (!res.ok) { setErr(`${file.name}: ${res.error}`); break; }
      } catch { setErr(`${file.name}: the upload stopped. Please try again.`); break; }
    }
    setBusy('');
    router.refresh();
  };
  const move = async (id: string, source: string) => { setBusy('save'); await setShotSourceAction(clientId, id, source); setBusy(''); router.refresh(); };
  const remove = async (id: string) => { if (!window.confirm('Remove this screenshot?')) return; setBusy('save'); await deleteAssetAction(clientId, id); setBusy(''); router.refresh(); };

  if (!months.length) return <p className="a-hint">Upload the Excel first; then add the screenshots here.</p>;
  return (
    <div className="a-stack">
      <div className="a-upload-opts">
        <label className="a-inline-field">
          <span>Month</span>
          <select className="a-select" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </select>
        </label>
        <span className="a-hint">The client sees them in this order: Search Console → Analytics → Clarity.</span>
      </div>
      <div className="a-tools">
        {TOOLS.map((t) => {
          const mine = list.filter((s) => s.source === t.id);
          const working = busy.startsWith(`${t.id}:`);
          return (
            <div key={t.id} className={`a-tool a-tool-${t.id}`}>
              <div className="a-tool-head"><i />{t.label}<span>{mine.length}</span></div>
              {mine.map((s) => (
                <div key={s.id} className="a-tool-shot">
                  <a href={`/r/${token}/file/${s.id}`} target="_blank" rel="noopener noreferrer" title="Open full size">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/r/${token}/file/${s.id}`} alt={s.title} loading="lazy" />
                  </a>
                  <div className="a-tool-shot-row">
                    <select className="a-select a-select-sm" value={s.source} aria-label="Move to" onChange={(e) => move(s.id, e.target.value)} disabled={!!busy}>
                      {TOOLS.map((x) => <option key={x.id} value={x.id}>{x.short}</option>)}
                      <option value="hidden">Hide</option>
                    </select>
                    <button type="button" className="a-btn a-btn-sm a-btn-quiet" onClick={() => remove(s.id)} disabled={!!busy}>Remove</button>
                  </div>
                </div>
              ))}
              <label className={`a-tool-drop${drag === t.id ? ' is-drag' : ''}${working ? ' is-busy' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setDrag(t.id); }} onDragLeave={() => setDrag('')}
                onDrop={(e) => { e.preventDefault(); setDrag(''); addFiles(t.id, e.dataTransfer.files); }}>
                <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden disabled={!!busy}
                  onChange={(e) => { addFiles(t.id, e.currentTarget.files); e.currentTarget.value = ''; }} />
                {working ? <><span className="a-spin" /> Adding {busy.split(':')[1]}…</> : <>+ Add {t.short} screenshot<small>drop images here or click</small></>}
              </label>
            </div>
          );
        })}
      </div>
      {loose.length > 0 && (
        <div className="a-loose">
          <div className="a-loose-head">Not shown to the client ({loose.length}) · pictures from the Excel without a group, or hidden</div>
          <div className="a-loose-row">
            {loose.map((s) => (
              <div key={s.id} className="a-tool-shot">
                <a href={`/r/${token}/file/${s.id}`} target="_blank" rel="noopener noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/r/${token}/file/${s.id}`} alt={s.title} loading="lazy" />
                </a>
                <div className="a-tool-shot-row">
                  <select className="a-select a-select-sm" value="" aria-label="Show in" onChange={(e) => e.target.value && move(s.id, e.target.value)} disabled={!!busy}>
                    <option value="">Show in…</option>
                    {TOOLS.map((x) => <option key={x.id} value={x.id}>{x.short}</option>)}
                  </select>
                  <button type="button" className="a-btn a-btn-sm a-btn-quiet" onClick={() => remove(s.id)} disabled={!!busy}>Remove</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {err && <div className="a-alert a-alert-bad"><div className="a-alert-icon">!</div><div>{err}</div></div>}
    </div>
  );
}

/** Delete a client from the client list: asks the user to type the name, then removes the client with all months and pictures. */
export function DeleteClientButton({ id, name }: { id: string; name: string }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const go = async () => {
    const typed = window.prompt(`Delete "${name}" with all its months, screenshots and its client link?\n\nThis cannot be undone. Type the client name to confirm:`);
    if (typed == null) return;
    if (typed.trim() !== name) { window.alert('The name did not match, so nothing was deleted.'); return; }
    setBusy(true);
    const fd = new FormData(); fd.set('confirm', name);
    try { await deleteClientAction(id, fd); } catch { /* redirect */ }
    router.refresh();
  };
  return <button type="button" className="a-btn a-btn-sm a-btn-danger" onClick={go} disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</button>;
}
