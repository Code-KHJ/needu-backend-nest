-- Service-only functions; never callable by publishable keys or end-user JWTs.
create function public.service_job_claim(p_source text,p_date date) returns jsonb language plpgsql security definer set search_path='' as $$
declare r private.job_runs;
begin
 if p_date>(now() at time zone 'Asia/Seoul')::date or p_date<(now() at time zone 'Asia/Seoul')::date-14 then raise exception '작업 날짜 범위 오류'; end if;
 insert into private.job_runs(source,business_date) values(p_source,p_date) on conflict do nothing;
 update private.job_runs set status='processing',attempts=attempts+1,leased_until=now()+interval '3 minutes',lease_token=gen_random_uuid(),last_error=null where source=p_source and business_date=p_date and attempts<5 and ((status in ('pending','failed') and next_retry_at<=now()) or (status='processing' and leased_until<now())) returning * into r;
 if r.id is null then return null;end if;return to_jsonb(r);
end $$;
create function public.service_job_complete(p_id uuid,p_lease uuid,p_records jsonb default '[]',p_error text default null) returns void language plpgsql security definer set search_path='' as $$
declare r private.job_runs; item jsonb; allowed_host text;
begin
 select * into r from private.job_runs where id=p_id and lease_token=p_lease and status='processing' for update;
 if r.id is null then raise exception '실행 중인 작업이 아닙니다'; end if;
 if p_error is not null then update private.job_runs set status='failed',last_error=left(p_error,200),next_retry_at=now()+interval '5 minutes'*power(2,least(r.attempts-1,4)),leased_until=null where id=p_id; return; end if;
 if jsonb_array_length(p_records)>500 then raise exception '수집 결과 수 제한'; end if;
 allowed_host:=case r.source when 'bokji' then '^https://www\.bokji\.net/' when 'chest' then '^https://proposal\.chest\.or\.kr/' when 'wooyang' then '^https://www\.wooyang\.org/' end;
 for item in select value from jsonb_array_elements(p_records) loop
  if not(item->>'url' ~ allowed_host) or char_length(item->>'title') not between 1 and 500 or coalesce(item->>'external_id','')='' then raise exception '수집 자료 형식 오류'; end if;
  insert into private.grants(source,external_id,title,organizer,url,deadline,announced_date,discovered_on) values(r.source,item->>'external_id',item->>'title',item->>'organizer',item->>'url',item->>'deadline',nullif(item->>'announced_date','')::date,r.business_date) on conflict(source,external_id) do update set title=excluded.title,deadline=excluded.deadline;
 end loop;
 update private.job_runs set status='succeeded',completed_at=now(),result_count=jsonb_array_length(p_records),leased_until=null where id=p_id;
end $$;
create function public.service_publish_grants(p_date date) returns jsonb language plpgsql security definer set search_path='' as $$
declare content text; missing text; post_id uuid;
begin
 select string_agg('['||organizer||'] '||title||coalesce(' ('||deadline||')','')||E'\n'||url,E'\n\n' order by source,title) into content from private.grants where discovered_on=p_date;
 if content is null then return jsonb_build_object('published',false,'reason','게시할 신규 자료가 없습니다'); end if;
 select string_agg(s,', ') into missing from unnest(array['bokji','chest','wooyang']) s where not exists(select 1 from private.job_runs r where r.source=s and r.business_date=p_date and r.status='succeeded');
 content:='공개 출처에서 모은 공모 정보입니다. 상세 조건과 마감일은 원문을 확인해 주세요.'||E'\n\n'||content||case when missing is not null then E'\n\n일부 출처 수집 지연: '||missing else '' end;
 insert into private.posts(category,title,body,status,moderation_reason,source_key) values('proposal','공모 정보 · '||p_date,content,'published','출처 허용 목록 및 구조 검증', 'proposal:'||p_date) on conflict(source_key) do update set body=excluded.body,updated_at=now() returning id into post_id;
 update private.grants set published_at=coalesce(published_at,now()) where discovered_on=p_date;
 return jsonb_build_object('published',true,'post_id',post_id,'missing',missing);
