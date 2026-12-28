import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { beforeAll, afterAll, describe, test, expect } from 'vitest';
const db = new PGlite();
const alice = '10000000-0000-4000-8000-000000000001',
  bob = '10000000-0000-4000-8000-000000000002',
  admin = '10000000-0000-4000-8000-000000000003';
async function asUser(id: string | null, resource: string, data: object = {}, command = false) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? '']);
  await db.exec(`set role ${id ? 'authenticated' : 'anon'}`);
  try {
    const r = await db.query<{ value: any }>(`select public.${command ? 'command' : 'read'}($1,$2::jsonb) value`, [resource, JSON.stringify(data)]);
    return r.rows[0].value;
  } finally {
    await db.exec('reset role');
  }
}
const review = (id = 1) => ({
  institution_id: id,
  kind: 'working',
  summary: '함께 배우며 성장하는 기관',
  pros: '동료와 함께 사례를 논의하고 업무를 배우는 시간이 충분합니다.',
  cons: '업무가 몰리는 시기에 일정 조율을 더 체계적으로 하면 좋겠습니다.',
  ratings: { growth: 4, leadership: 4, reward: 4, worth: 4, culture: 4, worklife: 4 },
  details: { start_date: '2024-01-01', end_date: '2025-12-01', role: '사회복지사' },
});
beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;grant usage on schema storage to anon,authenticated;grant select on storage.objects to anon;grant select,insert,delete on storage.objects to authenticated;
 create schema auth; create table auth.users(id uuid primary key,email text,phone text,email_confirmed_at timestamptz,phone_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;`);
  await db.exec(await readFile(new URL('../supabase/migrations/202612250001_core.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202612250002_jobs.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202612250003_storage.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202612250004_moderation.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202612250006_assets.sql', import.meta.url), 'utf8'));
  expect((await db.query<{ value: string }>("select value from private.settings where key='phone_policy'")).rows[0].value).toBe('required');
  // Synthetic users have no SMS provider. Only this isolated fixture changes the default policy.
  await db.exec(`update private.settings set value='"optional"' where key='phone_policy'`);
  for (const id of [alice, bob, admin])
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [id, id.slice(-1) + '@example.invalid']);
  await db.query('insert into private.admin_members values($1)', [admin]);
  for (const [i, id] of [alice, bob, admin].entries())
    await asUser(id, 'profile', { nickname: ['초록회원', '보라회원', '운영회원'][i], policy_accepted: true }, true);
  await asUser(admin, 'admin_institution', { name: '합성 사회복지관', city: '서울', district: '종로구', tags: ['성장'] }, true);
}, 30000);
afterAll(() => db.close());
describe('Postgres RPC / RLS / privacy', () => {
  test('anonymous reads catalog, SQL-like input is data', async () => {
    expect((await asUser(null, 'institutions')).items).toHaveLength(1);
    expect((await asUser(null, 'institutions', { q: "' OR 1=1 --" })).items).toHaveLength(0);
    await expect(asUser(null, 'save_review', review(), true)).rejects.toThrow();
  });
  test('author from session, scores computed, atomic career, no author in public response', async () => {
    const saved = await asUser(alice, 'save_review', { ...review(), author_id: bob, score: 1 }, true);
    expect(saved.status).toBe('published');
    const rows = await asUser(null, 'reviews');
    expect(rows[0].score).toBe(4);
    expect(rows[0].pros).toBeNull();
    expect(rows[0].author_id).toBeUndefined();
    const me = await asUser(alice, 'me');
    expect(me.careers).toHaveLength(1);
    expect(me.points).toBe(20);
    await expect(asUser(bob, 'save_review', { ...review(), id: saved.id }, true)).rejects.toThrow('본인');
    await expect(asUser(bob, 'delete', { id: saved.id, type: 'review' }, true)).rejects.toThrow('본인');
    await asUser(alice, 'save_review', { ...review(), id: saved.id }, true);
    expect((await asUser(alice, 'me')).points).toBe(20);
  });
  test('invalid career rolls back review and points', async () => {
    const old = (await asUser(alice, 'reviews', { mine: true })).length;
    await expect(
      asUser(alice, 'save_review', { ...review(), details: { start_date: '2025-12-01', end_date: '2020-01-01', role: '사회복지사' } }, true),
    ).rejects.toThrow();
    expect((await asUser(alice, 'reviews', { mine: true })).length).toBe(old);
  });
  test('private schema RLS denies another account and no direct writes', async () => {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [bob]);
    await db.exec('set role authenticated');
    try {
      expect((await db.query('select * from private.reviews')).rows).toHaveLength(0);
      await expect(db.query('update private.profiles set contributor=true')).rejects.toThrow();
    } finally {
      await db.exec('reset role');
    }
  });
  test('moderation has published/pending/blocked, admin-only approval and points', async () => {
    const pending = await asUser(bob, 'save_post', { category: 'free', title: '연락 안내', body: '연락은 010-1234-5678로 부탁드립니다.' }, true);
    expect(pending.status).toBe('pending');
    expect(await asUser(null, 'post', { id: pending.id })).toBeNull();
    await expect(asUser(alice, 'admin_moderate', { type: 'post', id: pending.id, status: 'published', reason: '합성 검증' }, true)).rejects.toThrow('관리자');
    await asUser(admin, 'admin_moderate', { type: 'post', id: pending.id, status: 'published', reason: '합성 검증' }, true);
    expect((await asUser(null, 'post', { id: pending.id })).title).toBe('연락 안내');
    const blocked = await asUser(bob, 'save_post', { category: 'free', title: '실행 코드', body: '<script>alert(1)</script>' }, true);
    expect(blocked.status).toBe('blocked');
  });
  test('parent belongs to same post, likes idempotent, accept only question owner', async () => {
    const post = await asUser(alice, 'save_post', { category: 'question', title: '실습 준비', body: '실습을 준비하는 방법이 궁금합니다.' }, true);
    const other = await asUser(bob, 'save_post', { category: 'free', title: '다른 이야기', body: '서로 배우는 커뮤니티입니다.' }, true);
    const comment = await asUser(bob, 'save_comment', { post_id: post.id, body: '기관의 안내 문서를 먼저 확인해 보세요.' }, true);
    await expect(asUser(alice, 'save_comment', { post_id: other.id, parent_id: comment.id, body: '잘못 연결된 답글' }, true)).rejects.toThrow('답글');
    await asUser(alice, 'like', { id: post.id, type: 'post', liked: true }, true);
    await asUser(alice, 'like', { id: post.id, type: 'post', liked: true }, true);
    expect((await asUser(null, 'post', { id: post.id })).likes).toBe(1);
    await asUser(alice, 'like', { id: post.id, type: 'post', liked: false }, true);
    expect((await asUser(null, 'post', { id: post.id })).likes).toBe(0);
    await expect(asUser(bob, 'accept', { post_id: post.id, comment_id: comment.id }, true)).rejects.toThrow('질문');
    await asUser(alice, 'accept', { post_id: post.id, comment_id: comment.id }, true);
    expect((await asUser(null, 'post', { id: post.id })).accepted_comment_id).toBe(comment.id);
  });
  test('admin and notifications cannot be read by guest or another member', async () => {
    await expect(asUser(bob, 'admin')).rejects.toThrow('관리자');
    const me = await asUser(alice, 'me');
    expect(me.notifications.length).toBeGreaterThan(0);
    expect(await asUser(null, 'me')).toBeNull();
  });
  test('unverified users cannot create, marketing defaults false', async () => {
    const id = '10000000-0000-4000-8000-000000000004';
    await db.query('insert into auth.users(id,email) values($1,$2)', [id, 'unverified@example.invalid']);
    await asUser(id, 'profile', { nickname: '확인대기', policy_accepted: true }, true);
    await expect(asUser(id, 'save_post', { category: 'free', title: '제목', body: '본문' }, true)).rejects.toThrow('인증');
    expect((await asUser(id, 'me')).marketing_email).toBe(false);
  });
});

async function serviceCall(name: string, args: unknown[] = []) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  await db.exec('set role service_role');
  try {
    return (await db.query<{ v: any }>(`select public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')}) v`, args)).rows[0].v;
  } finally {
    await db.exec('reset role');
  }
}
test('service RPC denied to public; source job claim/retry/dedupe and daily publication', async () => {
  await db.exec('set role anon');
  try {
    await expect(db.query("select public.service_job_claim('bokji',current_date)")).rejects.toThrow('permission');
  } finally {
    await db.exec('reset role');
  }
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const claim = await serviceCall('service_job_claim', ['bokji', date]);
  expect(claim.attempts).toBe(1);
  expect(await serviceCall('service_job_claim', ['bokji', date])).toBeNull();
  await serviceCall('service_job_complete', [
    claim.id,
    claim.lease_token,
    JSON.stringify([{ external_id: 'synthetic-1', title: '합성 공모사업', organizer: '합성 재단', url: 'https://www.bokji.net/test' }]),
    null,
  ]);
  expect(await serviceCall('service_job_claim', ['bokji', date])).toBeNull();
  const published = await serviceCall('service_publish_grants', [date]);
  expect(published.published).toBe(true);
  const second = await serviceCall('service_publish_grants', [date]);
  expect(second.post_id).toBe(published.post_id);
  expect((await asUser(null, 'grants')).length).toBe(1);
});
test('storage RLS publishes only referenced assets, prevents direct uploads and foreign reads', async () => {
  const ownPath = alice + '/synthetic.png';
  await db.query("insert into storage.objects(bucket_id,name) values('community',$1)", [ownPath]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [bob]);
  await db.exec('set role authenticated');
  try {
    expect((await db.query('select * from storage.objects')).rows).toHaveLength(0);
    await expect(db.query("insert into storage.objects(bucket_id,name) values('community','fake')")).rejects.toThrow();
  } finally {
    await db.exec('reset role');
  }
  await serviceCall('service_register_asset', ['community', ownPath, alice, 12]);
  await asUser(alice, 'save_post', { category: 'free', title: '파일 나눔', body: '합성 첨부파일을 함께 나눕니다.', attachments: [ownPath] }, true);
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  await db.exec('set role anon');
  try {
    expect((await db.query('select * from storage.objects')).rows).toHaveLength(1);
  } finally {
    await db.exec('reset role');
  }
});
test('external moderation waits on outage and stale result never publishes edited content', async () => {
  await db.exec(`update private.settings set value='"external"' where key='moderation'`);
  const post = await asUser(alice, 'save_post', { category: 'free', title: '합성 검수', body: '외부 검수 대기 내용을 확인합니다.' }, true);
  expect(post.status).toBe('pending');
  const queued = await db.query<{ payload: any }>("select payload from private.outbox where kind='moderation' and payload->>'id'=$1 order by created_at", [
    post.id,
  ]);
  expect(queued.rows).toHaveLength(1);
  const version = queued.rows[0].payload.version;
  await asUser(alice, 'save_post', { id: post.id, category: 'free', title: '합성 검수 수정', body: '수정된 내용은 다시 검수해야 합니다.' }, true);
  await serviceCall('service_moderation_apply', ['post', post.id, true, '과거 결과', version]);
  expect(await asUser(null, 'post', { id: post.id })).toBeNull();
  await db.exec(`update private.settings set value='"rules"' where key='moderation'`);
});

