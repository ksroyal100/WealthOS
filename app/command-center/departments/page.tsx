import Link from 'next/link';
import { requireStaff } from '@/lib/cc/authz';
import { admin } from '@/lib/supabase/admin';
import { canInUnit } from '@/lib/cc/dept';
import { PageHeader, Pill, toneFor, Empty } from '@/components/cc/kit';

export const metadata = { title: 'Departments' };

export default async function Departments() {
  const staff = await requireStaff();
  const { data } = await admin().from('org_units').select('id,slug,name,kind,status,description,parent_id').in('kind', ['division', 'department', 'team', 'subsidiary']).order('name');
  const checks = await Promise.all((data ?? []).map(async (u: any) => ((await canInUnit(staff, 'dashboard', 'view', u.id)) ? u : null)));   // a department role only opens its own department
  const units = checks.filter(Boolean) as any[];
  const parent = (id: string | null) => (data ?? []).find((u: any) => u.id === id)?.name;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Departments" desc="Each department has its own workspace: people, projects, open positions, documents and requests. You see the departments your roles cover." />
      {units.length === 0 ? <Empty title="No department workspaces for you" hint="Ask an administrator to assign you a role in a department." /> : (
        <div className="grid gap-4 md:grid-cols-2">{units.map((u) => (<Link key={u.id} href={`/command-center/departments/${u.slug}`} className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
          <div className="flex items-center justify-between gap-2"><b className="text-lg">{u.name}</b><Pill tone={toneFor(u.status)}>{u.status}</Pill></div>
          <div className="text-sm text-slate-600">{u.kind}{parent(u.parent_id) ? ` in ${parent(u.parent_id)}` : ''}</div>{u.description && <p className="mt-2 text-sm">{u.description}</p>}<span className="mt-3 inline-block text-sm font-medium text-emerald-800">Open workspace</span></Link>))}</div>)}
    </div>
  );
}
