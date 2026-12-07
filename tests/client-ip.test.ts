import { describe, it, expect } from 'vitest';
import { clientIp } from '@/lib/client-ip';
const H = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });
describe('clientIp', () => {
  it('ignores a spoofed left-most X-Forwarded-For entry', () => expect(clientIp(H({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9' }))).toBe('203.0.113.9'));
  it('honours the configured number of trusted hops', () => expect(clientIp(H({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9, 10.0.0.1' }), 2)).toBe('203.0.113.9'));
  it('prefers platform-set headers', () => expect(clientIp(H({ 'x-vercel-forwarded-for': '198.51.100.7', 'x-forwarded-for': '6.6.6.6' }))).toBe('198.51.100.7'));
  it('falls back safely', () => expect(clientIp(H({}))).toBe('unknown'));
});
