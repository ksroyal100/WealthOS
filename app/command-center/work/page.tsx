import Link from 'next/link';
import { requireStaff } from '@/lib/cc/authz';
import { getWork } from '@/lib/cc/work';
import ActionForm from '@/components/cc/action-form';
import ConfirmForm from '@/components/cc/confirm-form';
import { PageHeader, Section, Pill, toneFor, Empty, F, inp, fmtDate, fmtDateTime } from '@/components/cc/kit';
import { setDelegation, endDelegation } from '@/lib/cc/actions-workflow';

export const metadata = { title: 'My work' };

export default async function MyWork() {
  const staff = await requireStaff();
  const w = await getWork(staff);
  const name = (id: string) => w.people.find((p: any) => p.user_id === id)?.full_name ?? 'Unknown';
  const waiting = [
    ...w.wfReqs.map((r: any) => ({ key: `wf${r.id}`, kind: 'Request', title: r.title, meta: `Step ${r.current_step} of ${r.total_steps}: ${r.steps?.[r.current_step - 1]?.name ?? ''}${r.amount ? ` · ${r.currency} ${r.amount}` : ''}${r.due_at ? ` · due ${fmtDateTime(r.due_at)}` : ''}`, href: `/command-center/workflow/${r.id}`, late: r.due_at && new Date(r.due_at) < new Date() })),
    ...w.approvals.map((a: any) => ({ key: `ap${a.id}`, kind: 'Finance approval', title: a.subject, meta: `${a.currency ?? ''} ${a.amount ?? ''} · ${a.required_levels} approval${a.required_levels > 1 ? 's' : ''} needed`, href: '/command-center/approvals', late: false })),
    ...w.cms.map((c: any) => ({ key: `cm${c.id}`, kind: 'Content review', title: c.title, meta: c.type.replace('_', ' '), href: `/command-center/cms/${c.id}`, late: false })),
    ...w.leaves.map((l: any) => ({ key: `lv${l.id}`, kind: 'Leave request', title: `${l.who ?? 'Employee'}: ${l.leave_type}`, meta: `${fmtDate(l.start_date)} to ${fmtDate(l.end_date)}`, href: '/command-center/hr/leave', late: false })),
  ];
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="My work" desc="Everything across the company that is waiting on you, and everything assigned to you, in one place. You only see items you are allowed to act on." />
      <Section title={`Waiting for your decision (${waiting.length})`}>
        {waiting.length === 0 ? <Empty title="You are all caught up" hint="Nothing is waiting for your decision right now." /> : (
          <ul className="divide-y">{waiting.map((x) => (<li key={x.key} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><div className="flex items-center gap-2"><Pill tone="warn">{x.kind}</Pill>{x.late && <Pill tone="bad">overdue</Pill>}<b className="text-[15px]">{x.title}</b></div><div className="mt-0.5 text-sm text-slate-600">{x.meta}</div></div><Link href={x.href} className="rounded-full bg-[#1D1D1F] px-4 py-2 text-sm font-medium text-white">Review</Link></li>))}</ul>)}
      </Section>

      <div className="grid gap-6 md:grid-cols-2">
        <Section title="Assigned to you">
          <ul className="space-y-2 text-sm">
            {w.tasks.map((t: any) => (<li key={t.id}><Link href="/command-center/projects" className="underline">{t.title}</Link> <span className="text-slate-600">({t.projects?.name}) {t.due_on ? `due ${fmtDate(t.due_on)}` : ''}</span> {t.due_on && t.due_on < w.today && <Pill tone="bad">overdue</Pill>}</li>))}
            {w.onboarding.map((t: any) => (<li key={t.id}><Link href="/command-center/hr" className="underline">Onboarding: {t.title}</Link> {t.due_on && <span className="text-slate-600">due {fmtDate(t.due_on)}</span>}</li>))}
            {w.incidents.map((i: any) => (<li key={i.id}><Link href="/command-center/engineering/incidents" className="underline">Incident: {i.title}</Link> <Pill tone={toneFor(i.severity)}>{i.severity}</Pill></li>))}
            {w.followups.map((f: any) => (<li key={f.id}><Link href="/command-center/crm/pipeline" className="underline">Follow up: {f.summary}</Link> <span className="text-slate-600">{fmtDate(f.follow_up_on)}</span></li>))}
            {w.tasks.length + w.onboarding.length + w.incidents.length + w.followups.length === 0 && <li className="text-slate-600">Nothing is assigned to you.</li>}
          </ul>
        </Section>
        <Section title="Team queues you can work">
          <ul className="space-y-2 text-sm">
            <li>Open support requests: <b>{w.supportOpen}</b> {w.supportOpen > 0 && <Link className="underline" href="/command-center/support">Open</Link>}</li>
            <li>New business inquiries: <b>{w.inquiriesNew}</b> {w.inquiriesNew > 0 && <Link className="underline" href="/command-center/crm/inquiries">Open</Link>}</li>
          </ul>
        </Section>
      </div>

      <Section title="Your requests" aside={<Link href="/command-center/workflow" className="text-sm underline">New request</Link>}>
        {w.mine.length === 0 ? <p className="text-sm text-slate-600">You have not submitted any requests.</p> : (
          <ul className="divide-y text-sm">{w.mine.map((r: any) => (<li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><Link className="underline" href={`/command-center/workflow/${r.id}`}>{r.title}</Link><span className="flex items-center gap-2"><Pill tone={toneFor(r.status)}>{r.status}</Pill>{r.status === 'pending' && <span className="text-slate-600">step {r.current_step} of {r.total_steps}</span>}</span></li>))}</ul>)}
      </Section>

      <Section title="Delegate my approvals while I am away">
        <p className="mb-3 text-sm text-slate-600">A delegate can decide requests on your behalf for ordinary approval steps. Steps that need a privileged role (such as CEO or CFO) cannot be delegated, and a delegate can never decide your own requests. Every decision records who it was made on behalf of.</p>
        {w.delegsOut.length > 0 && <ul className="mb-3 divide-y text-sm">{w.delegsOut.map((d: any) => (<li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>To <b>{name(d.delegate)}</b> until {fmtDateTime(d.ends_at)} ({d.reason})</span><ConfirmForm action={endDelegation} hidden={{ id: d.id }} label="End now" title="End this delegation?" message="Your delegate loses the ability to decide on your behalf immediately." /></li>))}</ul>}
        {w.delegsIn.length > 0 && <p className="mb-3 text-sm">You are currently a delegate for: {w.delegsIn.map((d: any) => `${name(d.delegator)} (until ${fmtDate(d.ends_at)})`).join(', ')}.</p>}
        <ActionForm action={setDelegation} submit="Delegate"><F label="Delegate to"><select name="delegate" className={inp}>{w.people.filter((p: any) => p.user_id !== staff.userId).map((p: any) => <option key={p.user_id} value={p.user_id}>{p.full_name}</option>)}</select></F>
          <F label="Until (at most 30 days)"><input required type="datetime-local" name="ends" className={inp} /></F><F label="Reason"><input required name="reason" placeholder="On leave until…" className={inp} /></F></ActionForm>
      </Section>
    </div>
  );
}
