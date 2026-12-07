import { admin } from '@/lib/supabase/admin';
import { requireStaff, can } from '@/lib/cc/authz';
import { rateLimit } from '@/lib/rate-limit';
import { NAV_GROUPS } from '@/lib/cc/nav-config';
import { sanitizeQuery, capGroups, type Hit } from '@/lib/cc/search-core';
import { docResource } from '@/lib/cc/doc-policy';

export const dynamic = 'force-dynamic';
const B = '/command-center';

/** Company-wide search. Every group is included only if the searcher holds the matching view permission. */
export async function GET(req: Request) {
  let staff; try { staff = await requireStaff(); } catch { return Response.json({ error: 'forbidden' }, { status: 403 }); }
  if (!rateLimit(`search:${staff.userId}`, 90, 60_000)) return Response.json({ error: 'rate limited' }, { status: 429 });
  const q = sanitizeQuery(new URL(req.url).searchParams.get('q') ?? '');
  if (!q) return Response.json({ hits: [] });
  const like = `%${q}%`; const db = admin(); const ceo = staff.roles.includes('ceo');
  const perm = (r: string) => can(staff, r, 'view');
  const [hr, team, crm, legal, legalConf, cms, fin, prod, proj, eng, sup, wfAll] = await Promise.all(['hr', 'team', 'crm', 'legal', 'legal_confidential', 'cms', 'finance', 'products', 'projects', 'engineering', 'support', 'workflow'].map(perm));
  const hits: Hit[] = []; const tasks: PromiseLike<unknown>[] = [];
  const add = (p: PromiseLike<unknown>) => tasks.push(p);

  for (const g of NAV_GROUPS) for (const [label, href, res] of g.items) if (label.toLowerCase().includes(q.toLowerCase()) && (!res || (await perm(res)))) hits.push({ group: 'Pages', title: label, subtitle: g.title, href });
  if (hr) add(db.from('hr_employees').select('full_name,position_title').ilike('full_name', like).limit(5).then(({ data }) => (data ?? []).forEach((r: any) => hits.push({ group: 'People', title: r.full_name, subtitle: r.position_title ?? undefined, href: `${B}/hr` }))));
  if (team) add(db.from('staff_members').select('full_name,designation').ilike('full_name', like).limit(5).then(({ data }) => (data ?? []).forEach((r: any) => hits.push({ group: 'Staff accounts', title: r.full_name, subtitle: r.designation ?? undefined, href: `${B}/team` }))));
  if (crm) {
    add(db.from('crm_companies').select('name,kind').ilike('name', like).limit(5).then(({ data }) => (data ?? []).forEach((r: any) => hits.push({ group: 'Companies and contacts', title: r.name, subtitle: r.kind, href: `${B}/crm` }))));
    add(db.from('crm_contacts').select('full_name,email').ilike('full_name', like).limit(5).then(({ data }) => (data ?? []).forEach((r: any) => hits.push({ group: 'Companies and contacts', title: r.full_name, subtitle: r.email ?? undefined, href: `${B}/crm` }))));
    add(db.from('crm_deals').select('title,stage').ilike('title', like).limit(5).then(({ data }) => (data ?? []).forEach((r: any) => hits.push({ group: 'Deals', title: r.title, subtitle: r.stage, href: `${B}/crm/pipeline` }))));
  }
  if (legal || legalConf || hr) add(db.from('documents').select('id,title,category,confidentiality').ilike('title', like).limit(25).then(({ data }) => (data ?? []).filter((d: any) => { const r = docResource(d.category, d.confidentiality); return (r === 'legal' && legal) || (r === 'legal_confidential' && legalConf) || (r === 'hr' && hr); }).forEach((d: any) => hits.push({ group: 'Documents', title: d.title, subtitle: d.category, href: `${B}/legal/${d.id}` }))));
  if (cms) add(db.from('cms_documents').select('id,title,type,status').ilike('title', like).limit(5).then(({ data }) => (data ?? []).forEach((r: any) => hits.push({ group: 'Website content', title: r.title, subtitle: `${r.type.replace('_', ' ')}, ${r.status.replace('_', ' ')}`, href: `${B}/cms/${r.id}` }))));
  if (fin) {
    for (const col of ['number', 'counterparty']) add(db.from('invoices').select('number,counterparty,direction').ilike(col, like).limit(5).then(({ data }) => (data ?? []).forEach((r: any) => { const t = `${r.number}, ${r.counterparty}`; if (!hits.some((h) => h.group === 'Invoices' && h.title === t)) hits.push({ group: 'Invoices', title: t, subtitle: r.direction, href: `${B}/finance/invoices` }); })));
    add(db.from('vendors').select('name').ilike('name', like).limit(5).then(({ data }) => (data ?? []).forEach((r: any) => hits.push({ group: 'Vendors', title: r.name, href: `${B}/finance/vendors` }))));
  }
  if (prod) add(db.from('products').select('slug,name,category').ilike('name', like).limit(5).then(({ data }) => (data ?? []).forEach((r: any) => hits.push({ group: 'Products', title: r.name, subtitle: r.category ?? undefined, href: `${B}/products/${r.slug}` }))));
  if (proj) {
    let allowed: string[] | null = null;
    if (!ceo) { const { data } = await db.from('project_members').select('project_id').eq('user_id', staff.userId); allowed = (data ?? []).map((m: any) => m.project_id); }
    if (allowed === null || allowed.length) { let pq = db.from('projects').select('name,status').ilike('name', like).limit(5); if (allowed) pq = pq.in('id', allowed); add(pq.then(({ data }) => (data ?? []).forEach((r: any) => hits.push({ group: 'Projects', title: r.name, subtitle: r.status, href: `${B}/projects` })))); }
  }
  if (eng) add(db.from('incidents').select('title,severity,status').ilike('title', like).limit(5).then(({ data }) => (data ?? []).forEach((r: any) => hits.push({ group: 'Incidents', title: r.title, subtitle: `${r.severity}, ${r.status}`, href: `${B}/engineering/incidents` }))));
  if (sup) add(db.schema('public').from('support_requests').select('id,subject,status').ilike('subject', like).limit(5).then(({ data }) => (data ?? []).forEach((r: any) => hits.push({ group: 'Support requests', title: r.subject, subtitle: r.status, href: `${B}/support/${r.id}` }))));
  { let wq = db.from('wf_requests').select('id,title,status').ilike('title', like).limit(5); if (!wfAll) wq = wq.eq('requested_by', staff.userId);
    add(wq.then(({ data }) => (data ?? []).forEach((r: any) => hits.push({ group: 'Requests', title: r.title, subtitle: r.status, href: `${B}/workflow/${r.id}` })))); }
  await Promise.all(tasks);
  return Response.json({ hits: capGroups(hits) }, { headers: { 'Cache-Control': 'no-store' } });
}
