-- Corporate workflow engine, delegation, department linkage and department reports. ADDITIVE ONLY.

insert into cc.permissions (resource, action) select 'workflow', a from unnest(array['view','create','edit','approve','export','delete']) a;
insert into cc.role_permissions select r.id, p.id from cc.roles r, cc.permissions p where r.key = 'ceo' and p.resource = 'workflow' on conflict do nothing;
insert into cc.role_permissions select r.id, p.id from cc.roles r, cc.permissions p where r.key in ('coo','cfo','auditor') and p.resource = 'workflow' and p.action = 'view' on conflict do nothing;

-- ---------- organization helpers ----------
create function cc.org_subtree(p_unit uuid) returns setof uuid language sql stable security definer set search_path = cc, pg_temp as $$
  with recursive t as (select id from org_units where id = p_unit union all select o.id from org_units o join t on o.parent_id = t.id) select id from t $$;
create function cc.org_ancestors(p_unit uuid) returns setof uuid language sql stable security definer set search_path = cc, pg_temp as $$
  with recursive t as (select id, parent_id from org_units where id = p_unit union all select o.id, o.parent_id from org_units o join t on o.id = t.parent_id) select id from t $$;

alter table cc.projects add column if not exists org_unit_id uuid references cc.org_units(id);
alter table cc.reports add column if not exists org_unit_id uuid references cc.org_units(id);
alter table cc.reports drop constraint if exists reports_kind_check;
alter table cc.reports add constraint reports_kind_check check (kind in ('daily','weekly','monthly','annual','department'));
alter table cc.reports drop constraint if exists reports_kind_period_start_key;
create unique index reports_unique_scope on cc.reports (kind, period_start, coalesce(org_unit_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ---------- workflow templates (configurable approval chains) ----------
create table cc.wf_templates (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_]{2,40}$'),
  name text not null check (length(name) between 2 and 80), description text,
  category text not null default 'general' check (category in ('finance','hr','legal','it','operations','general')),
  amount_field boolean not null default false, active boolean not null default true,
  created_by uuid references auth.users(id), created_at timestamptz not null default now());
create table cc.wf_template_steps (
  id uuid primary key default gen_random_uuid(), template_id uuid not null references cc.wf_templates(id) on delete cascade,
  step_no integer not null check (step_no between 1 and 6), name text not null,
  approver_role_key text not null references cc.roles(key),
  scope text not null default 'company' check (scope in ('company','requester_department')),
  min_amount numeric(14,2) not null default 0 check (min_amount >= 0), sla_hours integer not null default 72 check (sla_hours between 1 and 720),
  unique (template_id, step_no));

-- ---------- workflow requests (each request carries a snapshot of its approval chain) ----------
create table cc.wf_requests (
  id uuid primary key default gen_random_uuid(), template_id uuid not null references cc.wf_templates(id),
  title text not null check (length(title) between 3 and 200), details text check (length(details) <= 4000),
  amount numeric(14,2) check (amount is null or amount >= 0), currency char(3),
  org_unit_id uuid references cc.org_units(id), requested_by uuid not null references auth.users(id),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  steps jsonb not null, current_step integer not null default 1 check (current_step >= 1), total_steps integer not null check (total_steps between 1 and 6),
  due_at timestamptz, escalated_at timestamptz, created_at timestamptz not null default now(), decided_at timestamptz,
  check (current_step <= total_steps));
create index on cc.wf_requests (status, due_at);
create index on cc.wf_requests (requested_by, created_at desc);
create table cc.wf_decisions (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references cc.wf_requests(id) on delete restrict,
  step_no integer not null, decided_by uuid not null references auth.users(id), on_behalf_of uuid references auth.users(id),
  decision text not null check (decision in ('approved','rejected')), reason text, at timestamptz not null default now(),
  unique (request_id, step_no), unique (request_id, decided_by));
create trigger wf_decisions_no_change before update or delete on cc.wf_decisions for each row execute function cc.revision_immutable();
create table cc.wf_delegations (
  id uuid primary key default gen_random_uuid(), delegator uuid not null references cc.staff_members(user_id), delegate uuid not null references cc.staff_members(user_id),
  starts_at timestamptz not null default now(), ends_at timestamptz not null, reason text not null check (length(trim(reason)) > 0),
  created_at timestamptz not null default now(), check (delegator <> delegate), check (ends_at > starts_at), check (ends_at <= starts_at + interval '30 days'));

-- Does this person hold the step's role in a way that applies to this request?
create function cc.wf_holds_role(p_user uuid, p_role text, p_scope text, p_unit uuid) returns boolean language sql stable security definer set search_path = cc, pg_temp as $$
  select exists (select 1 from staff_roles sr join roles ro on ro.id = sr.role_id join staff_members s on s.user_id = sr.user_id
    where sr.user_id = p_user and s.status = 'active' and ro.key = p_role
      and (sr.scope_org_unit_id is null or (p_scope = 'requester_department' and p_unit is not null and sr.scope_org_unit_id in (select cc.org_ancestors(p_unit))))) $$;

create function cc.wf_eligible(p_user uuid, p_request uuid) returns boolean language plpgsql stable security definer set search_path = cc, pg_temp as $$
declare r wf_requests%rowtype; st jsonb; rk text; sc text; priv boolean;
begin
  select * into r from wf_requests where id = p_request;
  if not found or r.status <> 'pending' or r.requested_by = p_user then return false; end if;
  if not exists (select 1 from staff_members where user_id = p_user and status = 'active') then return false; end if;
  if exists (select 1 from wf_decisions where request_id = r.id and (decided_by = p_user or on_behalf_of = p_user)) then return false; end if;
  st := r.steps -> (r.current_step - 1); rk := st ->> 'role_key'; sc := st ->> 'scope';
  if wf_holds_role(p_user, rk, sc, r.org_unit_id) then return true; end if;
  select privileged into priv from roles where key = rk;
  if not priv and exists (select 1 from wf_delegations g where g.delegate = p_user and (now() >= g.starts_at and now() < g.ends_at) and g.delegator <> r.requested_by
      and wf_holds_role(g.delegator, rk, sc, r.org_unit_id) and not exists (select 1 from wf_decisions d where d.request_id = r.id and (d.decided_by = g.delegator or d.on_behalf_of = g.delegator))) then return true; end if;
  return false;
end $$;

create function cc.wf_pending_for(p_user uuid) returns setof uuid language sql stable security definer set search_path = cc, pg_temp as $$
  select r.id from wf_requests r where r.status = 'pending' and cc.wf_eligible(p_user, r.id) order by r.due_at nulls last $$;

create function cc.wf_notify_step(p_request uuid) returns void language plpgsql security definer set search_path = cc, pg_temp as $$
declare r wf_requests%rowtype; rk text; sc text;
begin
  select * into r from wf_requests where id = p_request; rk := r.steps -> (r.current_step - 1) ->> 'role_key'; sc := r.steps -> (r.current_step - 1) ->> 'scope';
  insert into notifications (user_id, title, body)
  select distinct sr.user_id, 'Approval needed', r.title from staff_roles sr join roles ro on ro.id = sr.role_id join staff_members s on s.user_id = sr.user_id
  where ro.key = rk and s.status = 'active' and sr.user_id <> r.requested_by
    and (sr.scope_org_unit_id is null or (sc = 'requester_department' and r.org_unit_id is not null and sr.scope_org_unit_id in (select cc.org_ancestors(r.org_unit_id))));
end $$;

create function cc.wf_submit(p_user uuid, p_key text, p_title text, p_details text, p_amount numeric, p_currency char(3), p_unit uuid) returns uuid
language plpgsql security definer set search_path = cc, pg_temp as $$
declare t wf_templates%rowtype; stp jsonb; rid uuid;
begin
  if not exists (select 1 from staff_members where user_id = p_user and status = 'active') then raise exception 'not permitted'; end if;
  select * into t from wf_templates where key = p_key and active; if not found then raise exception 'unknown or inactive request type'; end if;
  if t.amount_field and (p_amount is null or p_currency is null) then raise exception 'this request type needs an amount and currency'; end if;
  select jsonb_agg(jsonb_build_object('name', s.name, 'role_key', s.approver_role_key, 'scope', s.scope, 'sla_hours', s.sla_hours) order by s.step_no) into stp
  from wf_template_steps s where s.template_id = t.id and s.min_amount <= coalesce(p_amount, 0);
  if stp is null then raise exception 'this request type has no approval steps'; end if;
  insert into wf_requests (template_id, title, details, amount, currency, org_unit_id, requested_by, steps, total_steps, due_at)
  values (t.id, p_title, p_details, p_amount, p_currency, p_unit, p_user, stp, jsonb_array_length(stp), now() + make_interval(hours => (stp -> 0 ->> 'sla_hours')::int)) returning id into rid;
  perform wf_notify_step(rid);
  insert into audit_log (actor_id, action, resource, record_id, outcome, meta) values (p_user, 'submit', 'workflow_request', rid::text, 'success', jsonb_build_object('type', p_key, 'steps', jsonb_array_length(stp)));
  return rid;
end $$;

create function cc.wf_decide(p_actor uuid, p_request uuid, p_decision text, p_reason text default null) returns void
language plpgsql security definer set search_path = cc, pg_temp as $$
declare r wf_requests%rowtype; rk text; sc text; behalf uuid;
begin
  if p_decision not in ('approved','rejected') then raise exception 'invalid decision'; end if;
  select * into r from wf_requests where id = p_request for update;
  if not found or r.status <> 'pending' then raise exception 'request is not pending'; end if;
  if r.requested_by = p_actor then raise exception 'you cannot decide your own request'; end if;
  if exists (select 1 from wf_decisions where request_id = r.id and (decided_by = p_actor or on_behalf_of = p_actor)) then raise exception 'you have already decided this request'; end if;
  if not cc.wf_eligible(p_actor, p_request) then raise exception 'you are not an approver for this step'; end if;
  if p_decision = 'rejected' and (p_reason is null or length(trim(p_reason)) = 0) then raise exception 'a rejection reason is required'; end if;
  rk := r.steps -> (r.current_step - 1) ->> 'role_key'; sc := r.steps -> (r.current_step - 1) ->> 'scope';
  if not wf_holds_role(p_actor, rk, sc, r.org_unit_id) then       -- acting through a delegation
    select g.delegator into behalf from wf_delegations g where g.delegate = p_actor and (now() >= g.starts_at and now() < g.ends_at) and wf_holds_role(g.delegator, rk, sc, r.org_unit_id) limit 1;
  end if;
  insert into wf_decisions (request_id, step_no, decided_by, on_behalf_of, decision, reason) values (p_request, r.current_step, p_actor, behalf, p_decision, p_reason);
  if p_decision = 'rejected' then
    update wf_requests set status = 'rejected', decided_at = now() where id = p_request;
  elsif r.current_step >= r.total_steps then
    update wf_requests set status = 'approved', decided_at = now() where id = p_request;
  else
    update wf_requests set current_step = r.current_step + 1, due_at = now() + make_interval(hours => (r.steps -> r.current_step ->> 'sla_hours')::int), escalated_at = null where id = p_request;
    perform wf_notify_step(p_request);
  end if;
  update alerts set resolved_at = now() where kind = 'workflow_overdue' and source = p_request::text and resolved_at is null;
  if p_decision = 'rejected' or r.current_step >= r.total_steps then
    insert into notifications (user_id, title, body) values (r.requested_by, 'Request ' || case when p_decision = 'rejected' then 'rejected' else 'approved' end, r.title);
  end if;
  insert into audit_log (actor_id, action, resource, record_id, outcome, meta) values (p_actor, 'decide', 'workflow_request', p_request::text, p_decision, jsonb_build_object('step', r.current_step, 'of', r.total_steps, 'on_behalf_of', behalf));
end $$;

create function cc.wf_cancel(p_actor uuid, p_request uuid) returns void language plpgsql security definer set search_path = cc, pg_temp as $$
declare r wf_requests%rowtype;
begin
  select * into r from wf_requests where id = p_request for update;
  if not found or r.requested_by <> p_actor then raise exception 'only the requester can cancel a request'; end if;
  if r.status <> 'pending' then raise exception 'only pending requests can be cancelled'; end if;
  update wf_requests set status = 'cancelled', decided_at = now() where id = p_request;
  update alerts set resolved_at = now() where kind = 'workflow_overdue' and source = p_request::text and resolved_at is null;
  insert into audit_log (actor_id, action, resource, record_id, outcome) values (p_actor, 'cancel', 'workflow_request', p_request::text, 'success');
end $$;

create function cc.wf_escalate_overdue() returns integer language plpgsql security definer set search_path = cc, pg_temp as $$
declare n integer := 0; r record;
begin
  for r in select id, title from wf_requests where status = 'pending' and due_at < now() and escalated_at is null loop
    update wf_requests set escalated_at = now() where id = r.id;
    insert into alerts (severity, kind, message, source) values ('warning', 'workflow_overdue', 'Request waiting past its deadline: ' || r.title, r.id::text) on conflict do nothing;
    insert into notifications (user_id, title, body)
    select distinct sr.user_id, 'Request overdue', r.title from staff_roles sr join roles ro on ro.id = sr.role_id join staff_members s on s.user_id = sr.user_id where ro.key = 'ceo' and s.status = 'active' and sr.scope_org_unit_id is null;
    n := n + 1;
  end loop;
  return n;
end $$;

create function cc.wf_save_template(p_actor uuid, p_key text, p_name text, p_desc text, p_category text, p_amount_field boolean, p_active boolean, p_steps jsonb) returns uuid
language plpgsql security definer set search_path = cc, pg_temp as $$
declare tid uuid; s jsonb; i int := 0; had_priv boolean := false; new_priv boolean := false; prev_min numeric := -1; m numeric;
begin
  if not has_permission(p_actor, 'workflow', 'edit') then raise exception 'not permitted'; end if;
  if p_key !~ '^[a-z0-9_]{2,40}$' then raise exception 'the key may contain lowercase letters, numbers and underscores'; end if;
  if jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) not between 1 and 6 then raise exception 'a request type needs between 1 and 6 steps'; end if;
  for s in select * from jsonb_array_elements(p_steps) loop
    i := i + 1; m := coalesce((s ->> 'min_amount')::numeric, 0);
    if not exists (select 1 from roles where key = s ->> 'role_key') then raise exception 'unknown approver role in step %', i; end if;
    if coalesce(s ->> 'scope', 'company') not in ('company','requester_department') then raise exception 'invalid scope in step %', i; end if;
    if coalesce((s ->> 'sla_hours')::int, 72) not between 1 and 720 then raise exception 'the deadline in step % must be 1 to 720 hours', i; end if;
    if i = 1 and m <> 0 then raise exception 'the first step must apply to every request (minimum amount 0)'; end if;
    if m < prev_min then raise exception 'step minimum amounts must not decrease'; end if; prev_min := m;
    if (select privileged from roles where key = s ->> 'role_key') then new_priv := true; end if;
  end loop;
  select id into tid from wf_templates where key = p_key;
  if tid is not null then select exists (select 1 from wf_template_steps st join roles ro on ro.key = st.approver_role_key where st.template_id = tid and ro.privileged) into had_priv; end if;
  if (had_priv or new_priv) and not is_ceo(p_actor) then raise exception 'only the Founder and CEO can change approval chains that involve privileged roles'; end if;
  if tid is null then insert into wf_templates (key, name, description, category, amount_field, active, created_by) values (p_key, p_name, p_desc, p_category, p_amount_field, p_active, p_actor) returning id into tid;
  else update wf_templates set name = p_name, description = p_desc, category = p_category, amount_field = p_amount_field, active = p_active where id = tid; delete from wf_template_steps where template_id = tid; end if;
  i := 0;
  for s in select * from jsonb_array_elements(p_steps) loop
    i := i + 1;
    insert into wf_template_steps (template_id, step_no, name, approver_role_key, scope, min_amount, sla_hours) values (tid, i, s ->> 'name', s ->> 'role_key', coalesce(s ->> 'scope', 'company'), coalesce((s ->> 'min_amount')::numeric, 0), coalesce((s ->> 'sla_hours')::int, 72));
  end loop;
  insert into audit_log (actor_id, action, resource, record_id, outcome, meta) values (p_actor, 'save', 'workflow_template', tid::text, 'success', jsonb_build_object('key', p_key, 'steps', jsonb_array_length(p_steps)));
  return tid;