end $$;
create function public.service_outbox_claim() returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 with candidates as (select id from private.outbox where attempts<5 and available_at<=now() and (status in ('pending','failed') or (status='processing' and leased_until<now())) order by created_at for update skip locked limit 10), claimed as(update private.outbox o set status='processing',attempts=attempts+1,leased_until=now()+interval '3 minutes',lease_token=gen_random_uuid() from candidates c where o.id=c.id returning o.*)
 select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('email',a.email,'email_opt_in',case when c.kind='comment' then coalesce(m.comment_notifications,false) else coalesce(m.marketing_email,false) end)),'[]') into result from claimed c left join auth.users a on a.id=c.user_id left join private.member_private m on m.user_id=c.user_id;
 return result;
end $$;
create function public.service_outbox_finish(p_id uuid,p_lease uuid,p_error text default null) returns void language plpgsql security definer set search_path='' as $$
begin
 update private.outbox set status=case when p_error is null then 'sent' else 'failed' end,last_error=left(p_error,200),payload=case when p_error is null then '{}'::jsonb else payload end,leased_until=null,available_at=now()+interval '5 minutes'*power(2,least(attempts,5)) where id=p_id and lease_token=p_lease and status='processing';
end $$;
create function public.service_subscribe(p_email text,p_hash text,p_url text) returns void language plpgsql security definer set search_path='' as $$
declare subscription_id uuid; counter integer;
begin
 if p_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(p_email)>254 then raise exception '이메일 형식 오류'; end if;
 insert into private.rate_buckets values('subscribe:'||lower(p_email),now(),1) on conflict(key) do update set count=case when private.rate_buckets.window_start<now()-interval '1 hour' then 1 else private.rate_buckets.count+1 end,window_start=case when private.rate_buckets.window_start<now()-interval '1 hour' then now() else private.rate_buckets.window_start end returning count into counter;
 if counter>3 then raise exception '잠시 후 다시 요청해 주세요'; end if;
 insert into private.subscriptions(email,token_hash,expires_at) values(lower(p_email),p_hash,now()+interval '24 hours') on conflict(email) do update set token_hash=excluded.token_hash,expires_at=excluded.expires_at returning id into subscription_id;
 insert into private.outbox(kind,payload,dedupe_key) values('subscription',jsonb_build_object('email',p_email,'url',p_url),'subscription:'||p_hash);
end $$;
create function public.service_subscription_confirm(p_hash text,p_unsubscribe boolean default false) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_unsubscribe then update private.subscriptions set cancelled_at=now() where token_hash=p_hash; else update private.subscriptions set confirmed_at=now(),cancelled_at=null where token_hash=p_hash and expires_at>now(); end if;
 return found;
end $$;
create function public.service_cleanup() returns void language plpgsql security definer set search_path='' as $$
begin
 delete from private.receipts where created_at<now()-interval '30 days';
 delete from private.rate_buckets where window_start<now()-interval '2 days';
 delete from private.outbox where status='sent' and created_at<now()-interval '30 days';
 delete from private.job_runs where business_date<current_date-90 and status='succeeded';
end $$;
revoke all on function public.service_job_claim(text,date),public.service_job_complete(uuid,uuid,jsonb,text),public.service_publish_grants(date),public.service_outbox_claim(),public.service_outbox_finish(uuid,uuid,text),public.service_subscribe(text,text,text),public.service_subscription_confirm(text,boolean),public.service_cleanup() from public,anon,authenticated;
grant execute on function public.service_job_claim(text,date),public.service_job_complete(uuid,uuid,jsonb,text),public.service_publish_grants(date),public.service_outbox_claim(),public.service_outbox_finish(uuid,uuid,text),public.service_subscribe(text,text,text),public.service_subscription_confirm(text,boolean),public.service_cleanup() to service_role;
