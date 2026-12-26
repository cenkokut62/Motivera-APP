-- Interface language, one per person (not per firm): panel and mobile read and write the same value.
-- null means never chosen, which reads as Turkish.
alter table public.user_profiles
  add column locale text check (locale in ('tr', 'en', 'de', 'fr', 'es'));

-- Only this column, only the caller's own row; the rest of the profile stays server-written.
grant update (locale) on public.user_profiles to authenticated;

create policy "set own language"
  on public.user_profiles for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
