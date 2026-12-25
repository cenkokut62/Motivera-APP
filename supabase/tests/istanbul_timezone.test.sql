begin;
select plan(1);
select ok(
  exists (
    select 1 from pg_db_role_setting s join pg_database d on d.oid = s.setdatabase
    where d.datname = current_database() and s.setrole = 0
      and 'TimeZone=Europe/Istanbul' = any (s.setconfig)
  ),
  'database day follows Turkey'
);
select * from finish();
rollback;
