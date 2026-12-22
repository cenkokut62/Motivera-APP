-- Expense claim (masraf; Faz 4): a person claims money they spent for the firm, with the receipt.
-- * Policy template "expense": E-01 most one claim may ask, E-02 how many days after the spending a claim may still be
--   filed, E-03 the amount above which the department head approves too. The numbers are example values; the firm sets them.
-- * Flow template "expense": type (list), date of the spending, amount (money), receipt (file, required) and a note.
--   Rules: the date is not in the future (EK), it is within E-02 days, the amount is within E-01. Up to E-03 the manager
--   approves; above it the manager and then the department head (48 business hours each, then the next approver).
-- * Shortcut: the payment task (finance) is not in the template, because roles are the firm's; the firm adds an
--   approval or task step for it. No budget or per-type limits, no VAT split, no payroll or accounting export yet.

insert into public.policy_templates (key, name, summary, body, sort) values
('expense', 'Masraf Yönetmeliği',
 'Masraf talebinde en fazla tutar, bildirim süresi ve üst onay eşiği.',
 $body$## 1. Amaç
Bu yönetmelik, çalışanların firma adına yaptıkları harcamaların iade şartlarını belirler.

## 2. Belge
Her masraf talebine fatura ya da fiş eklenir; belgesiz talep verilemez.

## 3. Süre ve tutar
Harcama tarihinden sonra yalnızca belirli süre içinde talep açılabilir; tek talepte istenebilecek tutarın bir üst sınırı vardır.

## 4. Onay
Talep yöneticinin onayına bağlıdır. Belirli bir tutarın üzerindeki taleplerde departman müdürü de onaylar.$body$, 5)
on conflict (key) do nothing;

insert into public.policy_template_parameters (template_key, code, label, topic, sentence, help, type, unit, options, option_labels, value, sort) values
('expense', 'E-01', 'Tek talepte en çok tutar', 'Tutar ve süre',
 'Tek bir masraf talebinde en fazla {value} istenebilir.',
 'Bu tutarı aşan talep otomatik reddedilir. Örnek değer 5000 TL; firma kendine göre belirler.', 'number', 'TL', null, null, '5000', 1),
('expense', 'E-02', 'Bildirim süresi', 'Tutar ve süre',
 'Masraf, harcama tarihinden en geç {value} sonra talep edilebilir.',
 'Süresi geçen talep otomatik reddedilir. Örnek değer 30 gündür.', 'number', 'gün', null, null, '30', 2),
('expense', 'E-03', 'Müdür onay eşiği', 'Onay',
 '{value} üzerindeki taleplerde yöneticiden sonra departman müdürü de onaylar.',
 'Örnek değer 2500 TL.', 'number', 'TL', null, null, '2500', 3)
on conflict (template_key, code) do nothing;

insert into public.flow_templates (key, name, summary, policy_template_key, definition, sort) values
('expense', 'Masraf talebi',
 'Tür, harcama tarihi, tutar ve fatura/fiş; süre ve tutar sınırı kontrol edilir, yöneticinin (büyük tutarda müdürün de) onayından sonra biter.',
 'expense', $tpl${"start": "hesap", "form": {"duplicate_minutes": 1, "fields": [{"key": "tur", "label": "Masraf türü", "type": "list", "required": true, "options": ["Yemek", "Ulaşım", "Konaklama", "Müşteri ağırlama", "Ofis gideri", "Diğer"]}, {"key": "tarih", "label": "Harcama tarihi", "type": "date", "required": true}, {"key": "tutar", "label": "Tutar", "type": "money", "required": true, "min": 1}, {"key": "fatura", "label": "Fatura veya fiş", "type": "file", "required": true}, {"key": "aciklama", "label": "Açıklama", "type": "text", "required": false}]}, "nodes": {"hesap": {"type": "compute", "assign": {"gec": {"op": "days_between", "args": [{"var": "input.tarih"}, {"op": "today"}]}}, "next": "kural"}, "kural": {"type": "rules", "pass": "dal", "reject": "ret", "checks": [{"id": "EK", "label": "Harcama tarihi bugünden sonra değil", "ok": {"op": "gte", "args": [{"var": "vars.gec"}, 0]}}, {"id": "E-02", "label": "Bildirim süresi aşılmamış", "ok": {"op": "lte", "args": [{"var": "vars.gec"}, {"param": "E-02"}]}}, {"id": "E-01", "label": "Tek talepte en çok tutar aşılmamış", "ok": {"op": "lte", "args": [{"var": "input.tutar"}, {"param": "E-01"}]}}]}, "dal": {"type": "condition", "branches": [{"when": {"op": "gt", "args": [{"var": "input.tutar"}, {"param": "E-03"}]}, "next": "onay_yonetici_buyuk"}], "else": "onay_yonetici"}, "onay_yonetici": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "onay_yonetici_buyuk": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "onay_mudur", "rejected": "ret"}, "onay_mudur": {"type": "approval", "approvers": [{"kind": "department_head"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "tamam": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}$tpl$::jsonb, 5)
on conflict (key) do nothing;
