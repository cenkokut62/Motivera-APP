-- Position model correction (decision 2026-12-15): a position is a title, not a single seat. Several
-- employees can hold it (e.g. 20 field sales staff in one "Saha Satış Uzmanı" position). headcount is the
-- optional planned staff count; null means no limit. Filled/vacant is computed from assigned employees
-- once the personnel card arrives. Going over headcount will warn, never block.

alter table public.positions
  add column headcount integer check (headcount between 1 and 10000);

comment on column public.positions.headcount is
  'Planned staff count; null = no limit. Exceeding it warns, it does not block.';

grant update (headcount) on public.positions to authenticated;
