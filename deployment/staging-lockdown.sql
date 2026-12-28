-- STAGING ARTIFACT ONLY; never include this in production migrations.
create table private.staging_members(user_id uuid primary key references auth.users(id) on delete cascade);
alter table private.staging_members enable row level security;
revoke all on private.staging_members from public,anon,authenticated;
create function private.staging_allowed() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.staging_members m join auth.users a on a.id=m.user_id join private.profiles p on p.id=m.user_id where m.user_id=auth.uid() and a.email like '%@example.invalid' and p.status='active');
$$;
revoke all on function private.staging_allowed() from public,anon,authenticated;
-- require_user also protects member writes and the files Edge upload_access RPC.
create or replace function private.require_user() returns uuid language plpgsql stable security definer set search_path='' as $$
begin
 if not private.staging_allowed() then raise exception '초대된 합성 테스트 계정만 이용할 수 있습니다' using errcode='42501';end if;
 return auth.uid();
end $$;
-- Keep the original asset rules as an additional condition, never widen access.
alter function private.can_read_asset(text,text) rename to staging_asset_base;
create function private.can_read_asset(p_bucket text,p_name text) returns boolean language sql stable security definer set search_path='' as $$
 select private.staging_allowed() and private.staging_asset_base(p_bucket,p_name);
$$;
revoke all on function private.can_read_asset(text,text) from public;
grant execute on function private.can_read_asset(text,text) to anon,authenticated;
-- Existing storage policy tracks the renamed function by OID: replace it explicitly.
drop policy needu_file_read on storage.objects;
create policy needu_file_read on storage.objects for select to anon,authenticated using(private.can_read_asset(bucket_id,name));
-- Empty allowlist by default. Operator adds only explicitly created example.invalid users.
-- No account creation, email, SMS, seed, cron installation or data deletion here.
