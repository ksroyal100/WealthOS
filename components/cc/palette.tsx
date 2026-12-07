'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

type Hit = { group: string; title: string; subtitle?: string; href: string };

export function PaletteTrigger({ className = '' }: { className?: string }) {
  return (<button type="button" onClick={() => window.dispatchEvent(new Event('cc-open-search'))} className={`flex w-full items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-left text-sm text-slate-300 ring-1 ring-white/10 transition hover:bg-white/15 ${className}`} aria-label="Search the Command Center (Control or Command plus K)">
    <span>Search</span><kbd className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] text-slate-300">Ctrl K</kbd></button>);
}

/** Company-wide search. Results are filtered on the server by the searcher's permissions. */
export default function Palette() {
  const [open, setOpen] = useState(false); const [q, setQ] = useState(''); const [hits, setHits] = useState<Hit[]>([]); const [busy, setBusy] = useState(false); const [i, setI] = useState(0);
  const dlg = useRef<HTMLDialogElement>(null); const input = useRef<HTMLInputElement>(null); const router = useRouter(); const listId = useId();

  useEffect(() => {
    const openIt = () => setOpen(true);
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => !o); } };
    window.addEventListener('cc-open-search', openIt); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('cc-open-search', openIt); window.removeEventListener('keydown', key); };
  }, []);
  useEffect(() => { const d = dlg.current; if (!d) return; if (open && !d.open) { d.showModal(); setTimeout(() => input.current?.focus(), 0); } if (!open && d.open) d.close(); }, [open]);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const ctl = new AbortController(); setBusy(true);
    const t = setTimeout(async () => { try { const r = await fetch(`/api/cc/search?q=${encodeURIComponent(q)}`, { signal: ctl.signal }); const j = await r.json(); setHits(j.hits ?? []); setI(0); } catch { /* aborted or offline */ } finally { setBusy(false); } }, 200);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);

  const go = (h: Hit) => { setOpen(false); setQ(''); router.push(h.href); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setI((n) => Math.min(n + 1, hits.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setI((n) => Math.max(n - 1, 0)); }
    else if (e.key === 'Enter' && hits[i]) { e.preventDefault(); go(hits[i]); }
  };
  let last = '';
  return (
    <dialog ref={dlg} onClose={() => setOpen(false)} aria-label="Search" className="m-auto mt-[12vh] w-[min(92vw,40rem)] rounded-3xl p-0 shadow-2xl backdrop:bg-black/40 backdrop:backdrop-blur-sm">
      <div className="p-4" onKeyDown={onKey}>
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} role="combobox" aria-expanded={hits.length > 0} aria-controls={listId} aria-activedescendant={hits[i] ? `${listId}-${i}` : undefined} aria-label="Search people, documents, deals, requests and pages"
          placeholder="Search people, documents, deals, requests, pages…" className="w-full rounded-2xl border border-slate-300 p-3 text-base outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/15" autoComplete="off" />
        <p role="status" aria-live="polite" className="sr-only">{busy ? 'Searching' : q.trim().length >= 2 ? `${hits.length} results` : ''}</p>
        <ul id={listId} role="listbox" aria-label="Search results" className="mt-3 max-h-[50vh] overflow-y-auto">
          {hits.map((h, n) => { const head = h.group !== last; last = h.group; return (
            <li key={h.href + h.title + n} role="presentation">
              {head && <div className="px-3 pb-1 pt-3 text-xs font-semibold text-slate-500">{h.group}</div>}
              <button type="button" id={`${listId}-${n}`} role="option" aria-selected={n === i} onClick={() => go(h)} onMouseEnter={() => setI(n)} className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm ${n === i ? 'bg-emerald-50 text-emerald-950' : ''}`}><span className="font-medium">{h.title}</span>{h.subtitle && <span className="text-xs text-slate-500">{h.subtitle}</span>}</button>
            </li>); })}
          {q.trim().length >= 2 && !busy && hits.length === 0 && <li role="presentation" className="px-3 py-6 text-center text-sm text-slate-500">No results you have access to.</li>}
        </ul>
        <p className="mt-3 text-xs text-slate-500">Results only include things you are allowed to see. Press Esc to close.</p>
      </div>
    </dialog>
  );
}
