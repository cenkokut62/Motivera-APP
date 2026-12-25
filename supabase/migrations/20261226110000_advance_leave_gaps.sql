-- Doc §9-10 gaps: approval time from the policy (P-13), last payment day and a notice to the advance team (P-16),
-- closing a converted or departed person's advance by hand, three leave types whose length the firm enters,
-- and a manager seeing the team's leave days.

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

---------------------------------------------------------------------------------------------- P-13 approval time
create function private.flow_sla_node(p_node jsonb, p_context jsonb)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case when jsonb_typeof(p_node -> 'sla' -> 'hours') = 'object' then
    jsonb_set(p_node, '{sla,hours}', to_jsonb(least(greatest(
      coalesce(private.flow_num(private.flow_eval(p_node -> 'sla' -> 'hours', p_context)), 48), 1), 2160)))
  else p_node end
$$;
revoke all on function private.flow_sla_node(jsonb, jsonb) from public, anon, authenticated;

select pg_temp.patch('private.flow_validate_nodes(jsonb)',
  $a$or jsonb_typeof(v_node -> 'sla' -> 'hours') <> 'number'
            or (v_node -> 'sla' ->> 'hours')::numeric not between 1 and 2160$a$,
  $b$or (case jsonb_typeof(v_node -> 'sla' -> 'hours')
              when 'number' then (v_node -> 'sla' ->> 'hours')::numeric not between 1 and 2160
              when 'object' then coalesce(v_node -> 'sla' -> 'hours' ->> 'param', '') = ''
              else true end)$b$);
select pg_temp.patch('private.flow_open_approval(public.flow_runs,text,jsonb)',
  'private.flow_approval_due(p_node, ',
  'private.flow_approval_due(private.flow_sla_node(p_node, p_run.context), ');
select pg_temp.patch('private.flow_approval_tick(integer)',
  $a$v_act := coalesce(v_node ->> 'on_timeout', 'escalate');$a$,
  $b$v_node := private.flow_sla_node(v_node, v_run.context);
        v_act := coalesce(v_node ->> 'on_timeout', 'escalate');$b$);

update public.flow_templates t set definition = jsonb_set(t.definition, '{nodes}', (
  select jsonb_object_agg(n.key, case when n.value ->> 'type' = 'approval' and n.value #>> '{sla,hours}' = '48'
    then jsonb_set(n.value, '{sla,hours}', '{"param": "P-13"}') else n.value end)
  from jsonb_each(t.definition -> 'nodes') n))
where t.policy_template_key in (select p.template_key from public.policy_template_parameters p where p.code = 'P-13');

---------------------------------------------------------------------------------------------- P-16 payment day
alter table public.advances
  add column pay_by date,
  add column pay_reminded_on date,
  add column closed_reason text check (length(closed_reason) <= 200);

create function private.notify_advance_team(p_advance public.advances, p_kind text, p_data jsonb)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select distinct p_advance.tenant_id, e.id, p_kind, p_data || jsonb_build_object('subject_name',
    (select s.first_name || ' ' || s.last_name from public.employees s where s.id = p_advance.employee_id))
  from public.employees e
  join public.role_assignments ra on ra.user_id = e.user_id and ra.tenant_id = e.tenant_id and ra.scope_type = 'tenant'
  join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'advances.manage'
  where e.tenant_id = p_advance.tenant_id and e.status <> 'left' and e.id <> p_advance.employee_id
$$;

-- An approved request: the money is due within P-16 working days (firm calendar).
create function private.set_advance_pay_by()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_days numeric;
begin
  select private.flow_num(r.context -> 'params' -> 'P-16') into v_days from public.flow_runs r where r.id = new.run_id;
  if v_days between 0 and 365 then
    new.pay_by := private.add_work_days(new.tenant_id, null,
      greatest((now() at time zone 'Europe/Istanbul')::date, new.payable_from), round(v_days)::int);
  end if;
  return new;
end
$$;
create trigger set_pay_by before insert on public.advances
  for each row when (new.run_id is not null) execute function private.set_advance_pay_by();

create function private.tell_advance_due()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.notify_advance_team(new, 'advance_payment', jsonb_build_object('due_on', new.pay_by, 'late', false));
  return null;
end
$$;
create trigger tell_advance_due after insert on public.advances
  for each row when (new.run_id is not null and new.status = 'approved') execute function private.tell_advance_due();