end $$;

create function cc.set_delegation(p_actor uuid, p_delegate uuid, p_ends timestamptz, p_reason text) returns uuid language plpgsql security definer set search_path = cc, pg_temp as $$
declare gid uuid;
begin
  if not exists (select 1 from staff_members where user_id = p_actor and status = 'active') then raise exception 'not permitted'; end if;
  if not exists (select 1 from staff_members where user_id = p_delegate and status = 'active') then raise exception 'the delegate must be an active staff member'; end if;
  if p_delegate = p_actor then raise exception 'you cannot delegate to yourself'; end if;
  insert into wf_delegations (delegator, delegate, ends_at, reason) values (p_actor, p_delegate, p_ends, p_reason) returning id into gid;
  insert into audit_log (actor_id, action, resource, record_id, outcome, meta) values (p_actor, 'delegate', 'staff_member', p_delegate::text, 'success', jsonb_build_object('until', p_ends, 'reason', p_reason));
  insert into notifications (user_id, title, body) values (p_delegate, 'Approvals delegated to you', 'Until ' || to_char(p_ends, 'YYYY-MM-DD'));
  return gid;
end $$;
create function cc.end_delegation(p_actor uuid, p_id uuid) returns void language plpgsql security definer set search_path = cc, pg_temp as $$
begin
  update wf_delegations set ends_at = greatest(starts_at + interval '1 millisecond', least(ends_at, now())) where id = p_id and delegator = p_actor;      -- never violates ends_at > starts_at, even if ended instantly
  if not found then raise exception 'delegation not found'; end if;
