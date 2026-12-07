import { z } from 'zod';
import { requirePermission } from '@/lib/cc/authz';
import { buildReport, buildDepartmentReport } from '@/lib/cc/reports';
import { admin } from '@/lib/supabase/admin';
import { requireInUnit } from '@/lib/cc/dept';
import { reportToText, departmentToText } from '@/lib/cc/report-core';
import { rateLimit } from '@/lib/rate-limit';
import { sameOrigin } from '@/lib/cc/csrf';

const body = z.object({ kind: z.enum(['daily', 'weekly', 'monthly', 'annual', 'department']), unit: z.string().regex(/^[a-z0-9-]{2,60}$/).optional(), format: z.enum(['json', 'text']).default('json') });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'forbidden' }, { status: 403 });
  try {
    const early = await req.clone().json().catch(() => null);
    if (early?.kind === 'department') {                                    // department reports are authorized for the unit, not company-wide
      const parsed = body.safeParse(early); if (!parsed.success || !parsed.data.unit) return Response.json({ error: 'invalid input' }, { status: 422 });
      const { data: u } = await admin().from('org_units').select('id').eq('slug', parsed.data.unit).maybeSingle(); if (!u) return Response.json({ error: 'not found' }, { status: 404 });
      const st = await requireInUnit('reports', 'view', u.id);
      if (!rateLimit(`report:${st.userId}`, 10, 60_000)) return Response.json({ error: 'rate limited' }, { status: 429 });
      const d = await buildDepartmentReport(u.id, st.userId);
      if (parsed.data.format === 'text') return new Response(departmentToText(d.payload), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="wealthos-${parsed.data.unit}-report.txt"` } });
      return Response.json(d);
    }
    const staff = await requirePermission('reports', 'create');
    if (!rateLimit(`report:${staff.userId}`, 10, 60_000)) return Response.json({ error: 'rate limited' }, { status: 429 });
    const p = body.safeParse(await req.json().catch(() => null));
    if (!p.success) return Response.json({ error: 'invalid input' }, { status: 422 });
    if (p.data.kind === 'department') return Response.json({ error: 'invalid input' }, { status: 422 });
    const r = await buildReport(p.data.kind, new Date(), staff.userId);
    if (p.data.format === 'text') return new Response(reportToText(r.kind, r.payload), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="wealthos-${r.kind}-${r.start}.txt"` } });
    return Response.json(r);
  } catch (e) {
    if (e instanceof Response) return e;
    return Response.json({ error: 'server_error' }, { status: 500 });
  }
}
