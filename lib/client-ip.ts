/** Client IP for rate limiting. The LEFT-most X-Forwarded-For entry is attacker-controlled on hosts that append to the header,
 *  so we take the entry added by our own trusted proxy: `hops` from the right (default 1 = the last entry; on Vercel the header
 *  holds a single, platform-set entry so this is the same value). Set TRUSTED_PROXY_HOPS=2 behind e.g. Cloudflare + a load balancer. */
export function clientIp(h: Pick<Headers, 'get'>, hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS) || 1)): string {
  const real = h.get('x-vercel-forwarded-for') ?? h.get('x-real-ip');
  if (real) return real.split(',')[0].trim() || 'unknown';
  const parts = (h.get('x-forwarded-for') ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  return parts[Math.max(0, parts.length - hops)] ?? 'unknown';
}
