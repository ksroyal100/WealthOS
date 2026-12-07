import Link from 'next/link';
import { notFound } from 'next/navigation';
import { admin } from '@/lib/supabase/admin';
import { requireStaff } from '@/lib/cc/authz';
import { canInUnit, requireInUnit, subtree } from '@/lib/cc/dept';
import { PageHeader, Section, Pill, toneFor, Table, Td, fmtDate } from '@/components/cc/kit';
import { docResource } from '@/lib/cc/doc-policy';
import DeptReportButton from '@/components/cc/dept-report-button';

export const metadata = { title: 'Department workspace' };

export default async function Workspace({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) notFound();
  const db = admin();
  const { data: unit } = await db.from('org_units').select('*').eq('slug', slug).maybeSingle();
  if (!unit) notFound();
  const staff = await requireInUnit('dashboard', 'view', unit.id);               // company-wide role, or a role scoped to this unit or a parent
  const ids = await subtree(unit.id);
  const [seeHr, seeProj, seeLegal, seeHrDocs, seeConf, seeReports] = await Promise.all([canInUnit(staff, 'hr', 'view', unit.id), canInUnit(staff, 'projects', 'view', unit.id), canInUnit(staff, 'legal', 'view', unit.id), canInUnit(staff, 'hr', 'view', unit.id), canInUnit(staff, 'legal_confidential', 'view', unit.id), canInUnit(staff, 'reports', 'view', unit.id)]);
  const today = new Date().toISOString().slice(0, 10);
  const [emps, positions, projects, docs, reqs, children] = await Promise.all([
    seeHr ? db.from('hr_employees').select('id,full_name,position_title,employment_status').in('org_unit_id', ids).order('full_name') : Promise.resolve({ data: [] as any[] }),
    seeHr ? db.from('hr_positions').select('id,title,headcount,status').in('org_unit_id', ids).eq('status', 'open') : Promise.resolve({ data: [] as any[] }),
    seeProj ? db.from('projects').select('id,name,status,due_on').in('org_unit_id', ids).order('due_on', { nullsFirst: false }) : Promise.resolve({ data: [] as any[] }),
    (seeLegal || seeHrDocs) ? db.from('documents').select('id,title,category,confidentiality,status,expires_on').in('org_unit_id', ids).order('expires_on', { nullsFirst: false }).limit(50) : Promise.resolve({ data: [] as any[] }),
    db.from('wf_requests').select('id,title,status,created_at').in('org_unit_id', ids).order('created_at', { ascending: false }).limit(15),
    db.from('org_units').select('slug,name,kind').eq('parent_id', unit.id),
  ]);
  const pIds = (projects.data ?? []).map((p: any) => p.id);
  const tasks = pIds.length ? await db.from('tasks').select('project_id,status,due_on').in('project_id', pIds) : { data: [] as any[] };
  const myDocs = ((docs.data ?? []) as any[]).filter((d) => { const r = docResource(d.category, d.confidentiality); return (r === 'legal' && seeLegal) || (r === 'hr' && seeHrDocs) || (r === 'legal_confidential' && seeConf); });
  const open = (tasks.data ?? []).filter((t: any) => t.status !== 'done'); const overdue = open.filter((t: any) => t.due_on && t.due_on < today);
  const tile = (k: string, v: number | string) => (<div className="rounded-xl bg-slate-50 p-4"><div className="text-xs text-slate-600">{k}</div><div className="text-2xl font-semibold tabular-nums">{v}</div></div>);
  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/command-center/departments" className="text-sm underline">All departments</Link>
      <PageHeader title={unit.name} desc={unit.description ?? `${unit.kind} workspace. Figures include everything in sub-units.`} actions={seeReports ? <DeptReportButton unit={slug} /> : undefined} />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-6">
        {seeHr && tile('People', (emps.data ?? []).length)}{seeHr && tile('Open positions', (positions.data ?? []).length)}{seeProj && tile('Projects', (projects.data ?? []).length)}{seeProj && tile('Open tasks', open.length)}{seeProj && tile('Overdue tasks', overdue.length)}{tile('Requests', (reqs.data ?? []).length)}
      </div>
      {(children.data ?? []).length > 0 && <Section title="Sub-units"><div className="flex flex-wrap gap-2">{(children.data ?? []).map((c: any) => <Link key={c.slug} className="rounded-full bg-slate-100 px-3 py-1 text-sm hover:bg-slate-200" href={`/command-center/departments/${c.slug}`}>{c.name}</Link>)}</div></Section>}
      {seeProj && <Section title="Projects"><Table caption="Projects" head={['Project', 'Status', 'Deadline', 'Progress']} empty={(projects.data ?? []).length === 0}>{(projects.data ?? []).map((p: any) => { const t = (tasks.data ?? []).filter((x: any) => x.project_id === p.id); const done = t.filter((x: any) => x.status === 'done').length; return (<tr key={p.id}><Td className="font-medium">{p.name}</Td><Td><Pill tone={toneFor(p.status)}>{p.status}</Pill></Td><Td>{fmtDate(p.due_on)}{p.due_on && p.due_on < today && p.status !== 'done' ? <Pill tone="bad">late</Pill> : null}</Td><Td>{t.length ? `${done} of ${t.length} tasks` : 'no tasks'}</Td></tr>); })}</Table></Section>}
      {seeHr && <Section title="People and open positions"><Table caption="People" head={['Name', 'Title', 'Status']} empty={(emps.data ?? []).length === 0}>{(emps.data ?? []).map((e: any) => <tr key={e.id}><Td className="font-medium">{e.full_name}</Td><Td>{e.position_title}</Td><Td><Pill tone={toneFor(e.employment_status)}>{e.employment_status.replace('_', ' ')}</Pill></Td></tr>)}</Table>
        {(positions.data ?? []).length > 0 && <p className="mt-3 text-sm">Open: {(positions.data ?? []).map((p: any) => `${p.title} (${p.headcount})`).join(', ')}</p>}</Section>}
      {myDocs.length > 0 && <Section title="Documents"><Table caption="Documents" head={['Title', 'Category', 'Status', 'Expires']}>{myDocs.map((d) => <tr key={d.id}><Td><Link className="font-medium underline" href={`/command-center/legal/${d.id}`}>{d.title}</Link></Td><Td>{d.category}</Td><Td><Pill tone={toneFor(d.status)}>{d.status}</Pill></Td><Td>{fmtDate(d.expires_on)}</Td></tr>)}</Table></Section>}
      <Section title="Requests from this department"><ul className="divide-y text-sm">{(reqs.data ?? []).length === 0 && <li className="py-2 text-slate-600">No requests.</li>}{(reqs.data ?? []).map((r: any) => <li key={r.id} className="flex justify-between gap-2 py-2"><span>{r.title}</span><Pill tone={toneFor(r.status)}>{r.status}</Pill></li>)}</ul></Section>
    </div>
  );
}
