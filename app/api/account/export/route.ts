import { sessionClient } from '@/lib/supabase/server';
import { admin } from '@/lib/supabase/admin';
import { rateLimitShared } from '@/lib/rate-limit-shared';

export const dynamic = 'force-dynamic';

/** Self-service data access / portability (GDPR Art. 15 and 20, UK GDPR, CCPA/CPRA right to know).
 *  Every query runs as the signed-in user under row level security, so only that user's own rows can ever be returned. */
export async function GET() {
  const sb = await sessionClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  if (!(await rateLimitShared(`export:${user.id}`, 3, 60 * 60_000))) return Response.json({ error: 'rate limited' }, { status: 429 });

  const [profile, subscriptions, orders, requests, messages] = await Promise.all([
    sb.from('customer_profiles').select('full_name,marketing_opt_in,created_at,updated_at'),
    sb.from('customer_subscriptions').select('id,product_slug,plan_name,status,amount,currency,billing_interval,current_period_end,cancel_at_period_end,updated_at'),
    sb.from('customer_orders').select('id,product_slug,description,amount,currency,status,created_at').order('created_at', { ascending: false }),
    sb.from('support_requests').select('id,subject,category,status,created_at,updated_at'),
    sb.from('support_messages').select('id,request_id,is_staff,body,created_at').order('created_at', { ascending: true }),
  ]);
  if ([profile, subscriptions, orders, requests, messages].some((r) => r.error)) return Response.json({ error: 'export failed' }, { status: 500 });

  await admin().from('audit_log').insert({ actor_id: user.id, action: 'export_own_data', resource: 'customer', outcome: 'success' });
  const body = { exported_at: new Date().toISOString(), account: { id: user.id, email: user.email, created_at: user.created_at }, profile: profile.data?.[0] ?? null, subscriptions: subscriptions.data, orders: orders.data, support: { requests: requests.data, messages: messages.data } };
  return new Response(JSON.stringify(body, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="wealthos-my-data.json"', 'Cache-Control': 'no-store' } });
}
