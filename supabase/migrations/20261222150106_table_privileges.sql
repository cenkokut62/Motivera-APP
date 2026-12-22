-- Supabase's default grants gave anon and authenticated TRUNCATE, TRIGGER, REFERENCES and MAINTAIN on tables. TRUNCATE
-- ignores RLS. The API cannot issue it, but no client role needs any of the four: drop them here and for new tables.
revoke truncate, trigger, references, maintain on all tables in schema public from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke truncate, trigger, references, maintain on tables from anon, authenticated;