test('repeated creation request produces one post and one award', async () => {
  const request = '90000000-0000-4000-8000-000000000001';
  const data = { category: 'free', title: '중복 요청 방지', body: '응답 유실 후 다시 시도한 합성 내용입니다.', _request_id: request };
  const a = await asUser(alice, 'save_post', data, true);
  const b = await asUser(alice, 'save_post', data, true);
  expect(a.id).toBe(b.id);
  const count = await db.query<{ n: number }>('select count(*)::int n from private.points where event_key=$1', ['post:' + a.id]);
  expect(count.rows[0].n).toBe(1);
});
test('post/comment negative reaction is mutually exclusive and cannot duplicate', async () => {
  const post = await asUser(bob, 'save_post', { category: 'free', title: '합성 반응', body: '다양한 의견을 존중하는 이야기입니다.' }, true);
  await asUser(alice, 'like', { type: 'post', id: post.id, liked: true }, true);
  await asUser(alice, 'like', { type: 'post', id: post.id, liked: true, reaction: 'dislike' }, true);
  const read = await asUser(alice, 'post', { id: post.id });
  expect(read.likes).toBe(0);
  expect(read.dislikes).toBe(1);
  expect(read.disliked).toBe(true);
  await asUser(alice, 'like', { type: 'post', id: post.id, liked: true, reaction: 'dislike' }, true);
  expect((await asUser(null, 'post', { id: post.id })).dislikes).toBe(1);
});
test('admin response contains moderation, missing source and delivery health without public access', async () => {
  const data = await asUser(admin, 'admin');
  expect(Array.isArray(data.pending)).toBe(true);
  expect(data.pending[0]?.id).toBeTruthy();
  expect(Array.isArray(data.missing_sources)).toBe(true);
  expect(Array.isArray(data.delivery_failures)).toBe(true);
});
test('institution requests are member-only, admin registration resolves the queue', async () => {
  await asUser(bob, 'request_institution', { name: '합성 신규 기관', city: '서울', district: '중구', note: '공개 기관 정보 확인 요청' }, true);
  const data = await asUser(admin, 'admin');
  const request = data.institution_requests[0];
  expect(request.name).toBe('합성 신규 기관');
  await asUser(admin, 'admin_institution', { name: request.name, city: request.city, district: request.district, request_id: request.id }, true);
  expect((await asUser(admin, 'admin')).institution_requests).toHaveLength(0);
});
test('training search retains cost/size/duration filtering', async () => {
  await asUser(
    bob,
    'save_review',
    {
      kind: 'training',
      institution_id: 1,
      summary: '합성 실습 리뷰',
      pros: '다양한 실무를 관찰하고 동료와 함께 배울 기회가 충분했습니다.',
      cons: '실습 시작 전에 일정을 자세히 안내하면 더욱 도움이 될 것 같습니다.',
      ratings: { growth: 4, worth: 4, recommend: 4, supervisor: 4 },
      details: { year: '2026', season: '여름', cost: 100000, number_of_participants: 3, duration: 160 },
    },
    true,
  );
  expect((await asUser(null, 'institutions', { kind: 'training', cost_max: 50000 })).items).toHaveLength(0);
  expect((await asUser(null, 'institutions', { kind: 'training', cost_max: 150000, participants_min: 2, duration_max: 200 })).items.length).toBeGreaterThan(0);
});
test('phone-required policy is enforced in DB, role cannot be self-promoted', async () => {
  await db.exec(`update private.settings set value='"required"' where key='phone_policy'`);
  await expect(asUser(bob, 'save_post', { category: 'free', title: '인증 정책', body: '전화 정책을 확인하는 합성 자료' }, true)).rejects.toThrow('전화번호');
  await db.exec(`update private.settings set value='"optional"' where key='phone_policy'`);
  await expect(asUser(bob, 'admin_member', { id: bob, status: 'active', reason: '자기 권한 조정 시도' }, true)).rejects.toThrow('관리자');
});
test('expired crawler worker cannot complete a newer lease', async () => {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const first = await serviceCall('service_job_claim', ['chest', date]);
  await db.query("update private.job_runs set leased_until=now()-interval '1 minute' where id=$1", [first.id]);
  const next = await serviceCall('service_job_claim', ['chest', date]);
  expect(next.lease_token).not.toBe(first.lease_token);
  await expect(serviceCall('service_job_complete', [first.id, first.lease_token, '[]', null])).rejects.toThrow('실행 중');
  await serviceCall('service_job_complete', [next.id, next.lease_token, '[]', null]);
});

