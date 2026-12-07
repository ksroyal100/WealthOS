import { requirePermission, can } from '@/lib/cc/authz';
import { admin } from '@/lib/supabase/admin';
import ActionForm from '@/components/cc/action-form';
import { PageHeader, Section, Pill, F, inp } from '@/components/cc/kit';
import { saveTemplate } from '@/lib/cc/actions-workflow';

export const metadata = { title: 'Workflow templates' };
const CATS = ['finance', 'hr', 'legal', 'it', 'operations', 'general'];

function Fields({ t, steps, roles }: { t?: any; steps: any[]; roles: any[] }) {
  return (<>
    <F label="Key (cannot change later)"><input required name="key" defaultValue={t?.key} readOnly={!!t} pattern="[a-z0-9_]{2,40}" className={inp} /></F>
    <F label="Name"><input required name="name" defaultValue={t?.name} className={inp} /></F>
    <F label="Category"><select name="category" defaultValue={t?.category ?? 'general'} className={inp}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></F>
    <F label="Description" span={3}><input name="description" defaultValue={t?.description ?? ''} className={inp} /></F>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="amount_field" defaultChecked={t?.amount_field} /> Requests carry an amount</label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={t ? t.active : true} /> Active (people can submit it)</label>
    <div className="md:col-span-3 space-y-3"><p className="text-sm font-medium">Approval steps, in order. A step applies only when the request amount reaches its minimum. The first step must always apply.</p>
      {[1, 2, 3, 4, 5, 6].map((n) => { const s = steps[n - 1]; return (
        <fieldset key={n} className="grid gap-2 rounded-xl border border-slate-200 p-3 md:grid-cols-5"><legend className="px-1 text-xs font-semibold text-slate-600">Step {n}{n > 1 ? ' (optional)' : ''}</legend>
          <F label="Name"><input name={`step${n}_name`} defaultValue={s?.name ?? ''} className={inp} /></F>
          <F label="Approver role"><select name={`step${n}_role`} defaultValue={s?.approver_role_key ?? ''} className={inp}>{n > 1 && <option value="">Not used</option>}{roles.map((r) => <option key={r.key} value={r.key}>{r.name}{r.privileged ? ' (privileged)' : ''}</option>)}</select></F>
          <F label="Applies to"><select name={`step${n}_scope`} defaultValue={s?.scope ?? 'company'} className={inp}><option value="company">Company-wide role holders</option><option value="requester_department">Role holder in the requester&apos;s department</option></select></F>
          <F label="From amount"><input name={`step${n}_min`} inputMode="decimal" defaultValue={s?.min_amount ?? (n === 1 ? '0' : '')} className={inp} /></F>
          <F label="Decide within (hours)"><input name={`step${n}_sla`} type="number" min={1} max={720} defaultValue={s?.sla_hours ?? 72} className={inp} /></F></fieldset>); })}</div></>);
}

export default async function Templates() {
  const staff = await requirePermission('workflow', 'view'); const db = admin();
  const [{ data: templates }, { data: steps }, { data: roles }, canEdit] = await Promise.all([db.from('wf_templates').select('*').order('name'), db.from('wf_template_steps').select('*').order('step_no'), db.from('roles').select('key,name,privileged').order('name'), can(staff, 'workflow', 'edit')]);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Workflow templates" desc="The approval chain for each type of request. Changing a template affects only new requests; anything already in progress keeps the chain it started with. Only the Founder and CEO can change chains that include privileged roles." />
      {(templates ?? []).map((t: any) => { const ts = (steps ?? []).filter((s: any) => s.template_id === t.id); return (
        <Section key={t.id} title={t.name} aside={<Pill tone={t.active ? 'good' : 'neutral'}>{t.active ? 'active' : 'inactive'}</Pill>}>
          <p className="mb-2 text-sm text-slate-600">{t.description} · {t.category}{t.amount_field ? ' · needs an amount' : ''}</p>
          <ol className="mb-3 space-y-1 text-sm">{ts.map((s: any) => <li key={s.id}>Step {s.step_no}: <b>{s.name}</b>, {String(s.approver_role_key).replace('_', ' ')}{s.scope === 'requester_department' ? " in the requester's department" : ''}{Number(s.min_amount) > 0 ? ` (from ${s.min_amount})` : ''}, within {s.sla_hours}h</li>)}</ol>
          {canEdit && <details><summary className="cursor-pointer text-sm underline">Edit this request type</summary><div className="mt-3"><ActionForm action={saveTemplate} submit="Save changes" resetOnSuccess={false}><Fields t={t} steps={ts} roles={roles ?? []} /></ActionForm></div></details>}
        </Section>); })}
      {canEdit && <Section title="New request type"><ActionForm action={saveTemplate} submit="Create request type"><Fields steps={[]} roles={roles ?? []} /></ActionForm></Section>}
    </div>
  );
}