-- One more notice when the day has passed.
create function private.run_advance_payments(p_today date default (now() at time zone 'Europe/Istanbul')::date)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v public.advances;
  v_count int := 0;
begin
  for v in
    select a.* from public.advances a
    join public.tenants t on t.id = a.tenant_id and t.status in ('trial', 'active')
    where a.status = 'approved' and a.pay_by < p_today and a.pay_reminded_on is null
      and private.tenant_has_feature(a.tenant_id, 'advance')
    for update of a skip locked
  loop
    perform private.notify_advance_team(v, 'advance_payment', jsonb_build_object('due_on', v.pay_by, 'late', true));
    update public.advances set pay_reminded_on = p_today where id = v.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;
revoke all on function private.notify_advance_team(public.advances, text, jsonb), private.set_advance_pay_by(),
  private.tell_advance_due(), private.run_advance_payments(date) from public, anon, authenticated;
select cron.schedule('advance-payments', '20 6 * * *', 'select private.run_advance_payments()');

-- The document reminder asked for a package feature that does not exist, so it ran for every firm.
select pg_temp.patch('private.run_advance_documents(date)', $a$a.tenant_id, 'advances')$a$, $b$a.tenant_id, 'advance')$b$);

---------------------------------------------------------------------------------------------- closing by hand
create function private.close_advance(p_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.advances;
begin
  select * into v from public.advances where id = p_id for update;
  if v.id is null or not private.can_on_employee(v.employee_id, 'advances.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if private.is_my_employee(v.employee_id) then
    raise exception 'Kendi avansınızı elle kapatamazsınız' using errcode = '55000';
  end if;
  if v.status <> 'paid' or (v.converted_on is null
    and not exists (select 1 from public.employees e where e.id = v.employee_id and e.status = 'left')) then
    raise exception 'Yalnızca dönüşmüş ya da işten ayrılan kişinin açık avansı elle kapatılır' using errcode = '55000';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 1 and 200 then
    raise exception 'Kapatma nedeni yazın' using errcode = '22023';
  end if;
  update public.advances set status = 'closed', closed_reason = btrim(p_reason) where id = p_id;
end
$$;
create function public.close_advance(p_id uuid, p_reason text) returns void
language sql security invoker set search_path = '' as $$ select private.close_advance(p_id, p_reason) $$;
revoke all on function private.close_advance(uuid, text), public.close_advance(uuid, text) from public, anon, authenticated;
grant execute on function private.close_advance(uuid, text), public.close_advance(uuid, text) to authenticated;

select pg_temp.patch('private.deduct_advance_installments(uuid[],boolean)',
  'update public.advance_installments set',
  $b$if exists (select 1 from public.advances where id = any (v_advances) and closed_reason is not null) then
    raise exception 'Elle kapatılan avansın taksiti değiştirilemez' using errcode = '55000';
  end if;
  update public.advance_installments set$b$);
select pg_temp.patch('private.remove_advance_settlement(uuid)',
  'delete from public.advance_settlements where id = p_id;',
  $b$if v.closed_reason is not null then
    raise exception 'Elle kapatılan avansın kapatması değiştirilemez' using errcode = '55000';
  end if;
  delete from public.advance_settlements where id = p_id;$b$);

---------------------------------------------------------------------------------------------- notification kind
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder', 'advance_paid',
  'advance_reminder', 'advance_converted', 'advance_document', 'advance_payment', 'iban_requested', 'iban_decided'));
select pg_temp.patch('private.push_topic(text)', $a$'advance_document', $a$, $b$'advance_document', 'advance_payment', $b$);

------------------------------------------------------------------------------------------- length entered by firm
-- A rule may be left empty in a draft (or in a template); publishing refuses it.
select pg_temp.patch('private.check_policy_value(uuid,text,jsonb,jsonb)',
  $a$  v_ok := case p_type$a$,
  $b$  if jsonb_typeof(p_value) = 'null' then
    return;
  end if;
  v_ok := case p_type$b$);
select pg_temp.patch('public.publish_policy_version(uuid)',
  'perform pg_advisory_xact_lock(hashtext(v_draft.policy_id::text));',
  $b$if exists (select 1 from public.policy_parameters p
      left join public.policy_parameter_overrides o on o.parameter_id = p.id
      where p.policy_version_id = v_draft.id and jsonb_typeof(coalesce(o.value, p.value)) = 'null') then
    raise exception 'Boş bırakılan kural değerlerini girin' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_draft.policy_id::text));$b$);

