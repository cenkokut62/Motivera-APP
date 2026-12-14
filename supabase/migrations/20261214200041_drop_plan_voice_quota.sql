-- Spechy voice is for Motivera's own operations (HQ: support line, IVR), not a tenant feature,
-- so packages carry no voice-minute quota (decision 2026-12-14). No package existed yet.
alter table public.plans drop column voice_minutes_per_month;
