-- check_flow_definition (F2.8a): the editor's live check. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(4);

select is(public.check_flow_definition('{"start": "e", "nodes": {"e": {"type": "end", "outcome": "approved"}}}'), null, 'a valid flow gives null');
select is(public.check_flow_definition('{"start": "x", "nodes": {"e": {"type": "end", "outcome": "approved"}}}'), 'Başlangıç düğümü tanımlı değil', 'message for a missing start');
select is(public.check_flow_definition('{"start": "c", "nodes": {"c": {"type": "compute", "assign": {}, "next": "yok"}}}'), '"c" düğümünden sonra gelecek düğüm yok', 'message names the node');
select is(public.check_flow_definition('{"nodes": {}}'), 'Akışta düğüm yok', 'empty flow');

select * from finish();
rollback;
