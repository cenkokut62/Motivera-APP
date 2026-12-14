-- Advisor 0006 (multiple permissive policies): one SELECT policy on hq_staff instead of two.
-- Same rows as before: your own row (the HQ app checks it before 2FA), everyone with hq.staff.view.
drop policy "read own hq staff row" on public.hq_staff;
drop policy "list hq staff with hq.staff.view" on public.hq_staff;

create policy "read own hq staff row or all with hq.staff.view"
  on public.hq_staff for select to authenticated
  using (user_id = (select auth.uid()) or (select private.hq_has_permission('hq.staff.view')));
