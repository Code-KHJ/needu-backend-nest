-- Creates the installer only. No jobs are enabled or network calls made by applying migrations.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;
create function private.invoke_automation(p_body jsonb) returns bigint language plpgsql security definer set search_path='' as $$
declare endpoint text; token text; request_id bigint;
begin
 select decrypted_secret into endpoint from vault.decrypted_secrets where name='needu_automation_url';
 select decrypted_secret into token from vault.decrypted_secrets where name='needu_job_secret';
 if endpoint is null or token is null then raise exception '예약 작업 비밀 설정이 필요합니다'; end if;
 if endpoint !~ '^https://[a-z0-9]+\.supabase\.co/functions/v1/automation$' then raise exception '예약 작업 URL 오류'; end if;
 select net.http_post(url:=endpoint,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token),body:=p_body,timeout_milliseconds:=20000) into request_id;
 return request_id;
end $$;
create function private.install_cron() returns void language plpgsql security definer set search_path='' as $$
declare source text; existing record;
begin
 if not exists(select 1 from vault.decrypted_secrets where name='needu_automation_url') or not exists(select 1 from vault.decrypted_secrets where name='needu_job_secret') then raise exception '먼저 Vault 설정을 완료해 주세요';end if;
 for existing in select jobid from cron.job where jobname like 'needu-%' loop perform cron.unschedule(existing.jobid);end loop;
 -- UTC 23:00 = KST 08:00. Retry until KST 23:45; successful jobs are not fetched again.
 foreach source in array array['bokji','chest','wooyang'] loop
  perform cron.schedule('needu-crawl-'||source,'0,15,30,45 0-14,23 * * *',format('select private.invoke_automation(%L::jsonb)',jsonb_build_object('action','crawl','source',source)::text));
 end loop;
 perform cron.schedule('needu-publish','0 0-14 * * *',$job$select private.invoke_automation('{"action":"publish"}'::jsonb)$job$);
 perform cron.schedule('needu-notify','*/10 * * * *',$job$select private.invoke_automation('{"action":"notify"}'::jsonb)$job$);
 perform cron.schedule('needu-cleanup','30 15 * * *',$job$select private.invoke_automation('{"action":"cleanup"}'::jsonb)$job$);
end $$;
revoke all on function private.invoke_automation(jsonb),private.install_cron() from public,anon,authenticated;
