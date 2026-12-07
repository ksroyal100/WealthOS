import 'server-only';
import { admin } from '@/lib/supabase/admin';
import { requireStaff, type Staff } from '@/lib/cc/authz';

export async function canInUnit(staff: Staff, resource: string, action: string, unitId: string): Promise<boolean> {
  const { data } = await admin().rpc('has_permission_in_unit', { p_user: staff.userId, p_resource: resource, p_action: action, p_unit: unitId });
  return data === true;
}
/** Department-scoped authorization: a company-wide role, or a role scoped to this unit or one of its parents. */
export async function requireInUnit(resource: string, action: string, unitId: string): Promise<Staff> {
  const staff = await requireStaff();
  if (!(await canInUnit(staff, resource, action, unitId))) {
    await admin().from('audit_log').insert({ actor_id: staff.userId, action, resource, record_id: unitId, outcome: 'denied' });
    throw new Response('Forbidden', { status: 403 });
  }
  return staff;
}
export async function subtree(unitId: string): Promise<string[]> { const { data } = await admin().rpc('org_subtree', { p_unit: unitId }); return (data as string[] | null) ?? []; }