test('pending answer edits retract accepted status and points, blocked question cannot accept', async () => {
  const post = await asUser(alice, 'save_post', { category: 'question', title: '합성 질문 상태', body: '안전한 합성 질문 내용입니다.' }, true);
  const comment = await asUser(bob, 'save_comment', { post_id: post.id, body: '실무에 도움이 될 합성 답변입니다.' }, true);
  await asUser(alice, 'accept', { post_id: post.id, comment_id: comment.id }, true);
  await asUser(bob, 'save_comment', { id: comment.id, post_id: post.id, body: '연락처는 010-1234-5678 입니다.' }, true);
  expect((await asUser(null, 'post', { id: post.id })).accepted_comment_id).toBeNull();
  expect((await db.query('select * from private.points where event_key in ($1,$2)', ['accepted:' + comment.id, 'comment:' + comment.id])).rows).toHaveLength(0);
  await asUser(alice, 'save_post', { id: post.id, category: 'question', title: '합성 질문 상태', body: '010-1234-5678 개인정보 검수' }, true);
  await expect(asUser(alice, 'accept', { post_id: post.id, comment_id: comment.id }, true)).rejects.toThrow('질문 작성자');
});
test('weekly recommendation awards once across retries and toggles', async () => {
  const post = await asUser(bob, 'save_post', { category: 'free', title: '합성 추천', body: '동료와 경험을 나누는 합성 내용' }, true);
  for (const featured of [true, false, true]) await asUser(admin, 'admin_feature', { id: post.id, featured }, true);
  expect((await db.query('select * from private.points where event_key=$1', ['weekly:' + post.id])).rows).toHaveLength(1);
});

