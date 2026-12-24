-- Texts of the system e-mails, edited in HQ (doc §12, decision 2026-12-14).
-- * Keys, placeholders and the default texts stay in packages/shared/src/email-templates.ts; the BFF falls back to them.
-- * Rows are only ever added. The newest row of a key is the text in use; one without a text means "back to the default".
--   So the table is the history as well. The rule for placeholders is checked where they are known (editor and BFF).

create table private.email_template_versions (
  id bigint generated always as identity primary key,
  key text not null check (key ~ '^[a-z_]{3,60}$'),
  subject text check (length(btrim(subject)) between 1 and 200 and subject !~ '[\r\n]'),
  html text check (length(btrim(html)) > 0 and length(html) <= 100000),
  text text check (length(btrim(text)) > 0 and length(text) <= 20000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (num_nulls(subject, html, text) in (0, 3))
);
create index on private.email_template_versions (key, id desc);
create index on private.email_template_versions (created_by);
-- Reached only through the functions below.
alter table private.email_template_versions enable row level security;
revoke all on private.email_template_versions from public, anon, authenticated, service_role;
create trigger audit_email_template_versions after insert on private.email_template_versions
  for each row execute function private.write_audit_log();

-- Without a key: the row in use of every changed template. With a key: its last 50 versions, newest first.
create function private.hq_email_templates(p_key text)
returns table (id bigint, key text, subject text, html text, "text" text, is_default boolean, created_at timestamptz, author text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.email_templates.edit') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_key is null then
    return query
      select distinct on (v.key) v.id, v.key, null::text, null::text, null::text, v.html is null, v.created_at, private.support_hq_name(v.created_by)
      from private.email_template_versions v
      order by v.key, v.id desc;
  else
    return query
      select v.id, v.key, v.subject, v.html, v.text, v.html is null, v.created_at, private.support_hq_name(v.created_by)
      from private.email_template_versions v
      where v.key = p_key order by v.id desc limit 50;
  end if;
end
$$;

-- p_base: the newest version the editor had loaded (null: none). Null texts put the default back.
create function private.hq_save_email_template(p_key text, p_base bigint, p_subject text, p_html text, p_text text)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_last private.email_template_versions;
  v_id bigint;
begin
  if not private.hq_has_permission('hq.email_templates.edit') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('email_template:' || p_key, 0));
  select * into v_last from private.email_template_versions v where v.key = p_key order by v.id desc limit 1;
  if v_last.id is distinct from p_base then
    raise exception 'changed by somebody else' using errcode = '40001';
  end if;
  -- Nothing to add when the text in use is already this one.
  if (v_last.subject, v_last.html, v_last.text) is not distinct from (btrim(p_subject), p_html, p_text) then
    return v_last.id;
  end if;
  insert into private.email_template_versions (key, subject, html, text, created_by)
  values (p_key, btrim(p_subject), p_html, p_text, (select auth.uid())) returning id into v_id;
  return v_id;
end
$$;

-- For the BFF, when a mail leaves. No row: the default text.
create function public.email_template(p_key text)
returns table (subject text, html text, "text" text)
language sql stable security definer set search_path = ''
as $$
  select l.subject, l.html, l.text from (
    select v.subject, v.html, v.text from private.email_template_versions v where v.key = p_key order by v.id desc limit 1
  ) l where l.html is not null
$$;

create function public.hq_email_templates(p_key text default null)
returns table (id bigint, key text, subject text, html text, "text" text, is_default boolean, created_at timestamptz, author text)
language sql stable security invoker set search_path = ''
as $$ select * from private.hq_email_templates(p_key) $$;
create function public.hq_save_email_template(p_key text, p_base bigint, p_subject text, p_html text, p_text text)
returns bigint
language sql security invoker set search_path = ''
as $$ select private.hq_save_email_template(p_key, p_base, p_subject, p_html, p_text) $$;

revoke all on function private.hq_email_templates(text), private.hq_save_email_template(text, bigint, text, text, text),
  public.hq_email_templates(text), public.hq_save_email_template(text, bigint, text, text, text), public.email_template(text)
  from public, anon, authenticated;
grant execute on function private.hq_email_templates(text), private.hq_save_email_template(text, bigint, text, text, text),
  public.hq_email_templates(text), public.hq_save_email_template(text, bigint, text, text, text) to authenticated;
grant execute on function public.email_template(text) to service_role;
