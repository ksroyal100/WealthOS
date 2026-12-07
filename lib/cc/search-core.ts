/** Makes a user-typed string safe to use inside an ILIKE pattern. Returns null when it is too short to search. */
export function sanitizeQuery(raw: string): string | null {
  const q = raw.normalize('NFKC').replace(/[%_\\,()"'`;:*]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return q.length >= 2 ? q : null;
}
export type Hit = { group: string; title: string; subtitle?: string; href: string };
export const MAX_PER_GROUP = 5;
export const capGroups = (hits: Hit[]): Hit[] => { const n: Record<string, number> = {}; return hits.filter((h) => (n[h.group] = (n[h.group] ?? 0) + 1) <= MAX_PER_GROUP); };
