insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('community','community',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf']),
 ('avatars','avatars',false,2097152,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
create function private.can_read_asset(p_bucket text,p_name text) returns boolean language sql stable security definer set search_path='' as $$
 select private.is_admin() or split_part(p_name,'/',1)=auth.uid()::text or
 (p_bucket='avatars' and exists(select 1 from private.profiles p where p.avatar_path=p_name and p.status='active' and p.policy_accepted)) or
 (p_bucket='community' and exists(select 1 from private.posts p where p.status='published' and p_name=any(p.attachments)));
$$;
revoke all on function private.can_read_asset(text,text) from public;
grant execute on function private.can_read_asset(text,text) to anon,authenticated;
create policy needu_file_read on storage.objects for select to anon,authenticated using(private.can_read_asset(bucket_id,name));
-- Uploads go through files Edge Function (magic bytes + size + authenticated path). No direct INSERT policy.
create policy needu_file_delete on storage.objects for delete to authenticated using(bucket_id in ('avatars','community') and split_part(name,'/',1)=auth.uid()::text);

create function public.upload_access() returns uuid language sql stable security definer set search_path='' as $$select private.require_member()$$;
revoke all on function public.upload_access() from public,anon;
grant execute on function public.upload_access() to authenticated;
