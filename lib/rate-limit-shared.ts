import 'server-only';
import { admin } from '@/lib/supabase/admin';
import { rateLimit } from '@/lib/rate-limit';

/** Database-backed limiter (works across serverless instances). Returns true while within the limit.
 *  If the database is unreachable it falls back to the per-instance limiter instead of failing open or locking users out. */
export async function rateLimitShared(key: string, max: number, windowMs: number): Promise<boolean> {
  try {
    const { data, error } = await admin().rpc('rate_hit', { p_key: key, p_max: max, p_window_seconds: Math.ceil(windowMs / 1000) });
    if (!error && typeof data === 'boolean') return data;
  } catch { /* fall through */ }
  return rateLimit(key, max, windowMs);
}
export async function resetShared(key: string): Promise<void> {
  try { await admin().rpc('rate_reset', { p_key: key }); } catch { /* best effort */ }
}
