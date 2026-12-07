'use client';
import { useState } from 'react';

export default function DeptReportButton({ unit }: { unit: string }) {
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  return (<div className="flex items-center gap-3"><button disabled={busy} className="rounded-full bg-[#0A7A5C] px-5 py-2.5 text-sm font-medium text-white disabled:opacity-60" onClick={async () => {
    setBusy(true); setMsg('');
    const r = await fetch('/api/cc/reports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'department', unit, format: 'text' }) });
    setBusy(false);
    if (!r.ok) return setMsg(r.status === 403 ? 'You do not have permission to generate this report.' : 'Could not generate the report.');
    const url = URL.createObjectURL(await r.blob()); const a = document.createElement('a'); a.href = url; a.download = `wealthos-${unit}-report.txt`; a.click(); URL.revokeObjectURL(url);
  }}>{busy ? 'Generating…' : 'Download department report'}</button>{msg && <span role="alert" className="text-sm text-red-700">{msg}</span>}</div>);
}