test('attendance and profile awards are idempotent in the Korean business day', async () => {
  for (let n = 0; n < 3; n++) await asUser(bob, 'attendance', {}, true);
  const rows = await db.query<{ n: number }>(
    "select count(*)::int n from private.points where user_id=$1 and (event_key in ('signup','profile') or event_key like 'attendance:%')",
    [bob],
  );
  expect(rows.rows[0].n).toBe(3);
});

test('Cron installer parses without installing or networking during migration, requires Vault first', async () => {
  await db.exec(`create schema cron;create schema vault;create schema net;
 create table cron.job(jobid bigint generated always as identity,jobname text unique,schedule text,command text);
 create function cron.schedule(p_name text,p_schedule text,p_command text) returns bigint language sql as $$ insert into cron.job(jobname,schedule,command) values(p_name,p_schedule,p_command) returning jobid $$;
 create function cron.unschedule(p_id bigint) returns boolean language sql as $$delete from cron.job where jobid=p_id returning true$$;
 create table vault.decrypted_secrets(name text,decrypted_secret text);
 create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer) returns bigint language sql as $$select 1::bigint$$;`);
  const sql = await readFile(new URL('../supabase/migrations/202612250005_cron.sql', import.meta.url), 'utf8');
  await db.exec(sql.replace(/^create extension[^;]+;$/gm, ''));
  expect((await db.query('select * from cron.job')).rows).toHaveLength(0);
  await expect(db.query('select private.install_cron()')).rejects.toThrow('Vault');
  await db.exec(
    "insert into vault.decrypted_secrets values('needu_automation_url','https://synthetic.supabase.co/functions/v1/automation'),('needu_job_secret','synthetic-job-secret')",
  );
  await db.query('select private.install_cron()');
  await db.query('select private.install_cron()');
  expect((await db.query('select * from cron.job')).rows).toHaveLength(6);
  await db.query('select private.invoke_automation($1::jsonb)', ['{"action":"crawl","source":"bokji"}']);
});
test('outbox lease epoch prevents an old worker finishing a later claim', async () => {
  await db.exec("insert into private.outbox(kind,dedupe_key) values('synthetic','synthetic-lease-test')");
  const first = (await serviceCall('service_outbox_claim', [])).find((x: any) => x.dedupe_key === 'synthetic-lease-test');
  await db.query("update private.outbox set leased_until=now()-interval '1 minute' where id=$1", [first.id]);
  const next = (await serviceCall('service_outbox_claim', [])).find((x: any) => x.id === first.id);
  await serviceCall('service_outbox_finish', [first.id, first.lease_token, null]);
  expect((await db.query<{ status: string }>('select status from private.outbox where id=$1', [first.id])).rows[0].status).toBe('processing');
  await serviceCall('service_outbox_finish', [next.id, next.lease_token, null]);
  expect((await db.query<{ status: string }>('select status from private.outbox where id=$1', [first.id])).rows[0].status).toBe('sent');
});

