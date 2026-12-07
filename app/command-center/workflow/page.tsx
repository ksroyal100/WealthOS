import Link from 'next/link';
import { requireStaff, can } from '@/lib/cc/authz';
import { admin } from '@/lib/supabase/admin';
import ActionForm from '@/components/cc/action-form';
import { PageHeader, Section, Pill, toneFor, Table, Td, SubNav, F, inp, fmtDateTime } from '@/components/cc/kit';
import { submitRequest } from '@/lib/cc/actions-workflow';

export const metadata = { title: 'Requests' };
const TABS: [string, string][] = [['My requests', '/command-center/workflow'], ['Needs my decision', '/command-center/workflow?view=decide'], ['All requests', '/command-center/workflow?view=all']];

export default async function Requests({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const staff = await requireStaff(); const sp = await searchParams; const db = admin();
  const seeAll = await can(staff, 'workflow', 'view');
  const view = sp.view === 'decide' ? 'decide' : sp.view === 'all' && seeAll ? 'all' : 'mine';
  const pend = ((await db.rpc('wf_pending_for', { p_user: staff.userId })).data as string[] | null) ?? [];
  let q = db.from('wf_requests').select('id,title,status,current_step,total_steps,steps,due_at,created_at,requested_by,amount,currency,template_id').order('created_at', { ascending: false }).limit(200);
  if (view === 'mine') q = q.eq('requested_by', staff.userId); else if (view === 'decide') q = q.in('id', pend.length ? pend : ['00000000-0000-0000-0000-000000000000']);
  const [{ data: reqs }, { data: templates }, { data: people }, { data: units }] = await Promise.all([q, db.from('wf_templates').select('id,key,name,description,amount_field').eq('active', true).order('name'), db.from('staff_members').select('user_id,full_name'), db.from('org_units').select('slug,name').in('kind', ['division', 'department', 'team']).order('name')]);
  const tname = (id: string) => (templates ?? []).find((t: any) => t.id === id)?.name ?? 'Request';
  const who = (id: string) => (people ?? []).find((p: any) => p.user_id === id)?.full_name ?? 'Unknown';
  const items = TABS.filter(([, h]) => seeAll || !h.includes('view=all'));
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Requests" desc="Ask for approval for expenses, purchases, access, hires and exceptions. Each request type has its own approval chain, with deadlines that escalate if nobody responds." />
      <SubNav current={items.find(([, h]) => (view === 'mine' ? h === '/command-center/workflow' : h.includes(`view=${view}`)))?.[1] ?? ''} items={items} />
      <Table caption="Requests" head={['Request', 'Type', 'From', 'Status', 'Progress', 'Due']} empty={(reqs ?? []).length === 0}>
        {(reqs ?? []).map((r: any) => { const late = r.status === 'pending' && r.due_at && new Date(r.due_at) < new Date(); return (
          <tr key={r.id}><Td><Link className="font-medium underline" href={`/command-center/workflow/${r.id}`}>{r.title}</Link>{r.amount != null && <div className="text-xs text-slate-600">{r.currency} {r.amount}</div>}</Td><Td>{tname(r.template_id)}</Td><Td>{who(r.requested_by)}</Td><Td><Pill tone={toneFor(r.status)}>{r.status}</Pill></Td>
            <Td>{r.status === 'pending' ? `Step ${r.current_step} of ${r.total_steps}: ${r.steps?.[r.current_step - 1]?.name ?? ''}` : ''}</Td><Td>{r.status === 'pending' ? <span className={late ? 'font-semibold text-red-700' : ''}>{fmtDateTime(r.due_at)}{late ? ' (overdue)' : ''}</span> : ''}</Td></tr>); })}
      </Table>
      <div className="mt-6"><Section title="New request">
        <ActionForm action={submitRequest} submit="Submit request">
          <F label="Type"><select name="template" className={inp}>{(templates ?? []).map((t: any) => <option key={t.key} value={t.key}>{t.name}{t.amount_field ? ' (needs an amount)' : ''}</option>)}</select></F>
          <F label="Title" span={2}><input required name="title" minLength={3} className={inp} /></F>
          <F label="Amount (when the type needs one)"><input name="amount" inputMode="decimal" className={inp} /></F><F label="Currency"><input name="currency" defaultValue="USD" maxLength={3} className={inp} /></F>
          <F label="Department"><select name="unit" className={inp}><option value="">None</option>{(units ?? []).map((u: any) => <option key={u.slug} value={u.slug}>{u.name}</option>)}</select></F>
          <F label="Details" span={3}><textarea name="details" rows={3} className={inp} /></F>
        </ActionForm></Section></div>
    </div>
  );
}