update public.policy_templates set sort = sort + 3 where sort > (select sort from public.policy_templates where key = 'maternity_leave');
update public.flow_templates set sort = sort + 3 where sort > (select sort from public.flow_templates where key = 'maternity_leave');

with t(key, ord, name, summary, code, label, sentence, help, unit, field, per, check_label) as (values
  ('adoption_leave', 1, 'Evlat edinme izni', 'Evlat edinen ya da koruyucu aile olan çalışanın izni.',
   'E-01', 'Evlat edinme izni süresi', 'Evlat edinme izni en fazla {value} kullanılabilir.',
   'Süreyi mevzuata ve firma uygulamanıza göre siz girin.', 'hafta', 'sure', 7, 'Süre yönetmelikteki sınırı aşmaz'),
  ('maternity_extension', 2, 'Analık izni uzatması', 'Onaylanmış analık iznine ek süre.',
   'AU-01', 'Analık izni ek süresi', 'Analık izni uzatması en fazla {value} olabilir.',
   'Erken doğum ya da sağlık durumu için ek süre. Süreyi siz girin; talepte sağlık bilgisi sorulmaz.', 'hafta', 'sure', 7,
   'Ek süre yönetmelikteki sınırı aşmaz'),
  ('disabled_child_leave', 3, 'Engelli çocuk izni', 'Engelli ya da süreğen hastalığı olan çocuk için izin.',
   'C-01', 'Tek talepte en fazla iş günü', 'Bir talepte en fazla {value} kullanılabilir.',
   'Süreyi mevzuata ve firma uygulamanıza göre siz girin. Talepte sağlık bilgisi sorulmaz.', 'iş günü', 'gun', 1,
   'Gün sayısı yönetmelikteki sınırı aşmaz')),
policy as (
  insert into public.policy_templates (key, name, summary, body, sort)
  select t.key, t.name || ' Yönetmeliği', t.summary,
    format(E'## 1. Amaç\nBu yönetmelik %s süresini ve talebin nasıl yapılacağını belirler.\n\n## 2. Süre\nSüre aşağıdaki kuralda yazılıdır; firma yürürlükteki mevzuatı kontrol eder, kanuni sürenin altına inmez.\n\n## 3. Kapsam\nBu izin yıllık izin bakiyesinden düşmez. Talepte yalnızca tarih istenir; sağlık bilgisi yazılmaz.',
      case t.key when 'adoption_leave' then 'evlat edinme izninin' when 'maternity_extension' then 'analık izni uzatmasının'
        else 'engelli çocuk izninin' end),
    (select sort from public.policy_templates where key = 'maternity_leave') + t.ord
  from t returning key),
parameter as (
  insert into public.policy_template_parameters (template_key, code, label, topic, sentence, help, type, unit, value, sort)
  select t.key, t.code, t.label, t.name, t.sentence, t.help, 'number', t.unit, 'null'::jsonb, 1
  from t join policy p on p.key = t.key returning template_key)
insert into public.flow_templates (key, name, summary, policy_template_key, definition, sort)
select t.key, t.name || ' talebi', 'Yalnızca tarih aralığı istenir; süre ve çakışma kontrol edilir, yönetici onaylar. Yıllık izin bakiyesinden düşmez.',
  t.key,
  jsonb_set(m.definition, '{nodes,kural,checks,0}', jsonb_build_object('id', t.code, 'label', t.check_label,
    'ok', jsonb_build_object('op', 'lte', 'args', jsonb_build_array(jsonb_build_object('var', 'vars.' || t.field),
      case when t.per = 1 then jsonb_build_object('param', t.code)
        else jsonb_build_object('op', 'mul', 'args', jsonb_build_array(t.per, jsonb_build_object('param', t.code))) end)))),
  (select sort from public.flow_templates where key = 'maternity_leave') + t.ord
from t join parameter p on p.template_key = t.key
cross join (select definition from public.flow_templates where key = 'maternity_leave') m;

------------------------------------------------------------------------------------------------- team calendar
-- A manager also sees the days their direct reports are away (names and dates, never the type).
select pg_temp.patch('private.leave_calendar(uuid,date,date)',
  'or private.is_my_employee(r.subject_employee_id))',
  'or private.is_my_employee(r.subject_employee_id) or private.is_my_employee(private.flow_upper(r.subject_employee_id)))');
