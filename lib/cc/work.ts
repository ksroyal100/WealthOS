import 'server-only';
import { admin } from '@/lib/supabase/admin';
import { can, type Staff } from '@/lib/cc/authz';

/** Counts of things waiting for this person's decision. Cheap enough to run in the layout for the sidebar badge. */
export async function waitingCount(staff: Staff): Promise<number> {
  const db = admin();
  const [appr, cms, leave] = await Promise.all([can(staff, 'finance', 'approve'), can(staff, 'cms', 'approve'), can(staff, 'hr', 'approve')]);
  const [a, b, c, d] = await Promise.all([
    db.rpc('wf_pending_for', { p_user: staff.userId }),
    appr ? db.from('approvals').select('id', { count: 'exact', head: true }).eq('status', 'pending').neq('requested_by', staff.userId) : Promise.resolve({ count: 0 }),
    cms ? db.from('cms_documents').select('id', { count: 'exact', head: true }).eq('status', 'in_review').neq('created_by', staff.userId).neq('submitted_by', staff.userId) : Promise.resolve({ count: 0 }),
    leave ? db.from('hr_leave_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending') : Promise.resolve({ count: 0 }),
  ]);
  return ((a.data as unknown[] | null)?.length ?? 0) + (b.count ?? 0) + (c.count ?? 0) + (d.count ?? 0);
}

export async function getWork(staff: Staff) {
  const db = admin(); const today = new Date().toISOString().slice(0, 10); const in7 = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
  const [canAppr, canCms, canHr, canSup, canCrm] = await Promise.all([can(staff, 'finance', 'approve'), can(staff, 'cms', 'approve'), can(staff, 'hr', 'approve'), can(staff, 'support', 'view'), can(staff, 'crm', 'view')]);
  const ids = ((await db.rpc('wf_pending_for', { p_user: staff.userId })).data as string[] | null) ?? [];
  const nowIso = new Date().toISOString();
  const [wfReqs, approvals, cms, leaves, tasks, onboarding, incidents, followups, mine, delegsOut, delegsIn, supportOpen, inquiriesNew, people] = await Promise.all([
    ids.length ? db.from('wf_requests').select('id,title,amount,currency,current_step,total_steps,due_at,steps').in('id', ids) : Promise.resolve({ data: [] as any[] }),
    canAppr ? db.from('approvals').select('id,subject,amount,currency,required_levels,created_at').eq('status', 'pending').neq('requested_by', staff.userId).limit(20) : Promise.resolve({ data: [] as any[] }),
    canCms ? db.from('cms_documents').select('id,title,type').eq('status', 'in_review').neq('created_by', staff.userId).neq('submitted_by', staff.userId).limit(20) : Promise.resolve({ data: [] as any[] }),
    canHr ? db.from('hr_leave_requests').select('id,leave_type,start_date,end_date,employee_id').eq('status', 'pending').limit(20) : Promise.resolve({ data: [] as any[] }),
    db.from('tasks').select('id,title,due_on,status,priority,projects(name)').eq('assignee_id', staff.userId).neq('status', 'done').order('due_on', { ascending: true, nullsFirst: false }).limit(15),
    db.from('hr_onboarding_tasks').select('id,title,due_on').eq('assigned_to', staff.userId).is('done_at', null).limit(10),
    db.from('incidents').select('id,title,severity,status').eq('owner_id', staff.userId).not('status', 'in', '(resolved,closed)').limit(10),
    db.from('crm_activities').select('id,summary,follow_up_on').eq('created_by', staff.userId).eq('done', false).not('follow_up_on', 'is', null).lte('follow_up_on', in7).order('follow_up_on').limit(10),
    db.from('wf_requests').select('id,title,status,current_step,total_steps,due_at').eq('requested_by', staff.userId).order('created_at', { ascending: false }).limit(10),
    db.from('wf_delegations').select('id,delegate,ends_at,reason').eq('delegator', staff.userId).gt('ends_at', nowIso),
    db.from('wf_delegations').select('id,delegator,ends_at').eq('delegate', staff.userId).gt('ends_at', nowIso),
    canSup ? db.schema('public').from('support_requests').select('id', { count: 'exact', head: true }).eq('status', 'open') : Promise.resolve({ count: 0 }),
    canCrm ? db.from('inquiries').select('id', { count: 'exact', head: true }).eq('status', 'new') : Promise.resolve({ count: 0 }),
    db.from('staff_members').select('user_id,full_name').eq('status', 'active'),
  ]);
  const leaveEmp = leaves.data?.length ? await db.from('hr_employees').select('id,full_name,staff_user_id').in('id', (leaves.data as any[]).map((l) => l.employee_id)) : { data: [] as any[] };
  const emp = (id: string) => (leaveEmp.data ?? []).find((e: any) => e.id === id) as any;
  return { today, in7, wfReqs: wfReqs.data ?? [], approvals: approvals.data ?? [], cms: cms.data ?? [],
    leaves: ((leaves.data ?? []) as any[]).filter((l) => emp(l.employee_id)?.staff_user_id !== staff.userId).map((l) => ({ ...l, who: emp(l.employee_id)?.full_name })),
    tasks: tasks.data ?? [], onboarding: onboarding.data ?? [], incidents: incidents.data ?? [], followups: followups.data ?? [], mine: mine.data ?? [], delegsOut: delegsOut.data ?? [], delegsIn: delegsIn.data ?? [],
    supportOpen: (supportOpen as any).count ?? 0, inquiriesNew: (inquiriesNew as any).count ?? 0, people: people.data ?? [] };
}
