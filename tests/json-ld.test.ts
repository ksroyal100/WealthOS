import { describe, it, expect } from 'vitest';
import { jsonLd } from '@/lib/json-ld';

describe('jsonLd (safe for <script type="application/ld+json">)', () => {
  it('cannot be broken out of with </script>', () => {
    const out = jsonLd({ headline: '</script><script>alert(1)</script>' });
    expect(out).not.toMatch(/<\/script/i);
    expect(out).not.toContain('<');
  });
  it('round-trips to the same data', () => {
    const v = { a: '<b>&</b>', n: 1, s: 'line\u2028sep' };
    expect(JSON.parse(jsonLd(v))).toEqual(v);
  });
});
