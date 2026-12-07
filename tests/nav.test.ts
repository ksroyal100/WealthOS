import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { NAV_GROUPS } from '@/lib/cc/nav-config';
import { sanitizeQuery, capGroups, MAX_PER_GROUP } from '@/lib/cc/search-core';

const migrations = fs.readdirSync('supabase/migrations').map((f) => fs.readFileSync(path.join('supabase/migrations', f), 'utf8')).join('\n');
const pageExists = (href: string) => fs.existsSync(path.join('app', href, 'page.tsx'));

describe('Command Center navigation', () => {
  const items = NAV_GROUPS.flatMap((g) => g.items);
  it.each(items)('%s links to a page that exists', (_label, href) => { expect(pageExists(href)).toBe(true); });
  it('has no duplicate links or labels', () => { expect(new Set(items.map((i) => i[1])).size).toBe(items.length); expect(new Set(items.map((i) => i[0])).size).toBe(items.length); });
  it('only uses permission resources that the database actually defines', () => {
    const resources = [...new Set(items.map((i) => i[2]).filter(Boolean))] as string[];
    for (const r of resources) expect(migrations, `resource "${r}" is not seeded in any migration`).toMatch(new RegExp(`'${r}'`));
  });
});

describe('search input handling', () => {
  it('removes characters that could change a pattern or a filter', () => {
    expect(sanitizeQuery('100%_safe')).toBe('100 safe'); expect(sanitizeQuery(`a,b(c)"d'e;f:g*h\\i`)).toBe('a b c d e f g h i'); expect(sanitizeQuery('  two   spaces ')).toBe('two spaces');
  });
  it('ignores queries that are too short and caps long ones', () => { expect(sanitizeQuery('a')).toBeNull(); expect(sanitizeQuery('  %  ')).toBeNull(); expect(sanitizeQuery('x'.repeat(500))!.length).toBe(60); });
  it('limits how many results one group can return', () => {
    const hits = Array.from({ length: 12 }, (_, i) => ({ group: 'People', title: `p${i}`, href: '/x' })).concat([{ group: 'Deals', title: 'd', href: '/y' }]);
    const out = capGroups(hits); expect(out.filter((h) => h.group === 'People')).toHaveLength(MAX_PER_GROUP); expect(out.filter((h) => h.group === 'Deals')).toHaveLength(1);
  });
});