end $$;

-- ---------- default request types (editable starting points, not business facts) ----------
insert into cc.wf_templates (key, name, description, category, amount_field) values
  ('expense_reimbursement','Expense reimbursement','Reimburse a business expense.','finance',true),
  ('purchase_request','Purchase request','Ask to buy a product or service.','finance',true),
  ('access_request','System access request','Ask for access to a tool or system.','it',false),
  ('new_hire_request','New hire request','Ask to open a new position.','hr',false),
  ('policy_exception','Policy exception','Ask for an exception to a company policy.','general',false);
insert into cc.wf_template_steps (template_id, step_no, name, approver_role_key, scope, min_amount, sla_hours)
select t.id, v.n, v.nm, v.rk, v.sc, v.mn, v.sla from cc.wf_templates t join (values
  ('expense_reimbursement',1,'Finance approval','cfo','company',0,48), ('expense_reimbursement',2,'Executive approval','ceo','company',5000,72),
  ('purchase_request',1,'Department manager','department_manager','requester_department',0,48), ('purchase_request',2,'Finance approval','cfo','company',1000,48), ('purchase_request',3,'Executive approval','ceo','company',10000,72),
  ('access_request',1,'Technology approval','cto','company',0,24),
  ('new_hire_request',1,'HR review','hr_manager','company',0,72), ('new_hire_request',2,'Executive approval','ceo','company',0,72),
  ('policy_exception',1,'Operations review','coo','company',0,72), ('policy_exception',2,'Executive approval','ceo','company',0,72)
) as v(k, n, nm, rk, sc, mn, sla) on v.k = t.key;

