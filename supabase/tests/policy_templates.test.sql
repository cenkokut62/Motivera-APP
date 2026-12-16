-- Policy templates (U2a): a firm starts a policy from the Avans template, rules carry sentences,
-- drafts keep them, isolation and permissions hold. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000015a0', 'pt-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000015a1', 'pt-member-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000015b0', 'pt-owner-b@example.invalid');
select create_tenant_with_owner('Marmara Gıda', 'pt-test-a', '00000000-0000-4000-a000-0000000015a0');
select create_tenant_with_owner('Toros Kimya', 'pt-test-b', '00000000-0000-4000-a000-0000000015b0');
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000015a1' from public.tenants where slug = 'pt-test-a';

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create temp table ids (name text primary key, id uuid);
grant all on ids to public;

-- 1-2: everyone reads the templates
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000015a1');
select is((select name from public.policy_templates where key = 'advance'), 'Avans Yönetmeliği',
  'members read the templates');
select is((select count(*) from public.policy_template_parameters where template_key = 'advance'), 26::bigint,
  'the Avans template has 26 rules');

-- 3: a member without policies.manage cannot start one
select throws_ok($$select public.create_policy_from_template(pg_temp.tid('pt-test-a'), 'advance', null)$$,
  '42501', null, 'policies.manage is needed to start a policy');

-- 4-9: the owner starts one; every rule is valid and carries its sentence
select pg_temp.as_user('00000000-0000-4000-a000-0000000015a0');
insert into ids values ('policy', public.create_policy_from_template(pg_temp.tid('pt-test-a'), 'advance', ''));
select is((select name || '/' || template_key from public.policies where id = (select id from ids where name = 'policy')),
  'Avans Yönetmeliği/advance', 'an empty name takes the template''s name');
select is((select count(*) from public.policy_parameters p join public.policy_versions v on v.id = p.policy_version_id
  where v.policy_id = (select id from ids where name = 'policy') and v.status = 'draft'), 26::bigint,
  'the draft gets all 26 rules');
select is((select sentence from public.policy_parameters where code = 'P-06' and tenant_id = pg_temp.tid('pt-test-a')),
  'Tek seferde istenen tutar net maaşın {value} oranını geçemez.', 'a rule keeps its sentence');
select is((select option_labels ->> 'indefinite' from public.policy_parameters
  where code = 'P-01' and tenant_id = pg_temp.tid('pt-test-a')), 'Belirsiz süreli', 'choice rules keep their labels');
select ok((select body like '## 1. Amaç%' from public.policy_versions
  where policy_id = (select id from ids where name = 'policy')), 'the draft gets the template text');
select throws_ok($$select public.create_policy_from_template(pg_temp.tid('pt-test-a'), 'advance', 'Avans Yönetmeliği')$$,
  '23505', 'Bu adla bir yönetmelik zaten var', 'two policies cannot share a name');

-- 10-11: a published policy's new draft keeps the sentences; a sentence has one value slot
select ok(public.publish_policy_version((select id from public.policy_versions
  where policy_id = (select id from ids where name = 'policy'))) = 1, 'the template draft publishes');
insert into ids values ('draft2', public.create_policy_draft((select id from ids where name = 'policy')));
select is((select count(*) from public.policy_parameters
  where policy_version_id = (select id from ids where name = 'draft2')
    and sentence is not null and topic is not null), 26::bigint, 'a new draft copies sentences and topics');
select throws_ok($$update public.policy_parameters set sentence = '{value} ile {value}'
  where code = 'P-02' and policy_version_id in (select id from public.policy_versions where status = 'draft')$$,
  '22023', null, 'a sentence has at most one value slot');

-- 13-14: isolation; templates are read-only
select pg_temp.as_user('00000000-0000-4000-a000-0000000015b0');
select is((select count(*) from public.policy_parameters where tenant_id = pg_temp.tid('pt-test-a')), 0::bigint,
  'another firm reads no rule of the policy');
select throws_ok($$update public.policy_templates set name = 'Değişti' where key = 'advance'$$, '42501', null,
  'firms cannot change templates');

select * from finish();
rollback;
