-- The ready library (doc §8.4, §18): HQ decides what each sector sees, two more flow templates, and department
-- suggestions by sector. A firm copies a template; later HQ changes do not touch the copy.

-- null sectors: offered to every firm. hidden: offered to none (the copies firms made stay).
alter table public.flow_templates add column sectors text[], add column hidden boolean not null default false;
alter table public.policy_templates add column sectors text[], add column hidden boolean not null default false;

create table public.sector_departments (
  sector text primary key check (length(sector) between 1 and 40),
  names text[] not null check (cardinality(names) between 1 and 30)
);
alter table public.sector_departments enable row level security;
revoke all on public.sector_departments from anon, authenticated;
grant select on public.sector_departments to authenticated;
create policy sector_departments_read on public.sector_departments for select to authenticated using (true);
insert into public.sector_departments (sector, names) values
  ('manufacturing', array['Üretim', 'Bakım', 'Kalite', 'Depo', 'Satın Alma', 'İnsan Kaynakları', 'Muhasebe']),
  ('food', array['Üretim', 'Gıda Güvenliği', 'Kalite', 'Depo', 'Sevkiyat', 'İnsan Kaynakları', 'Muhasebe']),
  ('textile', array['Kesim', 'Dikim', 'Kalite Kontrol', 'Ütü ve Paket', 'Depo', 'İnsan Kaynakları', 'Muhasebe']),
  ('agriculture', array['Tarla', 'Sera', 'Depo', 'Bakım', 'Muhasebe']),
  ('retail', array['Mağaza', 'Satış', 'Depo', 'Satın Alma', 'Pazarlama', 'İnsan Kaynakları', 'Muhasebe']),
  ('logistics', array['Operasyon', 'Filo', 'Depo', 'Müşteri Hizmetleri', 'İnsan Kaynakları', 'Muhasebe']),
  ('construction', array['Şantiye', 'Proje', 'Teknik Ofis', 'İş Güvenliği', 'Satın Alma', 'Muhasebe']),
  ('healthcare', array['Hekimlik', 'Hemşirelik', 'Hasta Kabul', 'Laboratuvar', 'İnsan Kaynakları', 'Muhasebe']),
  ('education', array['Akademik Kadro', 'Rehberlik', 'Öğrenci İşleri', 'Destek Hizmetleri', 'Muhasebe']),
  ('hospitality', array['Ön Büro', 'Kat Hizmetleri', 'Mutfak', 'Servis', 'Teknik Servis', 'Muhasebe']),
  ('technology', array['Yazılım', 'Ürün', 'Tasarım', 'Destek', 'Satış', 'Pazarlama', 'Finans']),
  ('finance', array['Operasyon', 'Satış', 'Risk ve Uyum', 'Müşteri Hizmetleri', 'İnsan Kaynakları', 'Finans']),
  ('services', array['Danışmanlık', 'Satış', 'Operasyon', 'Destek', 'İnsan Kaynakları', 'Finans']);

insert into public.flow_templates (key, name, summary, policy_template_key, definition, sort) values
('general_request', 'Genel talep', 'Konu ve açıklama yazılır, yönetici onaylar ya da reddeder.', null,
 '{"start": "onay", "form": {"fields": [{"key": "konu", "label": "Konu", "type": "text", "required": true}, {"key": "aciklama", "label": "Açıklama", "type": "text", "required": true}]}, "nodes": {"onay": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "tamam": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}'::jsonb, 20),
('asset_return', 'Zimmet iadesi', 'Çalışan iade edeceği eşyayı bildirir, yöneticisi teslim alındığını onaylar. Zimmet kaydı ayrıca kapatılır.', null,
 '{"start": "onay", "form": {"fields": [{"key": "esya", "label": "İade edilecek eşya", "type": "text", "required": true}, {"key": "aciklama", "label": "Açıklama", "type": "text", "required": false}]}, "nodes": {"onay": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "tamam": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}'::jsonb, 21);
select private.flow_validate(definition) from public.flow_templates where key in ('general_request', 'asset_return');

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.templates.manage', 'templates');
-- sync:hq-permissions:end
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.templates.manage' from public.hq_roles r where r.name = 'Yönetici';

-- p_type 'flow' or 'policy'; p_values: name, summary, sort, hidden, sectors (array or null).
create function private.hq_save_template(p_type text, p_key text, p_values jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_sectors text[] := case when jsonb_typeof(p_values -> 'sectors') = 'array'
    then nullif(array(select jsonb_array_elements_text(p_values -> 'sectors')), '{}') end;
  v_name text := btrim(coalesce(p_values ->> 'name', ''));
  v_summary text := btrim(coalesce(p_values ->> 'summary', ''));
  v_sort int := coalesce((p_values ->> 'sort')::int, 0);
  v_hidden boolean := coalesce((p_values ->> 'hidden')::boolean, false);
begin
  if not private.hq_has_permission('hq.templates.manage') then
    raise exception 'hq.templates.manage required' using errcode = '42501';
  end if;
  if p_type not in ('flow', 'policy') or length(v_name) not between 1 and 100 or length(v_summary) not between 1 and 300 then
    raise exception 'invalid template' using errcode = '22023';
  end if;
  if p_type = 'flow' then
    update public.flow_templates set name = v_name, summary = v_summary, sort = v_sort, hidden = v_hidden,
      sectors = v_sectors where key = p_key;
  else
    update public.policy_templates set name = v_name, summary = v_summary, sort = v_sort, hidden = v_hidden,
      sectors = v_sectors where key = p_key;
  end if;
  if not found then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (null, (select auth.uid()), 'update', p_type || '_templates', p_key, p_values);
end
$$;

create function private.hq_save_sector_departments(p_sector text, p_names text[])
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_names text[] := array(select btrim(n) from unnest(p_names) n where btrim(n) <> '');
begin
  if not private.hq_has_permission('hq.templates.manage') then
    raise exception 'hq.templates.manage required' using errcode = '42501';
  end if;
  if cardinality(v_names) = 0 then
    delete from public.sector_departments where sector = p_sector;
  else
    insert into public.sector_departments (sector, names) values (p_sector, v_names)
    on conflict (sector) do update set names = excluded.names;
  end if;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (null, (select auth.uid()), 'update', 'sector_departments', p_sector, jsonb_build_object('names', v_names));
end
$$;

create function public.hq_save_template(p_type text, p_key text, p_values jsonb) returns void
language sql security invoker set search_path = '' as $$ select private.hq_save_template(p_type, p_key, p_values) $$;
create function public.hq_save_sector_departments(p_sector text, p_names text[]) returns void
language sql security invoker set search_path = '' as $$ select private.hq_save_sector_departments(p_sector, p_names) $$;
revoke all on function private.hq_save_template(text, text, jsonb), private.hq_save_sector_departments(text, text[]),
  public.hq_save_template(text, text, jsonb), public.hq_save_sector_departments(text, text[]) from public, anon;
grant execute on function private.hq_save_template(text, text, jsonb), private.hq_save_sector_departments(text, text[]),
  public.hq_save_template(text, text, jsonb), public.hq_save_sector_departments(text, text[]) to authenticated;
