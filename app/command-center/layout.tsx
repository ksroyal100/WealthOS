import { requireStaff, can } from '@/lib/cc/authz';
import { admin } from '@/lib/supabase/admin';
import CcNav, { type NavGroup } from '@/components/cc/nav';
import Palette, { PaletteTrigger } from '@/components/cc/palette';
import { NAV_GROUPS } from '@/lib/cc/nav-config';
import { waitingCount } from '@/lib/cc/work';

export const dynamic = 'force-dynamic';

export default async function Layout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff();
  // Hiding links is a convenience only; every page and action re-checks permission on the server.
  const groups: NavGroup[] = [];
  for (const g of NAV_GROUPS) {
    const items: [string, string][] = [];
    for (const [label, href, res] of g.items) if (!res || (await can(staff, res, 'view'))) items.push([label, href]);
    if (items.length) groups.push({ title: g.title, items });
  }
  const [{ count }, waiting] = await Promise.all([admin().from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', staff.userId).is('read_at', null), waitingCount(staff).catch(() => 0)]);
  const badges = { Inbox: count ?? 0, 'My work': waiting };
  const who = (<div className="border-t border-white/10 pt-3 text-xs text-slate-300"><div className="font-medium text-white">{staff.fullName}</div><div>{staff.designation ?? staff.roles.join(', ')}</div></div>);
  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] md:flex">
      <a href="#cc-main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <aside className="hidden w-64 shrink-0 flex-col bg-[#0B0F0E] p-4 md:flex md:h-screen md:sticky md:top-0">
        <div className="mb-4 px-3 text-base font-semibold tracking-tight text-white">WealthOS <span className="text-emerald-300">Command Center</span></div>
        <div className="mb-4"><PaletteTrigger /></div>
        <div className="flex-1 overflow-y-auto pr-1"><CcNav groups={groups} badges={badges} /></div>{who}
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-[#0B0F0E]/95 px-4 py-3 text-white backdrop-blur md:hidden">
          <span className="font-semibold">WealthOS <span className="text-emerald-300">CC</span></span>
          <div className="flex items-center gap-2"><PaletteTrigger className="!w-auto gap-3" />
            <details className="relative"><summary className="cursor-pointer list-none rounded-xl border border-white/30 px-3 py-1.5 text-sm">Menu{(count ?? 0) + waiting > 0 ? ` (${(count ?? 0) + waiting})` : ''}</summary>
              <div className="absolute right-0 mt-2 max-h-[80vh] w-72 overflow-y-auto rounded-2xl bg-[#0B0F0E] p-3 shadow-2xl"><CcNav groups={groups} badges={badges} />{who}</div></details></div>
        </header>
        <main id="cc-main" className="mx-auto w-full max-w-[1400px] p-4 md:p-10">{children}</main>
      </div>
      <Palette />
    </div>
  );
}
