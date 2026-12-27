-- Opening a group conversation is its own permission. Whoever could open one keeps it.

-- sync:permissions:start
insert into public.permissions (key, module) values ('chat.groups', 'chat');
-- sync:permissions:end

create or replace function private.permission_feature(p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_key like 'employees.documents.%' then 'hr_documents'
    when p_key like 'employees.payroll.%' then 'hr_payroll'
    when p_key like 'employees.special.%' then 'hr_special'
    when p_key like 'employees.discipline.%' then 'hr_discipline'
    when p_key like 'employees.leave.%' or p_key = 'calendars.manage' then 'leave'
    when p_key = 'employees.fields.manage' then 'hr_fields'
    when p_key = 'checklists.manage' then 'hr_checklists'
    when p_key like 'flows.%' or p_key like 'policies.%' then 'flows'
    when p_key = 'announcements.manage' then 'announcements'
    when p_key = 'documents.manage' then 'documents'
    when p_key = 'assets.manage' then 'assets'
    when p_key like 'advances.%' then 'advance'
    when p_key like 'employees.training.%' then 'training'
    when p_key like 'surveys.%' then 'survey'
    when p_key like 'performance.%' then 'performance'
    when p_key like 'api.%' then 'api'
    when p_key like 'chat.%' then 'chat'
  end
$$;

update public.role_templates set permission_keys = permission_keys || array['chat.groups']
where 'panel.access' = any (permission_keys);
insert into public.role_permissions (tenant_id, role_id, permission_key)
select p.tenant_id, p.role_id, 'chat.groups' from public.role_permissions p
where p.permission_key = 'panel.access'
on conflict do nothing;

create or replace function private.chat_start(p_tenant_id uuid, p_users uuid[], p_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.require_chat_user(p_tenant_id);
  v_others uuid[] := array(select distinct u from unnest(p_users) u where u <> v_me);
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_key text;
  v_id uuid;
begin
  if cardinality(v_others) = 0 or cardinality(v_others) > 99
      or exists (select 1 from unnest(v_others) u where u not in (select private.chat_users(p_tenant_id))) then
    raise exception 'Panel erişimi olan 1 ile 99 kişi seçin' using errcode = '22023';
  end if;
  if v_title is not null and not private.has_permission(p_tenant_id, 'chat.groups') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_title is null then
    if cardinality(v_others) > 1 then
      raise exception 'Gruba bir ad verin' using errcode = '22023';
    end if;
    v_key := least(v_me::text, v_others[1]::text) || ':' || greatest(v_me::text, v_others[1]::text);
    insert into private.chat_conversations (tenant_id, direct_key, created_by) values (p_tenant_id, v_key, v_me)
    on conflict (tenant_id, direct_key) do nothing returning id into v_id;
    if v_id is null then
      -- Opened by the other person and still empty: show it to the caller as well.
      update private.chat_conversations set created_by = case when last_message_at is null then v_me else created_by end
      where tenant_id = p_tenant_id and direct_key = v_key returning id into v_id;
      return v_id;
    end if;
  else
    if length(v_title) > 80 then
      raise exception 'Grup adı en çok 80 karakter olabilir' using errcode = '22023';
    end if;
    insert into private.chat_conversations (tenant_id, title, created_by) values (p_tenant_id, v_title, v_me)
    returning id into v_id;
  end if;
  insert into private.chat_members (conversation_id, tenant_id, user_id, is_manager)
  select v_id, p_tenant_id, u, u = v_me and v_title is not null from unnest(v_others || v_me) u;
  if v_title is not null then
    perform private.chat_note(v_id, 'created');
    perform private.chat_emit(v_id, 'change');
  end if;
  return v_id;
end
$$;
