-- Shared rate limiting + privilege hardening. ADDITIVE ONLY (no existing data is touched).

-- 1. Atomic, multi-instance-safe fixed-window counter. Service role only.
create table if not exists cc.rate_hits (
  key text primary key,
  n int not null,
  reset_at timestamptz not null
);
alter table cc.rate_hits enable row level security;
revoke all on cc.rate_hits from anon, authenticated;
grant select, insert, update, delete on cc.rate_hits to service_role;
create index if not exists rate_hits_reset_idx on cc.rate_hits (reset_at);

-- Returns true while the caller is within the limit. One statement = atomic under concurrency.
create or replace function cc.rate_hit(p_key text, p_max int, p_window_seconds int)
returns boolean language plpgsql security definer set search_path = cc, pg_temp as $$
declare v_n int;
begin
  if p_key is null or length(p_key) > 200 or p_max < 1 or p_window_seconds < 1 then raise exception 'invalid rate limit arguments'; end if;
  insert into cc.rate_hits as r (key, n, reset_at) values (p_key, 1, now() + make_interval(secs => p_window_seconds))
  on conflict (key) do update
    set n = case when r.reset_at < now() then 1 else r.n + 1 end,
        reset_at = case when r.reset_at < now() then now() + make_interval(secs => p_window_seconds) else r.reset_at end
  returning n into v_n;
  if random() < 0.01 then delete from cc.rate_hits where reset_at < now() - interval '1 hour'; end if;   -- cheap self-cleaning
  return v_n <= p_max;
end $$;

create or replace function cc.rate_reset(p_key text)
returns void language sql security definer set search_path = cc, pg_temp as $$ delete from cc.rate_hits where key = p_key $$;

revoke all on function cc.rate_hit(text, int, int), cc.rate_reset(text) from public, anon, authenticated;
grant execute on function cc.rate_hit(text, int, int), cc.rate_reset(text) to service_role;

-- 2. Trigger functions must never be callable as RPC by client roles (defence in depth; triggers keep firing).
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'cc' and p.prorettype = 'trigger'::regtype loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
