import Link from 'next/link';
import { admin } from '@/lib/supabase/admin';
import { can, type Staff } from '@/lib/cc/authz';
import { sumMoney } from '@/lib/money';

/** Cross-module operating picture. Every tile is computed from records and appears only if the viewer may see that module. */
export default async function Pulse({ staff }: { staff: Staff }) {
  const db = admin(); const today = new Date().toISOString().slice(0, 10); const in30 = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  const [hr, crm, eng, legal, cms, sup, wf, fin] = await Promise.all(['hr', 'crm', 'engineering', 'legal', 'cms', 'support', 'workflow', 'finance'].map((r) => can(staff, r, 'view')));
  const tiles: { k: string; v: string; sub?: string; href: string; tone?: 'bad' | 'warn' }[] = [];
  const jobs: PromiseLike<unknown>[] = [];
  if (hr) jobs.push(Promise.all([db.from('hr_employees').select('id', { count: 'exact', head: true }).eq('employment_status', 'active'), db.from('hr_positions').select('headcount').eq('status', 'open')]).then(([e, p]) => { tiles.push({ k: 'Active employees', v: String(e.count ?? 0), sub: `${(p.data ?? []).reduce((n: number, x: any) => n + x.headcount, 0)} open positions`, href: '/command-center/hr' }); }));
  if (crm) jobs.push(db.from('crm_deals').select('value,currency').not('stage', 'in', '(won,lost)').not('value', 'is', null).then(({ data }) => { const by: Record<string, string[]> = {}; for (const d of (data ?? []) as any[]) (by[d.currency] ??= []).push(String(d.value)); const txt = Object.entries(by).map(([c, v]) => `${c} ${sumMoney(v)}`).join(' · '); tiles.push({ k: 'Open pipeline', v: txt || 'none', sub: `${(data ?? []).length} deals (each currency separate)`, href: '/command-center/crm/pipeline' }); }));
  if (eng) jobs.push(db.from('incidents').select('severity').not('status', 'in', '(resolved,closed)').then(({ data }) => { const n = (data ?? []).length; const s12 = (data ?? []).filter((i: any) => ['sev1', 'sev2'].includes(i.severity)).length; tiles.push({ k: 'Open incidents', v: String(n), sub: s12 ? `${s12} serious` : 'none serious', href: '/command-center/engineering/incidents', tone: s12 ? 'bad' : undefined }); }));
  if (legal) jobs.push(db.from('documents').select('expires_on').eq('status', 'active').not('expires_on', 'is', null).lte('expires_on', in30).then(({ data }) => { const exp = (data ?? []).filter((d: any) => d.expires_on < today).length; tiles.push({ k: 'Documents expiring (30 days)', v: String((data ?? []).length), sub: exp ? `${exp} already expired` : undefined, href: '/command-center/legal', tone: exp ? 'bad' : undefined }); }));
  if (cms) jobs.push(db.from('cms_documents').select('id', { count: 'exact', head: true }).eq('status', 'in_review').then(({ count }) => { tiles.push({ k: 'Content in review', v: String(count ?? 0), href: '/command-center/cms', tone: (count ?? 0) > 0 ? 'warn' : undefined }); }));
  if (sup) jobs.push(db.schema('public').from('support_requests').select('id', { count: 'exact', head: true }).eq('status', 'open').then(({ count }) => { tiles.push({ k: 'Open support requests', v: String(count ?? 0), href: '/command-center/support', tone: (count ?? 0) > 0 ? 'warn' : undefined }); }));
  if (wf) jobs.push(db.from('wf_requests').select('due_at').eq('status', 'pending').then(({ data }) => { const late = (data ?? []).filter((r: any) => r.due_at && new Date(r.due_at) < new Date()).length; tiles.push({ k: 'Requests awaiting approval', v: String((data ?? []).length), sub: late ? `${late} past deadline` : 'all on time', href: '/command-center/workflow?view=all', tone: late ? 'bad' : undefined }); }));
  if (fin) jobs.push(db.from('approvals').select('id', { count: 'exact', head: true }).eq('status', 'pending').then(({ count }) => { tiles.push({ k: 'Finance approvals pending', v: String(count ?? 0), href: '/command-center/approvals', tone: (count ?? 0) > 0 ? 'warn' : undefined }); }));
  await Promise.all(jobs);
  if (tiles.length === 0) return null;
  tiles.sort((a, b) => a.k.localeCompare(b.k));
  return (
    <section aria-labelledby="pulse" className="mb-6 rounded-2xl border border-slate-200/70 bg-white p-6 shadow-sm">
      <h2 id="pulse" className="mb-1 text-[15px] font-semibold tracking-tight">Company pulse</h2><p className="mb-4 text-sm text-slate-600">Live from the underlying records across modules. Select a tile to open the detail.</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{tiles.map((t) => (<Link key={t.k} href={t.href} className="rounded-xl bg-slate-50 p-4 transition hover:bg-slate-100"><div className="text-xs text-slate-600">{t.k}</div><div className={`text-2xl font-semibold tabular-nums ${t.tone === 'bad' ? 'text-red-700' : t.tone === 'warn' ? 'text-amber-700' : ''}`}>{t.v}</div>{t.sub && <div className={`text-xs ${t.tone === 'bad' ? 'text-red-700' : 'text-slate-600'}`}>{t.sub}</div>}</Link>))}</div>
    </section>
  );
}