-- ---------- lock down ----------
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'cc' loop
    execute format('alter table cc.%I enable row level security', t);
    execute format('revoke all on cc.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on cc.%I to service_role', t);
  end loop; end $$;
revoke update, delete, truncate on cc.audit_log from service_role;
revoke update, delete, truncate on cc.cms_revisions from service_role;
revoke delete on cc.cms_documents from service_role;
revoke update, delete, truncate on cc.approval_decisions from service_role;
revoke delete on cc.documents from service_role;
revoke update, delete, truncate on cc.document_versions from service_role;
revoke update, delete, truncate on cc.wf_decisions from service_role;
revoke all on function cc.org_subtree, cc.org_ancestors, cc.wf_holds_role, cc.wf_eligible, cc.wf_pending_for, cc.wf_notify_step, cc.wf_submit, cc.wf_decide, cc.wf_cancel, cc.wf_escalate_overdue, cc.wf_save_template, cc.set_delegation, cc.end_delegation from public, anon, authenticated;
grant execute on function cc.org_subtree, cc.org_ancestors, cc.wf_holds_role, cc.wf_eligible, cc.wf_pending_for, cc.wf_notify_step, cc.wf_submit, cc.wf_decide, cc.wf_cancel, cc.wf_escalate_overdue, cc.wf_save_template, cc.set_delegation, cc.end_delegation to service_role;
grant usage, select on all sequences in schema cc to service_role;
