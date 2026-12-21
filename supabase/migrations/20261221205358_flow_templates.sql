-- Ready flow templates (Faz 2, PR F2.9b; doc §8.4): Motivera keeps the library (migrations write it),
-- a firm copies one into its own flows and edits the draft. The first template is the salary advance
-- flow of docs/referans/avans-yonetmeligi-ornek.md (EK-2): P-01..P-08 checks with exception, amount and
-- ratio branches, manager / department head approval. Parameter values stay in the firm's policy.
-- Left out on purpose: P-04 (open advance) and the P-10 request window need an advance module and a
-- calendar-window operator; P-13 SLA is a fixed 48 business hours in the definition (the engine takes a
-- number there); HR and finance approvals and the payment task are added by the firm (roles are theirs).

create table public.flow_templates (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name text not null,
  summary text not null,
  policy_template_key text references public.policy_templates (key),
  definition jsonb not null,
  sort int not null default 0
);
alter table public.flow_templates enable row level security;
revoke all on public.flow_templates from anon, authenticated;
grant select on public.flow_templates to authenticated;
create policy flow_templates_read on public.flow_templates for select to authenticated using (true);

select private.flow_validate(definition) from public.flow_templates;

insert into public.flow_templates (key, name, summary, policy_template_key, definition, sort) values
('salary_advance', 'Maaş avansı',
 'Avans Yönetmeliği şartlarını (P-01…P-08) kontrol eder; sağlanmazsa istisna sorar, tutara göre yönetici ve departman müdürü onayına gider ya da otomatik onaylanır.',
 'advance', $tpl${"start": "oku", "form": {"fields": [{"key": "tutar", "label": "Avans tutarı", "type": "money", "required": true, "min": {"param": "P-09"}}, {"key": "taksit", "label": "Taksit sayısı", "type": "number", "required": true, "min": 1, "max": {"param": "P-17"}}, {"key": "aciklama", "label": "Açıklama", "type": "text", "required": false}]}, "nodes": {"oku": {"type": "read", "source": "employee", "fields": {"sozlesme": "contract_type", "ise_giris": "hire_date", "deneme_bitis": "probation_end_date"}, "next": "maas"}, "maas": {"type": "read", "source": "salary", "fields": {"net_maas": "net"}, "next": "disiplin"}, "disiplin": {"type": "read", "source": "discipline", "since_months": {"param": "P-05"}, "fields": {"disiplin_sayisi": "count"}, "next": "yillik"}, "yillik": {"type": "read", "source": "runs", "since_days": 365, "outcome": "approved", "fields": {"yillik_talep": "count"}, "next": "son"}, "son": {"type": "read", "source": "runs", "since_days": {"param": "P-08"}, "outcome": "approved", "fields": {"son_talep": "count"}, "next": "hesap"}, "hesap": {"type": "compute", "assign": {"calisilan_gun": {"op": "days_between", "args": [{"var": "vars.ise_giris"}, {"op": "today"}]}, "oran": {"op": "round", "args": [{"op": "div", "args": [{"op": "mul", "args": [{"var": "input.tutar"}, 100]}, {"var": "secret.net_maas"}]}, 1]}}, "next": "kural"}, "kural": {"type": "rules", "pass": "dal", "reject": "ret", "exception": "istisna_yonetici", "checks": [{"id": "P-01", "label": "Sözleşme türü kapsamda", "ok": {"op": "in", "args": [{"var": "vars.sozlesme"}, {"param": "P-01"}]}, "exception": true}, {"id": "P-02", "label": "Asgari çalışma süresi dolmuş", "ok": {"op": "gte", "args": [{"var": "vars.calisilan_gun"}, {"param": "P-02"}]}, "exception": true}, {"id": "P-03", "label": "Deneme süresi bitmiş", "ok": {"op": "or", "args": [{"op": "not", "args": [{"param": "P-03"}]}, {"op": "or", "args": [{"op": "is_null", "args": [{"var": "vars.deneme_bitis"}]}, {"op": "lte", "args": [{"var": "vars.deneme_bitis"}, {"op": "today"}]}]}]}, "exception": true}, {"id": "P-05", "label": "Disiplin kaydı yok", "ok": {"op": "eq", "args": [{"var": "vars.disiplin_sayisi"}, 0]}, "exception": true}, {"id": "P-06", "label": "Net maaşa oranı sınırı aşmıyor", "ok": {"op": "lte", "args": [{"var": "vars.oran"}, {"param": "P-06"}]}, "exception": true}, {"id": "P-07", "label": "Yıllık talep sınırı aşılmamış", "ok": {"op": "lt", "args": [{"var": "vars.yillik_talep"}, {"param": "P-07"}]}, "exception": true}, {"id": "P-08", "label": "Önceki talepten yeterli süre geçmiş", "ok": {"op": "eq", "args": [{"var": "vars.son_talep"}, 0]}, "exception": true}]}, "istisna_yonetici": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "istisna_mudur", "rejected": "ret"}, "istisna_mudur": {"type": "approval", "approvers": [{"kind": "department_head"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "dal": {"type": "condition", "branches": [{"when": {"op": "gt", "args": [{"var": "input.tutar"}, {"param": "P-12"}]}, "next": "onay_yonetici_buyuk"}, {"when": {"op": "lte", "args": [{"var": "vars.oran"}, {"param": "P-11"}]}, "next": "tamam"}], "else": "onay_yonetici"}, "onay_yonetici": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "onay_yonetici_buyuk": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "onay_mudur", "rejected": "ret"}, "onay_mudur": {"type": "approval", "approvers": [{"kind": "department_head"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "tamam": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}$tpl$::jsonb, 1);

select private.flow_validate(definition) from public.flow_templates;

create function private.create_flow_from_template(p_tenant_id uuid, p_template text, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tpl public.flow_templates;
  v_policy uuid;
  v_flow uuid;
begin
  if not private.has_permission(p_tenant_id, 'flows.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_tpl from public.flow_templates where key = p_template;
  if v_tpl.key is null then
    raise exception 'Şablon bulunamadı' using errcode = '22023';
  end if;
  if v_tpl.policy_template_key is not null then
    select p.id into v_policy from public.policies p
    where p.tenant_id = p_tenant_id and p.template_key = v_tpl.policy_template_key
      and exists (select 1 from public.policy_versions pv where pv.policy_id = p.id and pv.status = 'published')
    order by p.created_at limit 1;
    if v_policy is null then
      raise exception 'Önce Yönetmelikler ekranından bu şablonun yönetmeliğini oluşturup yayınlayın' using errcode = '22023';
    end if;
  end if;
  insert into public.flows (tenant_id, name, policy_id)
  values (p_tenant_id, coalesce(nullif(btrim(p_name), ''), v_tpl.name), v_policy)
  returning id into v_flow;
  insert into public.flow_versions (tenant_id, flow_id, definition)
  values (p_tenant_id, v_flow, v_tpl.definition);
  return v_flow;
exception when unique_violation then
  raise exception 'Bu adla bir akış zaten var' using errcode = '23505';
end
$$;

create function public.create_flow_from_template(p_tenant_id uuid, p_template text, p_name text)
returns uuid
language sql
security invoker
set search_path = ''
as $$ select private.create_flow_from_template(p_tenant_id, p_template, p_name) $$;

revoke all on function private.create_flow_from_template(uuid, text, text),
  public.create_flow_from_template(uuid, text, text) from public, anon, authenticated;
grant execute on function private.create_flow_from_template(uuid, text, text),
  public.create_flow_from_template(uuid, text, text) to authenticated;
