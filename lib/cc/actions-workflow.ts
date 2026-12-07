'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { admin } from '@/lib/supabase/admin';
import { requirePermission, requireStaff } from '@/lib/cc/authz';
import { run, ok, clean, checked, type State } from '@/lib/cc/kit';

const uuid = z.string().uuid();
const refresh = () => { for (const p of ['', '/workflow', '/workflow/templates', '/work']) revalidatePath('/command-center' + p); };
async function unitId(slug?: string) { if (!slug) return null; const { data } = await admin().from('org_units').select('id').eq('slug', slug).maybeSingle(); if (!data) throw new Error('That department does not exist.'); return data.id as string; }

export async function submitRequest(_: State, fd: FormData): Promise<State> {
  return run(async () => {
    const v = z.object({ template: z.string().regex(/^[a-z0-9_]{2,40}$/), title: z.string().min(3, 'give the request a short title').max(200), details: z.string().max(4000).optional(),
      amount: z.string().regex(/^\d+(\.\d{1,2})?$/, 'enter an amount like 1250.50').optional(), currency: z.string().regex(/^[A-Za-z]{3}$/).optional(), unit: z.string().optional() }).parse(clean(fd));
    const s = await requireStaff();
    const { data, error } = await admin().rpc('wf_submit', { p_user: s.userId, p_key: v.template, p_title: v.title, p_details: v.details ?? null, p_amount: v.amount ?? null, p_currency: v.currency?.toUpperCase() ?? null, p_unit: await unitId(v.unit) });
    if (error) throw error; refresh();
    return ok('Request submitted. The first approver has been notified.', `/command-center/workflow/${data}`);
  });
}
export async function decideRequest(_: State, fd: FormData): Promise<State> {
  return run(async () => {
    const v = z.object({ id: uuid, decision: z.enum(['approved', 'rejected']), reason: z.string().max(500).optional() }).parse(clean(fd));
    const s = await requireStaff();
    const { error } = await admin().rpc('wf_decide', { p_actor: s.userId, p_request: v.id, p_decision: v.decision, p_reason: v.reason ?? null });
    if (error) throw error; refresh(); revalidatePath(`/command-center/workflow/${v.id}`);
    return ok(v.decision === 'approved' ? 'Your approval is recorded.' : 'Rejected.');
  });
}
export async function cancelRequest(_: State, fd: FormData): Promise<State> {
  return run(async () => {
    const id = uuid.parse(fd.get('id')); const s = await requireStaff();
    const { error } = await admin().rpc('wf_cancel', { p_actor: s.userId, p_request: id }); if (error) throw error; refresh(); revalidatePath(`/command-center/workflow/${id}`); return ok('Request cancelled.');
  });
}
export async function saveTemplate(_: State, fd: FormData): Promise<State> {
  return run(async () => {
    const v = z.object({ key: z.string().regex(/^[a-z0-9_]{2,40}$/, 'lowercase letters, numbers and underscores'), name: z.string().min(2).max(80), description: z.string().max(300).optional(), category: z.enum(['finance', 'hr', 'legal', 'it', 'operations', 'general']) }).parse(clean(fd));
    const s = await requirePermission('workflow', 'edit');
    const steps: unknown[] = [];
    for (let i = 1; i <= 6; i++) {
      const role = fd.get(`step${i}_role`); if (!role) continue;
      steps.push({ name: String(fd.get(`step${i}_name`) || `Step ${i}`).slice(0, 80), role_key: String(role), scope: String(fd.get(`step${i}_scope`) || 'company'), min_amount: String(fd.get(`step${i}_min`) || '0'), sla_hours: Number(fd.get(`step${i}_sla`) || 72) });
    }
    if (steps.length === 0) throw new Error('Add at least one approval step.');
    const { error } = await admin().rpc('wf_save_template', { p_actor: s.userId, p_key: v.key, p_name: v.name, p_desc: v.description ?? null, p_category: v.category, p_amount_field: checked(fd, 'amount_field'), p_active: checked(fd, 'active'), p_steps: steps });
    if (error) throw error; refresh(); return ok('Request type saved. Requests already in progress keep their original approval chain.');
  });
}
export async function setDelegation(_: State, fd: FormData): Promise<State> {
  return run(async () => {
    const v = z.object({ delegate: uuid, ends: z.string().min(8, 'choose when this ends'), reason: z.string().min(3, 'give a short reason').max(300) }).parse(clean(fd));
    const s = await requireStaff();
    const { error } = await admin().rpc('set_delegation', { p_actor: s.userId, p_delegate: v.delegate, p_ends: new Date(v.ends).toISOString(), p_reason: v.reason });
    if (error) throw error; refresh(); return ok('Delegation set. It applies only to non-privileged approval steps and never to your own requests.');
  });
}
export async function endDelegation(_: State, fd: FormData): Promise<State> {
  return run(async () => {
    const id = uuid.parse(fd.get('id')); const s = await requireStaff();
    const { error } = await admin().rpc('end_delegation', { p_actor: s.userId, p_id: id }); if (error) throw error; refresh(); return ok('Delegation ended.');
  });
}
