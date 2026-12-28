create function private.content_events() returns trigger language plpgsql security definer set search_path='' as $$
declare content_type text:=case tg_table_name when 'reviews' then 'review' when 'posts' then 'post' else 'comment' end; content text; target_author uuid; queued uuid;
begin
 if current_setting('needu.import_mode',true)='on' and session_user in ('postgres','supabase_admin') and current_setting('role',true) in ('none','postgres','supabase_admin') then return new;end if;
 if new.status='pending' and new.moderation_reason='자동 검수 결과를 기다리고 있습니다' then
  content:=case content_type when 'review' then (to_jsonb(new)->>'summary')||E'\n'||(to_jsonb(new)->>'pros')||E'\n'||(to_jsonb(new)->>'cons') when 'post' then (to_jsonb(new)->>'title')||E'\n'||(to_jsonb(new)->>'body') else to_jsonb(new)->>'body' end;
  insert into private.outbox(kind,payload,dedupe_key) values('moderation',jsonb_build_object('type',content_type,'id',new.id,'text',content,'version',new.updated_at),'moderation:'||new.id||':'||new.updated_at) on conflict do nothing;
 end if;
 if new.status<>'published' then
  delete from private.points where event_key in(content_type||':'||new.id,'accepted:'||new.id);
  if content_type='comment' then update private.posts set accepted_comment_id=null where accepted_comment_id=new.id;end if;
  if content_type='post' and (to_jsonb(new)->>'accepted_comment_id') is not null then
   delete from private.points where event_key='accepted:'||(to_jsonb(new)->>'accepted_comment_id');
   update private.posts set accepted_comment_id=null where id=new.id and accepted_comment_id is not null;
  end if;
 end if;
 if content_type='comment' and new.status='published' then
  select author_id into target_author from private.posts where id=(to_jsonb(new)->>'post_id')::uuid and status='published';
  if target_author is not null and target_author is distinct from new.author_id then
   insert into private.outbox(user_id,kind,payload,dedupe_key) values(target_author,'comment',jsonb_build_object('post_id',to_jsonb(new)->>'post_id'),'comment:'||new.id) on conflict do nothing returning id into queued;
   if queued is not null then insert into private.notifications(user_id,title,path) values(target_author,'새 댓글이 도착했습니다','/community/'||(to_jsonb(new)->>'post_id')); end if;
  end if;
 end if;
 return new;
end $$;
create trigger review_content_events after insert or update on private.reviews for each row execute function private.content_events();
create trigger post_content_events after insert or update on private.posts for each row execute function private.content_events();
create trigger comment_content_events after insert or update on private.comments for each row execute function private.content_events();
create function public.service_moderation_apply(p_type text,p_id uuid,p_allow boolean,p_reason text,p_version timestamptz) returns void language plpgsql security definer set search_path='' as $$
declare owner_id uuid; new_status text:=case when p_allow then 'published' else 'blocked' end;
begin
 case p_type
 when 'review' then update private.reviews set status=new_status,moderation_reason=left(p_reason,200) where id=p_id and updated_at=p_version and status='pending' and moderation_reason='자동 검수 결과를 기다리고 있습니다' returning author_id into owner_id;
 when 'post' then update private.posts set status=new_status,moderation_reason=left(p_reason,200) where id=p_id and updated_at=p_version and status='pending' and moderation_reason='자동 검수 결과를 기다리고 있습니다' returning author_id into owner_id;
 when 'comment' then update private.comments set status=new_status,moderation_reason=left(p_reason,200) where id=p_id and updated_at=p_version and status='pending' and moderation_reason='자동 검수 결과를 기다리고 있습니다' returning author_id into owner_id;
 else raise exception '검수 대상 오류';
 end case;
 if owner_id is not null and p_allow then perform private.award(owner_id,p_type||':'||p_id,case p_type when 'review' then 20 when 'post' then 10 else 3 end,'자동 검수 승인');update private.profiles set contributor=true where id=owner_id;end if;
 insert into private.audit_log(action,target_id,detail) values('automated_moderation',p_id::text,jsonb_build_object('status',new_status,'reason',left(p_reason,200)));
end $$;
revoke all on function private.content_events(),public.service_moderation_apply(text,uuid,boolean,text,timestamptz) from public,anon,authenticated;
grant execute on function public.service_moderation_apply(text,uuid,boolean,text,timestamptz) to service_role;
