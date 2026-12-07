import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireStaff, can } from '@/lib/cc/authz';
import { admin } from '@/lib/supabase/admin';
import ActionForm from '@/components/cc/action-form';
import ConfirmForm from '@/components/cc/confirm-form';
import { PageHeader, Section, Pill, toneFor, F, inp, fmtDateTime } from '@/components/cc/kit';
import { decideRequest, cancelRequest } from '@/lib/cc/actions-workflow';
import { paragraphs } from '@/lib/cms-routes';

export const metadata = { title: 'Request' };

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const staff = await requireStaff(); const db = admin();
  const { data: r } = await db.from('wf_requests').select('*').eq('id', id).maybeSingle();
  if (!r) notFound();
  const [{ data: decisions }, { data: people }, { data: tpl }, { data: unit }, seeAll, elig] = await Promise.all([
    db.from('wf_decisions').select('*').eq('request_id', id).order('step_no'), db.from('staff_members').select('user_id,full_name'), db.from('wf_templates').select('name').eq('id', r.template_id).single(),
    r.org_unit_id ? db.from('org_units').select('name').eq('id', r.org_unit_id).single() : Promise.resolve({ data: null }), can(staff, 'workflow', 'view'), db.rpc('wf_eligible', { p_user: staff.userId, p_request: id })]);
  const decided = (decisions ?? []).some((d: any) => d.decided_by === staff.userId);
  const canDecide = elig.data === true;
  if (r.requested_by !== staff.userId && !seeAll && !canDecide && !decided) notFound();          // people with no stake in the request cannot read it
  const name = (u: string | null) => (people ?? []).find((p: any) => p.user_id === u)?.full_name ?? 'Unknown';
  const steps = (r.steps ?? []) as { name: string; role_key: string; scope: string; sla_hours: number }[];
  const late = r.status === 'pending' && r.due_at && new Date(r.due_at) < new Date();
  const hid = <input type="hidden" name="id" value={id} />;
  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/command-center/workflow" className="text-sm underline">All requests</Link>
      <PageHeader title={r.title} desc={`${tpl?.name ?? 'Request'} from ${name(r.requested_by)}${unit ? ` in ${unit.name}` : ''} · submitted ${fmtDateTime(r.created_at)}${r.amount != null ? ` · ${r.currency} ${r.amount}` : ''}`} actions={<Pill tone={toneFor(r.status)}>{r.status}</Pill>} />
      {r.details && <Section title="Details">{paragraphs(r.details).map((t, i) => <p key={i} className="mb-2 text-sm leading-6">{t}</p>)}</Section>}
      <Section title="Approval chain">
        <ol className="space-y-3">{steps.map((s, i) => {
          const n = i + 1; const d = (decisions ?? []).find((x: any) => x.step_no === n) as any;
          const state = d ? (d.decision === 'approved' ? 'Approved' : 'Rejected') : r.status === 'pending' && n === r.current_step ? 'Waiting' : r.status === 'pending' && n > r.current_step ? 'Upcoming' : 'Not needed';
          return (<li key={n} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm"><div><b>Step {n}: {s.name}</b><div className="text-slate-600">{s.role_key.replace('_', ' ')}{s.scope === 'requester_department' ? ' of the requester\'s department' : ''} · decides within {s.sla_hours} hours</div>
            {d && <div className="mt-1">{name(d.decided_by)}{d.on_behalf_of ? ` (on behalf of ${name(d.on_behalf_of)})` : ''}, {fmtDateTime(d.at)}{d.reason ? `: "${d.reason}"` : ''}</div>}</div>
            <Pill tone={state === 'Approved' ? 'good' : state === 'Rejected' ? 'bad' : state === 'Waiting' ? (late ? 'bad' : 'warn') : 'neutral'}>{state}{state === 'Waiting' && late ? ', overdue' : ''}</Pill></li>); })}</ol>
        {r.status === 'pending' && <p className="mt-3 text-xs text-slate-600">Current step is due {fmtDateTime(r.due_at)}. If it is missed, the request is escalated to the Founder and CEO.</p>}
      </Section>
      {canDecide && (
        <Section title="Your decision">
          <div className="grid gap-4 md:grid-cols-2">
            <ActionForm action={decideRequest} submit="Approve" compact className="flex">{hid}<input type="hidden" name="decision" value="approved" /></ActionForm>
            <ActionForm action={decideRequest} submit="Reject" danger compact className="flex flex-wrap items-end gap-3">{hid}<input type="hidden" name="decision" value="rejected" /><F label="Reason (required)"><input required name="reason" className={inp} /></F></ActionForm>
          </div></Section>)}
      {r.requested_by === staff.userId && r.status === 'pending' && <ConfirmForm action={cancelRequest} hidden={{ id }} label="Withdraw this request" title="Withdraw this request?" message="Approvers will no longer be asked to decide it." />}
      {r.requested_by === staff.userId && r.status === 'pending' && <p className="mt-2 text-xs text-slate-600">You cannot approve your own request, even if you hold the approver role.</p>}
    </div>
  );
}
