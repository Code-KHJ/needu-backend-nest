create function public.service_register_asset(p_bucket text,p_path text,p_user uuid,p_bytes bigint) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_bucket not in ('avatars','community') or p_path not like p_user::text||'/%' or p_bytes<=0 or p_bytes>(case when p_bucket='avatars' then 2097152 else 10485760 end) then raise exception '파일 등록 정보 오류';end if;
 if exists(select 1 from private.assets where bucket=p_bucket and path=p_path and user_id=p_user and bytes=p_bytes) then return;end if;
 perform pg_advisory_xact_lock(hashtextextended('upload:global',0));
 if (select coalesce(sum(bytes),0) from private.assets)+p_bytes>838860800 then raise exception '전체 파일 저장 한도에 가까워 업로드를 잠시 중지합니다';end if;
 perform pg_advisory_xact_lock(hashtextextended('upload:'||p_user::text,0));
 if (select count(*) from private.assets where user_id=p_user and created_at>now()-interval '1 day')>=100 or (select coalesce(sum(bytes),0) from private.assets where user_id=p_user and created_at>now()-interval '1 day')+p_bytes>104857600 then raise exception '하루 업로드 한도를 초과했습니다';end if;
 insert into private.assets(bucket,path,user_id,bytes) values(p_bucket,p_path,p_user,p_bytes);
end $$;
create function public.service_orphan_assets() returns jsonb language plpgsql security definer set search_path='' as $$
declare candidate record; result jsonb:='[]';
begin
 for candidate in select * from private.assets a where a.created_at<now()-interval '1 day' and not exists(select 1 from private.posts p where p.status<>'deleted' and a.bucket='community' and a.path=any(p.attachments)) and not exists(select 1 from private.profiles p where a.bucket='avatars' and p.avatar_path=a.path) order by user_id,path limit 20 loop
  perform pg_advisory_xact_lock(hashtextextended('asset-user:'||candidate.user_id::text,0));
  if not exists(select 1 from private.posts p where p.status<>'deleted' and candidate.bucket='community' and candidate.path=any(p.attachments)) and not exists(select 1 from private.profiles p where candidate.bucket='avatars' and p.avatar_path=candidate.path) then
   update private.assets set state='deleting' where bucket=candidate.bucket and path=candidate.path;
   result:=result||jsonb_build_array(jsonb_build_object('bucket',candidate.bucket,'path',candidate.path));
  end if;
 end loop;
 return result;
end $$;
create function public.service_forget_asset(p_bucket text,p_path text) returns void language sql security definer set search_path='' as $$delete from private.assets where bucket=p_bucket and path=p_path$$;
revoke all on function public.service_register_asset(text,text,uuid,bigint),public.service_orphan_assets(),public.service_forget_asset(text,text) from public,anon,authenticated;
grant execute on function public.service_register_asset(text,text,uuid,bigint),public.service_orphan_assets(),public.service_forget_asset(text,text) to service_role;