test('suspended admin token cannot keep administrative read privileges', async () => {
  await db.query("update private.profiles set status='suspended' where id=$1", [admin]);
  try {
    await expect(asUser(admin, 'admin')).rejects.toThrow('관리자');
  } finally {
    await db.query("update private.profiles set status='active' where id=$1", [admin]);
  }
});
test('legacy contributor cannot read another private review until consent and required phone verification', async () => {
  const target = (await db.query<{ id: string }>('select id from private.reviews where author_id=$1 and status=$2 limit 1', [alice, 'published'])).rows[0].id;
  expect((await asUser(bob, 'reviews', { id: target }))[0].pros).not.toBeNull();
  await db.query('update private.profiles set policy_accepted=false where id=$1', [bob]);
  expect((await asUser(bob, 'reviews', { id: target }))[0].pros).toBeNull();
  await db.query('update private.profiles set policy_accepted=true where id=$1', [bob]);
  await db.exec(`update private.settings set value='"required"' where key='phone_policy'`);
  expect((await asUser(bob, 'reviews', { id: target }))[0].pros).toBeNull();
  await db.exec(`update private.settings set value='"optional"' where key='phone_policy'`);
});
test('admin edit retains only original foreign attachments and awards original author, not editor', async () => {
  const original = (
    await db.query<any>("select * from private.posts where author_id=$1 and cardinality(attachments)>0 and status='published' limit 1", [alice])
  ).rows[0];
  await asUser(
    admin,
    'save_post',
    {
      id: original.id,
      category: original.category,
      title: '운영자 합성 수정',
      body: '합성 본문을 수정하되 기존 작성자와 첨부파일을 유지합니다.',
      attachments: original.attachments,
    },
    true,
  );
  const awards = (await db.query<{ user_id: string }>('select user_id from private.points where event_key=$1', ['post:' + original.id])).rows;
  expect(awards.map(x => x.user_id)).toEqual([alice]);
  const other = bob + '/unrelated.png';
  await serviceCall('service_register_asset', ['community', other, bob, 12]);
  await expect(
    asUser(
      admin,
      'save_post',
      {
        id: original.id,
        category: original.category,
        title: '합성 수정',
        body: '기존 글과 무관한 다른 회원 파일을 첨부하면 거절합니다.',
        attachments: [other],
      },
      true,
    ),
  ).rejects.toThrow('첨부파일');
});
test('admin can search members beyond first page; private history remains self-scoped across pages', async () => {
  await db.exec(
    "insert into auth.users(id,email,email_confirmed_at) select ('30000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'history'||n||'@example.invalid',now() from generate_series(1,105) n",
  );
  expect((await asUser(admin, 'admin')).members.length).toBe(100);
  expect((await asUser(admin, 'admin', { members_page: 2 })).members.length).toBeGreaterThan(0);
  expect((await asUser(admin, 'admin', { member_q: 'history105@' })).members).toHaveLength(1);
  await db.exec("insert into private.account_requests(user_id) select id from private.profiles where id::text like '30000000-%'");
  expect((await asUser(admin, 'admin')).account_requests).toHaveLength(100);
  expect((await asUser(admin, 'admin', { account_page: 2 })).account_requests).toHaveLength(5);
  await db.query("insert into private.points(user_id,event_key,amount,reason) select $1,'history:'||n,1,'합성 이력' from generate_series(1,110) n", [bob]);
  await db.query("insert into private.notifications(user_id,title,path) select $1,'합성 알림','/mypage' from generate_series(1,51) n", [bob]);
  expect((await asUser(bob, 'activity')).point_log).toHaveLength(100);
  expect((await asUser(bob, 'activity', { point_page: 2 })).point_log.length).toBeGreaterThan(0);
  expect((await asUser(bob, 'activity', { notification_page: 2 })).notifications.length).toBeGreaterThan(0);
  expect((await asUser(alice, 'activity')).point_log.some((x: any) => x.reason === '합성 이력')).toBe(false);
});
test('bulk import does not create new comment notification mail or moderation jobs', async () => {
  const before = (await db.query<{ n: number }>('select count(*)::int n from private.outbox')).rows[0].n;
  await db.exec('begin');
  await db.query("select set_config('needu.import_mode','on',true)");
  await db.query(
    "insert into private.comments(post_id,author_id,body,status) select id,$1,'합성 과거 댓글','published' from private.posts where status='published' limit 1",
    [bob],
  );
  await db.exec('commit');
  expect((await db.query<{ n: number }>('select count(*)::int n from private.outbox')).rows[0].n).toBe(before);
});

