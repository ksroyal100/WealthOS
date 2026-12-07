\set ON_ERROR_STOP on
do $$ declare ok1 boolean; ok2 boolean; ok3 boolean; ok4 boolean; trig_exposed int; begin
  -- limit of 2 per window: 3rd call is refused, a different key is unaffected
  perform cc.rate_reset('t:a'); perform cc.rate_reset('t:b');
  ok1 := cc.rate_hit('t:a', 2, 60); ok2 := cc.rate_hit('t:a', 2, 60); ok3 := cc.rate_hit('t:a', 2, 60); ok4 := cc.rate_hit('t:b', 2, 60);
  if not (ok1 and ok2 and not ok3 and ok4) then raise exception 'rate_hit window logic wrong: % % % %', ok1, ok2, ok3, ok4; end if;
  -- reset reopens the window
  perform cc.rate_reset('t:a');
  if not cc.rate_hit('t:a', 2, 60) then raise exception 'rate_reset did not reopen window'; end if;
  -- expired window restarts the count
  update cc.rate_hits set reset_at = now() - interval '1 second' where key = 't:b';
  if not cc.rate_hit('t:b', 1, 60) then raise exception 'expired window did not restart'; end if;
  -- client roles cannot use the limiter or touch the table
  if has_function_privilege('anon', 'cc.rate_hit(text,int,int)', 'execute') or has_function_privilege('authenticated', 'cc.rate_hit(text,int,int)', 'execute') then raise exception 'rate_hit callable by client role'; end if;
  if has_table_privilege('authenticated', 'cc.rate_hits', 'select') then raise exception 'rate_hits readable by client role'; end if;
  -- no trigger function in cc is executable by client roles
  select count(*) into trig_exposed from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'cc' and p.prorettype = 'trigger'::regtype
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'));
  if trig_exposed <> 0 then raise exception '% trigger functions still exposed to client roles', trig_exposed; end if;
  delete from cc.rate_hits where key like 't:%';
  raise notice 'ratelimit tests passed';
end $$;
