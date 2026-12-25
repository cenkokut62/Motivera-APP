-- Photos of the Motivera team. Private; the file name is the person's user id, so no column is needed.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hq-avatars', 'hq-avatars', false, 1048576, array['image/webp', 'image/png']);

create policy "HQ staff read team photos" on storage.objects for select to authenticated
  using (bucket_id = 'hq-avatars' and private.is_hq());
create policy "HQ staff add their own photo" on storage.objects for insert to authenticated
  with check (bucket_id = 'hq-avatars' and private.is_hq() and name = (select auth.uid())::text);
create policy "HQ staff replace their own photo" on storage.objects for update to authenticated
  using (bucket_id = 'hq-avatars' and private.is_hq() and name = (select auth.uid())::text)
  with check (bucket_id = 'hq-avatars' and private.is_hq() and name = (select auth.uid())::text);
create policy "HQ staff remove their own photo" on storage.objects for delete to authenticated
  using (bucket_id = 'hq-avatars' and private.is_hq() and name = (select auth.uid())::text);
