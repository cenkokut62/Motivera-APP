-- Excuse leave (mazeret izni; Faz 4): paid fixed-day leave for marriage, a relative's death and fatherhood.
-- * Policy template "excuse_leave": the day limits are parameters M-01..M-03 (example values; the firm checks its own
--   legislation and collective agreement). Nothing is hard-coded.
-- * Flow template "excuse_leave": type + date range, working days are counted from the person's calendar, the limit of the
--   chosen type and an overlap check are rules, the manager approves (48 business hours, then the next approver).
-- * No annual-leave balance is touched (no leave_use effect, no ledger row); the leave calendar already shows it because the
--   flow reads the leave source. Other leave types (unpaid, sick) and hourly leave are separate decisions.

insert into public.policy_templates (key, name, summary, body, sort) values
('excuse_leave', 'Mazeret İzni Yönetmeliği',
 'Evlilik, yakın vefatı ve babalık izni için ücretli mazeret izni günleri.',
 $body$## 1. Amaç
Bu yönetmelik, çalışanların ücretli mazeret izni haklarını ve taleplerin şartlarını belirler.

## 2. Kapsam
Mazeret izni yıllık izin bakiyesinden düşmez. Gün sayıları iş günü olarak sayılır; hafta sonu ve resmi tatil izin günü değildir.

## 3. Mevzuat
Aşağıdaki gün sayıları örnek başlangıç değerleridir. Firma, tabi olduğu mevzuat ve toplu iş sözleşmesine göre değerleri kontrol eder ve günceller.$body$, 3)
on conflict (key) do nothing;

insert into public.policy_template_parameters (template_key, code, label, topic, sentence, help, type, unit, options, option_labels, value, sort) values
('excuse_leave', 'M-01', 'Evlilik izni', 'Mazeret izni',
 'Evlilik nedeniyle en fazla {value} ücretli izin kullanılabilir.',
 'Örnek değer 3 gündür; mevzuatınıza ve sözleşmenize göre güncelleyin.', 'number', 'gün', null, null, '3', 1),
('excuse_leave', 'M-02', 'Yakın vefatı izni', 'Mazeret izni',
 'Anne, baba, eş, kardeş veya çocuğun ölümü halinde en fazla {value} ücretli izin kullanılabilir.',
 'Örnek değer 3 gündür; mevzuatınıza ve sözleşmenize göre güncelleyin.', 'number', 'gün', null, null, '3', 2),
('excuse_leave', 'M-03', 'Babalık izni', 'Mazeret izni',
 'Eşi doğum yapan çalışan en fazla {value} ücretli babalık izni kullanabilir.',
 'Örnek değer 5 gündür; mevzuatınıza ve sözleşmenize göre güncelleyin.', 'number', 'gün', null, null, '5', 3)
on conflict (template_key, code) do nothing;

insert into public.flow_templates (key, name, summary, policy_template_key, definition, sort) values
('excuse_leave', 'Mazeret izni talebi',
 'Evlilik, yakın vefatı ya da babalık izni; iş günü sayılır, türün gün sınırı ve çakışma kontrol edilir, yöneticinin onayından sonra biter. Yıllık izin bakiyesinden düşmez.',
 'excuse_leave', $tpl${"start": "oku", "form": {"duplicate_minutes": 1, "fields": [{"key": "tur", "label": "İzin türü", "type": "list", "required": true, "options": ["Evlilik", "Yakın vefatı", "Babalık izni"]}, {"key": "tarih", "label": "İzin tarihleri", "type": "date_range", "required": true}, {"key": "aciklama", "label": "Açıklama", "type": "text", "required": false}]}, "nodes": {"oku": {"type": "read", "source": "leave", "range": {"var": "input.tarih"}, "days_var": "gun", "fields": {"gun": "days", "cakisma": "overlap"}, "next": "kural"}, "kural": {"type": "rules", "pass": "onay", "reject": "ret", "checks": [{"id": "IG", "label": "Seçilen tarihlerde iş günü var", "ok": {"op": "gt", "args": [{"var": "vars.gun"}, 0]}}, {"id": "M-01", "label": "Evlilik izni en fazla yönetmelikteki gün kadar", "ok": {"op": "or", "args": [{"op": "not", "args": [{"op": "eq", "args": [{"var": "input.tur"}, "Evlilik"]}]}, {"op": "lte", "args": [{"var": "vars.gun"}, {"param": "M-01"}]}]}}, {"id": "M-02", "label": "Yakın vefatı izni en fazla yönetmelikteki gün kadar", "ok": {"op": "or", "args": [{"op": "not", "args": [{"op": "eq", "args": [{"var": "input.tur"}, "Yakın vefatı"]}]}, {"op": "lte", "args": [{"var": "vars.gun"}, {"param": "M-02"}]}]}}, {"id": "M-03", "label": "Babalık izni en fazla yönetmelikteki gün kadar", "ok": {"op": "or", "args": [{"op": "not", "args": [{"op": "eq", "args": [{"var": "input.tur"}, "Babalık izni"]}]}, {"op": "lte", "args": [{"var": "vars.gun"}, {"param": "M-03"}]}]}}, {"id": "CK", "label": "Aynı tarihlerde başka mazeret izni talebi yok", "ok": {"op": "eq", "args": [{"var": "vars.cakisma"}, 0]}}]}, "onay": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "tamam": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}$tpl$::jsonb, 3)
on conflict (key) do nothing;
