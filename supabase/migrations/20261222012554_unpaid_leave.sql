-- Unpaid leave (ücretsiz izin; Faz 4): leave without pay, outside the annual leave balance.
-- * Policy template "unpaid_leave": U-01 is the most working days one request may ask for (example value; the firm
--   decides, there is no statutory figure).
-- * Flow template "unpaid_leave": date range + note; working days come from the person's calendar; rules: at least one
--   working day, the limit U-01, no overlap with another unpaid request of the person; the manager approves (48 business
--   hours, then the next approver). No annual-leave balance is touched and no ledger row is written.
-- * Shortcut: the pay deduction is not computed or exported yet (payroll export is a later phase); an approved
--   request is the record. Revisit with the payroll export.

insert into public.policy_templates (key, name, summary, body, sort) values
('unpaid_leave', 'Ücretsiz İzin Yönetmeliği',
 'Ücretsiz izin talebinde tek seferde istenebilecek en fazla gün.',
 $body$## 1. Amaç
Bu yönetmelik, çalışanların ücretsiz izin taleplerinin şartlarını belirler.

## 2. Kapsam
Ücretsiz izin yıllık izin bakiyesinden düşmez, izin süresi için ücret ödenmez. Gün sayıları iş günü olarak sayılır; hafta sonu ve resmi tatil izin günü değildir.

## 3. Onay
Talep yöneticinin onayına bağlıdır.$body$, 4)
on conflict (key) do nothing;

insert into public.policy_template_parameters (template_key, code, label, topic, sentence, help, type, unit, options, option_labels, value, sort) values
('unpaid_leave', 'U-01', 'Tek talepte en fazla gün', 'Ücretsiz izin',
 'Tek bir ücretsiz izin talebinde en fazla {value} istenebilir.',
 'Kanunda sabit bir sınır yoktur; firma kendi ihtiyacına göre belirler. Örnek değer 30 iş günüdür.', 'number', 'iş günü', null, null, '30', 1)
on conflict (template_key, code) do nothing;

insert into public.flow_templates (key, name, summary, policy_template_key, definition, sort) values
('unpaid_leave', 'Ücretsiz izin talebi',
 'Tarih aralığı; iş günü sayılır, gün sınırı ve çakışma kontrol edilir, yöneticinin onayından sonra biter. Yıllık izin bakiyesinden düşmez.',
 'unpaid_leave', $tpl${"start": "oku", "form": {"duplicate_minutes": 1, "fields": [{"key": "tarih", "label": "İzin tarihleri", "type": "date_range", "required": true}, {"key": "aciklama", "label": "Açıklama", "type": "text", "required": false}]}, "nodes": {"oku": {"type": "read", "source": "leave", "range": {"var": "input.tarih"}, "days_var": "gun", "fields": {"gun": "days", "cakisma": "overlap"}, "next": "kural"}, "kural": {"type": "rules", "pass": "onay", "reject": "ret", "checks": [{"id": "IG", "label": "Seçilen tarihlerde iş günü var", "ok": {"op": "gt", "args": [{"var": "vars.gun"}, 0]}}, {"id": "U-01", "label": "Tek talepte yönetmelikteki gün sınırı aşılmaz", "ok": {"op": "lte", "args": [{"var": "vars.gun"}, {"param": "U-01"}]}}, {"id": "CK", "label": "Aynı tarihlerde başka ücretsiz izin talebi yok", "ok": {"op": "eq", "args": [{"var": "vars.cakisma"}, 0]}}]}, "onay": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "tamam": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}$tpl$::jsonb, 4)
on conflict (key) do nothing;
