-- Workflow engine, delegation, department scoping and template governance. Rolls back.
begin;
create or replace function pg_temp.fails(sql text, expect text) returns void language plpgsql as $$
begin
  begin execute sql; raise exception 'FAILED: expected error containing "%" but succeeded: %', expect, sql;
  exception when others then if sqlerrm like 'FAILED%' then raise; end if; if position(expect in sqlerrm) = 0 then raise exception 'FAILED: wrong error "%" (wanted "%") for %', sqlerrm, expect, sql; end if; end;
end $$;
create or replace function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as $$ begin if not cond then raise exception 'FAILED: %', msg; end if; end $$;
create function pg_temp.u(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000000f00' || n)::uuid $$;

-- 1 CEO, 2 CFO, 3 finance dept manager (scoped), 4 marketing dept manager (scoped), 5 requester (finance staff), 6 developer, 7 CFO+CEO holder, 8 hr manager, 9 CTO
insert into auth.users (id) select pg_temp.u(i) from generate_series(1,9) i;
insert into cc.staff_members (user_id, full_name, status) select pg_temp.u(i), 'User ' || i, 'active' from generate_series(1,9) i;
insert into cc.staff_roles (user_id, role_id) select pg_temp.u(v.i), r.id from (values (1,'ceo'),(2,'cfo'),(5,'finance_staff'),(6,'developer'),(7,'cfo'),(7,'ceo'),(8,'hr_manager'),(9,'cto')) v(i,k) join cc.roles r on r.key = v.k;
insert into cc.staff_roles (user_id, role_id, scope_org_unit_id) select pg_temp.u(3), r.id, (select id from cc.org_units where slug = 'finance') from cc.roles r where r.key = 'department_manager';
insert into cc.staff_roles (user_id, role_id, scope_org_unit_id) select pg_temp.u(4), r.id, (select id from cc.org_units where slug = 'marketing') from cc.roles r where r.key = 'department_manager';
create temp table fin as select id from cc.org_units where slug = 'finance';

-- org helpers
select pg_temp.assert((select count(*) from cc.org_subtree((select id from cc.org_units where slug = 'business-operations'))) >= 5, 'subtree includes the departments below a division');
select pg_temp.assert((select count(*) from cc.org_ancestors((select id from fin))) = 3, 'ancestors of finance: itself, business operations, parent company');

-- small purchase: only the requester's department manager is needed
select cc.wf_submit(pg_temp.u(5), 'purchase_request', 'Laptop', 'Needed', 500, 'USD', (select id from fin)) as small \gset
select pg_temp.assert((select total_steps from cc.wf_requests where id = :'small') = 1, 'amount thresholds skip steps that do not apply');
select pg_temp.assert(exists (select 1 from cc.notifications where user_id = pg_temp.u(3) and title = 'Approval needed'), 'the right approver is notified');
select pg_temp.assert(not exists (select 1 from cc.notifications where user_id = pg_temp.u(4) and title = 'Approval needed'), 'a manager of another department is not notified');
select pg_temp.fails(format($$ select cc.wf_decide(%L, %L, 'approved') $$, pg_temp.u(6), :'small'), 'not an approver');
select pg_temp.fails(format($$ select cc.wf_decide(%L, %L, 'approved') $$, pg_temp.u(4), :'small'), 'not an approver');
select pg_temp.fails(format($$ select cc.wf_decide(%L, %L, 'approved') $$, pg_temp.u(1), :'small'), 'not an approver');
select pg_temp.fails(format($$ select cc.wf_decide(%L, %L, 'approved') $$, pg_temp.u(5), :'small'), 'your own request');
select pg_temp.assert(not cc.wf_eligible(pg_temp.u(4), :'small') and cc.wf_eligible(pg_temp.u(3), :'small'), 'eligibility follows department scope');
select pg_temp.assert((select count(*) from cc.wf_pending_for(pg_temp.u(3))) = 1 and (select count(*) from cc.wf_pending_for(pg_temp.u(6))) = 0, 'each person sees only what they can decide');
select cc.wf_decide(pg_temp.u(3), :'small', 'approved');
select pg_temp.assert((select status from cc.wf_requests where id = :'small') = 'approved', 'the department manager completes a one-step request');
select pg_temp.assert(exists (select 1 from cc.notifications where user_id = pg_temp.u(5) and title = 'Request approved'), 'the requester is told');
select pg_temp.fails(format($$ select cc.wf_decide(%L, %L, 'approved') $$, pg_temp.u(3), :'small'), 'not pending');

-- large purchase: three steps in order, one person cannot supply two
select cc.wf_submit(pg_temp.u(5), 'purchase_request', 'Server rack', null, 12000, 'USD', (select id from fin)) as big \gset
select pg_temp.assert((select total_steps from cc.wf_requests where id = :'big') = 3, 'a large request gets the full chain');
select pg_temp.fails(format($$ select cc.wf_decide(%L, %L, 'approved') $$, pg_temp.u(2), :'big'), 'not an approver');
select cc.wf_decide(pg_temp.u(3), :'big', 'approved');
select pg_temp.assert((select current_step from cc.wf_requests where id = :'big') = 2, 'approval advances to the next step');
select pg_temp.fails(format($$ select cc.wf_decide(%L, %L, 'approved') $$, pg_temp.u(3), :'big'), 'already decided');
select cc.wf_decide(pg_temp.u(7), :'big', 'approved');                       -- user 7 holds CFO and CEO and acts as CFO
select pg_temp.fails(format($$ select cc.wf_decide(%L, %L, 'approved') $$, pg_temp.u(7), :'big'), 'already decided');
select pg_temp.assert(not cc.wf_eligible(pg_temp.u(7), :'big'), 'a person holding two roles still cannot approve twice');
select cc.wf_decide(pg_temp.u(1), :'big', 'approved');
select pg_temp.assert((select status from cc.wf_requests where id = :'big') = 'approved' and (select count(*) from cc.wf_decisions where request_id = :'big') = 3, 'three different people approved');
select pg_temp.fails($$ update cc.wf_decisions set reason = 'x' $$, 'append-only');

-- rejection and cancellation
select cc.wf_submit(pg_temp.u(5), 'expense_reimbursement', 'Conference', null, 300, 'USD', null) as rej \gset
select pg_temp.fails(format($$ select cc.wf_decide(%L, %L, 'rejected') $$, pg_temp.u(2), :'rej'), 'rejection reason');
select cc.wf_decide(pg_temp.u(2), :'rej', 'rejected', 'Not covered by policy');
select pg_temp.assert((select status from cc.wf_requests where id = :'rej') = 'rejected', 'a rejection ends the request');
select cc.wf_submit(pg_temp.u(5), 'access_request', 'Cloud console', null, null, null, null) as can \gset
select pg_temp.fails(format($$ select cc.wf_cancel(%L, %L) $$, pg_temp.u(9), :'can'), 'only the requester');
select cc.wf_cancel(pg_temp.u(5), :'can');
select pg_temp.assert((select status from cc.wf_requests where id = :'can') = 'cancelled', 'the requester can withdraw a pending request');
select pg_temp.fails(format($$ select cc.wf_cancel(%L, %L) $$, pg_temp.u(5), :'small'), 'only pending');
select pg_temp.fails($$ select cc.wf_submit('00000000-0000-0000-0000-00000000f0aa', 'access_request', 'Nope', null, null, null, null) $$, 'not permitted');
select pg_temp.fails(format($$ select cc.wf_submit(%L, 'expense_reimbursement', 'No amount', null, null, null, null) $$, pg_temp.u(5)), 'needs an amount');

-- delegation: only for non-privileged steps, never for your own request, and it expires
select cc.wf_submit(pg_temp.u(5), 'purchase_request', 'Chairs', null, 200, 'USD', (select id from fin)) as dlg \gset
select pg_temp.fails(format($$ select cc.set_delegation(%L, %L, now() + interval '90 days', 'away') $$, pg_temp.u(3), pg_temp.u(6)), 'wf_delegations_check');
select pg_temp.fails(format($$ select cc.set_delegation(%L, %L, now() + interval '3 days', 'away') $$, pg_temp.u(3), pg_temp.u(3)), 'yourself');
select pg_temp.fails(format($$ select cc.set_delegation(%L, %L, now() + interval '3 days', '  ') $$, pg_temp.u(3), pg_temp.u(6)), 'wf_delegations_reason_check');
select cc.set_delegation(pg_temp.u(3), pg_temp.u(6), now() + interval '3 days', 'On leave');
select pg_temp.assert(cc.wf_eligible(pg_temp.u(6), :'dlg'), 'a delegate can decide for a department manager');
select cc.wf_decide(pg_temp.u(6), :'dlg', 'approved');
select pg_temp.assert((select on_behalf_of from cc.wf_decisions where request_id = :'dlg') = pg_temp.u(3), 'the decision records who it was made on behalf of');
select cc.wf_submit(pg_temp.u(3), 'purchase_request', 'Own purchase', null, 100, 'USD', (select id from fin)) as own \gset
select pg_temp.assert(not cc.wf_eligible(pg_temp.u(6), :'own'), 'a delegate cannot approve the delegator''s own request');
select cc.wf_submit(pg_temp.u(5), 'access_request', 'Admin console', null, null, null, null) as acc \gset
select cc.set_delegation(pg_temp.u(9), pg_temp.u(6), now() + interval '3 days', 'Travelling');
select pg_temp.assert(not cc.wf_eligible(pg_temp.u(6), :'acc'), 'privileged approval steps cannot be delegated');
select pg_temp.fails(format($$ select cc.wf_decide(%L, %L, 'approved') $$, pg_temp.u(6), :'acc'), 'not an approver');
select cc.wf_decide(pg_temp.u(9), :'acc', 'approved');
select cc.wf_submit(pg_temp.u(5), 'purchase_request', 'Desk', null, 90, 'USD', (select id from fin)) as exp \gset
insert into cc.wf_delegations (delegator, delegate, starts_at, ends_at, reason) values (pg_temp.u(3), pg_temp.u(8), now() - interval '5 days', now() - interval '1 day', 'Past leave');
select pg_temp.assert(not cc.wf_eligible(pg_temp.u(8), :'exp'), 'an expired delegation grants nothing');
update cc.wf_delegations set starts_at = now() - interval '1 hour' where delegate = pg_temp.u(6) and delegator = pg_temp.u(3);   -- in real use the delegation started earlier than the moment it is ended
select cc.end_delegation(pg_temp.u(3), (select id from cc.wf_delegations where delegate = pg_temp.u(6) and delegator = pg_temp.u(3)));
select pg_temp.assert(not cc.wf_eligible(pg_temp.u(6), :'exp'), 'ending a delegation takes effect immediately');
select pg_temp.fails(format($$ select cc.end_delegation(%L, (select id from cc.wf_delegations limit 1)) $$, pg_temp.u(6)), 'not found');

-- template governance: privileged chains belong to the CEO; first step must always apply; running requests keep their chain
select cc.wf_submit(pg_temp.u(5), 'purchase_request', 'Pending during edit', null, 12000, 'USD', (select id from fin)) as inflight \gset
select cc.set_override(pg_temp.u(1), pg_temp.u(8), 'workflow', 'edit', 'allow', 'Workflow administrator');
select cc.wf_save_template(pg_temp.u(8), 'team_offsite', 'Team offsite', 'x', 'general', false, true, '[{"name":"People review","role_key":"hr_manager","scope":"company","min_amount":0,"sla_hours":48}]'::jsonb) as t1 \gset
select pg_temp.assert((select count(*) from cc.wf_template_steps where template_id = :'t1') = 1, 'a delegated administrator can create ordinary chains');
select pg_temp.fails(format($$ select cc.wf_save_template(%L, 'sneaky', 'Sneaky', 'x', 'general', false, true, '[{"name":"x","role_key":"ceo","scope":"company","min_amount":0,"sla_hours":48}]'::jsonb) $$, pg_temp.u(8)), 'Founder and CEO');
select pg_temp.fails(format($$ select cc.wf_save_template(%L, 'purchase_request', 'Purchase request', 'x', 'finance', true, true, '[{"name":"x","role_key":"hr_manager","scope":"company","min_amount":0,"sla_hours":48}]'::jsonb) $$, pg_temp.u(8)), 'Founder and CEO');
select pg_temp.fails(format($$ select cc.wf_save_template(%L, 'bad_role', 'Bad', 'x', 'general', false, true, '[{"name":"x","role_key":"no_such_role","scope":"company","min_amount":0,"sla_hours":48}]'::jsonb) $$, pg_temp.u(1)), 'unknown approver role');
select pg_temp.fails(format($$ select cc.wf_save_template(%L, 'skip_first', 'Skip', 'x', 'general', true, true, '[{"name":"x","role_key":"cfo","scope":"company","min_amount":500,"sla_hours":48}]'::jsonb) $$, pg_temp.u(1)), 'first step');
select pg_temp.fails(format($$ select cc.wf_save_template(%L, 'too_slow', 'Slow', 'x', 'general', false, true, '[{"name":"x","role_key":"cfo","scope":"company","min_amount":0,"sla_hours":9999}]'::jsonb) $$, pg_temp.u(1)), '1 to 720');
select pg_temp.fails(format($$ select cc.wf_save_template(%L, 'team_offsite', 'x', 'x', 'general', false, true, '[{"name":"x","role_key":"hr_manager","scope":"company","min_amount":0,"sla_hours":48}]'::jsonb) $$, pg_temp.u(6)), 'not permitted');
select cc.wf_save_template(pg_temp.u(1), 'purchase_request', 'Purchase request', 'Edited by the CEO', 'finance', true, true, '[{"name":"Executive only","role_key":"ceo","scope":"company","min_amount":0,"sla_hours":24}]'::jsonb);
select pg_temp.assert((select total_steps from cc.wf_requests where id = :'inflight') = 3 and jsonb_array_length((select steps from cc.wf_requests where id = :'inflight')) = 3, 'editing a template does not change requests already in flight');
select cc.wf_submit(pg_temp.u(5), 'purchase_request', 'After edit', null, 12000, 'USD', (select id from fin)) as after \gset
select pg_temp.assert((select total_steps from cc.wf_requests where id = :'after') = 1, 'new requests use the updated chain');

-- SLA escalation raises one alert and notifies the CEO once; deciding closes the alert
select cc.wf_submit(pg_temp.u(5), 'expense_reimbursement', 'Slow one', null, 50, 'USD', null) as slow \gset
update cc.wf_requests set due_at = now() - interval '1 hour' where id = :'slow';
select pg_temp.assert(cc.wf_escalate_overdue() >= 1, 'an overdue request is escalated');
select pg_temp.assert(exists (select 1 from cc.alerts where kind = 'workflow_overdue' and source = :'slow' and resolved_at is null), 'escalation raises an alert');
select pg_temp.assert(cc.wf_escalate_overdue() = 0, 'a request is escalated only once per step');
select cc.wf_decide(pg_temp.u(2), :'slow', 'approved');
select pg_temp.assert(not exists (select 1 from cc.alerts where kind = 'workflow_overdue' and source = :'slow' and resolved_at is null), 'a decision closes the overdue alert');

-- permissions, department reports, public isolation
select pg_temp.assert(cc.has_permission(pg_temp.u(1), 'workflow', 'edit') and not cc.has_permission(pg_temp.u(6), 'workflow', 'view'), 'only the right roles see workflow administration');
insert into cc.reports (kind, period_start, period_end, payload, sources, org_unit_id) values ('department','2026-01-01','2026-01-31','{}','{}',(select id from fin)),('department','2026-01-01','2026-01-31','{}','{}',(select id from cc.org_units where slug = 'marketing'));
select pg_temp.fails($$ insert into cc.reports (kind, period_start, period_end, payload, sources, org_unit_id) values ('department','2026-01-01','2026-01-31','{}','{}',(select id from cc.org_units where slug = 'finance')) $$, 'reports_unique_scope');
set local role anon;
select pg_temp.fails($$ select 1 from cc.wf_requests $$, 'permission denied');
select pg_temp.fails($$ select 1 from cc.wf_templates $$, 'permission denied');
select pg_temp.fails($$ select cc.wf_pending_for('00000000-0000-0000-0000-00000000f001') $$, 'permission denied');
reset role;
rollback;
select 'workflow tests passed' as result;