test('generated staging overlay allows only invited synthetic accounts and preserves phone policy', async () => {
  const { stagingSql } = await import('../scripts/staging/guards');
  const phoneBefore = (await db.query("select value from private.settings where key='phone_policy'")).rows;
  {
    const core = await readFile(new URL('../supabase/migrations/202612250001_core.sql', import.meta.url), 'utf8');
    const overlay = await readFile(new URL('../deployment/staging-lockdown.sql', import.meta.url), 'utf8');
    await db.exec(stagingSql(core, overlay));
    await expect(asUser(null, 'institutions')).rejects.toThrow('합성');
    await expect(asUser(alice, 'institutions')).rejects.toThrow('합성');
    await db.query('insert into private.staging_members values($1)', [alice]);
    expect((await asUser(alice, 'institutions')).items.length).toBeGreaterThan(0);
    await expect(asUser(bob, 'save_post', { category: 'free', title: '거절', body: '초대되지 않은 합성 계정은 거절합니다.' }, true)).rejects.toThrow('합성');
    await db.query("update auth.users set email='real-address@example.com' where id=$1", [alice]);
    await expect(asUser(alice, 'institutions')).rejects.toThrow('합성');
  }
  expect((await db.query("select value from private.settings where key='phone_policy'")).rows).toEqual(phoneBefore);
});
