import { Webhook } from 'standardwebhooks';
/** Real local services, synthetic users/data only. External HTTP is intercepted in the isolated copy. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from 'pg';
import { createClient } from '@supabase/supabase-js';
import { context } from './context';
import { businessDate } from '../../supabase/functions/_shared/crawler';
const ctx = await context(true),
  env = ctx.env;
if (!env?.API_URL || !env.SERVICE_ROLE_KEY) throw Error('LOCAL_STACK_NOT_READY');
const db = new Client({ connectionString: env.DB_URL });
await db.connect();
const steps: string[] = [];
const pass = (name: string) => {
  steps.push(name);
  console.log('PASS ' + name);
};
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const anon = createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const tag = randomUUID().slice(0, 8);
const password = 'Synthetic-integration-123!';
const unwrap = (result: any) => {
  if (result.error) throw Error('LOCAL_API: ' + result.error.message);
  return result.data;
};
const call = async (client: any, action: string, data: object = {}) => unwrap(await client.rpc('command', { p_action: action, p_data: data }));
const read = async (client: any, resource: string, data: object = {}) => unwrap(await client.rpc('read', { p_resource: resource, p_params: data }));
const automation = async (action: string, data: object = {}) => {
  const r = await fetch(env.API_URL + '/functions/v1/automation', {
    method: 'POST',
    headers: { Authorization: 'Bearer synthetic-local-job-secret', 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...data }),
    signal: AbortSignal.timeout(60000),
  });
  const value = await r.json();
  if (!r.ok) throw Error('LOCAL_AUTOMATION ' + r.status + ' ' + JSON.stringify(value));
  return value;
};
const users: any[] = [];
try {
  const migrations = await db.query('select version from supabase_migrations.schema_migrations order by version');
  assert.equal(migrations.rows.length, 6);
  assert.equal((await db.query("select count(*)::int n from pg_extension where extname in ('pg_cron','pg_net','supabase_vault')")).rows[0].n, 3);
  pass('real migrations 6 and Cron/net/Vault extensions');
  for (let n = 0; n < 3; n++) {
    const id = randomUUID(),
      email = `integration-${tag}-${n}@example.invalid`,
      phone = '+1555' + String(1000000 + Math.floor(Math.random() * 8999999));
    unwrap(await admin.auth.admin.createUser({ id, email, password, email_confirm: true, phone, phone_confirm: true }));
    const client = createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    unwrap(await client.auth.signInWithPassword({ email, password }));
    const me = await read(client, 'me');
    assert.equal(me.id, id);
    assert.equal(me.phone_verified, true);
    await call(client, 'profile', { nickname: `통합${tag}${n}`, policy_accepted: true, comment_notifications: true });
    users.push({ id, email, password, phone, client });
  }
  await db.query('insert into private.admin_members(user_id) values($1)', [users[2].id]);
  const [alice, bob, operator] = users;
  const hidden = await anon.schema('private').from('member_private').select('*');
  assert.ok(hidden.error);
  assert.equal(await read(anon, 'me'), null);
  const unverified = unwrap(await admin.auth.admin.createUser({ email: `unverified-${tag}@example.invalid`, password, email_confirm: false }));
  assert.ok(unverified.user);
  const invalidLogin = await anon.auth.signInWithPassword({ email: unverified.user.email!, password });
  assert.ok(invalidLogin.error);
  pass('GoTrue login/session and private schema not exposed');
  await call(operator.client, 'admin_institution', { name: '통합 합성 기관 ' + tag, city: '서울', district: '중구' });
  const catalog = await read(anon, 'institutions', { q: tag });
  const institution = catalog.items[0];
  assert.ok(institution.id);
  assert.equal((await read(anon, 'institutions', { q: "' OR 1=1 --" })).items.length, 0);
  const review = {
    institution_id: institution.id,
    kind: 'working',
    summary: '함께 배우는 통합 테스트 기관',
    pros: '동료와 함께 실무를 논의하고 배우는 시간이 충분한 합성 기관입니다.',
    cons: '업무가 겹치는 시기에는 일정과 역할을 더 자세히 공유하면 좋겠습니다.',
    ratings: { growth: 4, leadership: 4, reward: 4, worth: 4, culture: 4, worklife: 4 },
    details: { start_date: '2024-01-01', end_date: '2025-01-01', role: '사회복지사' },
    author_id: bob.id,
    score: 1,
    _request_id: randomUUID(),
  };
  const saved = await call(alice.client, 'save_review', review);
  assert.equal((await call(alice.client, 'save_review', review)).id, saved.id);
  const publicReview = (await read(anon, 'reviews', { institution_id: institution.id }))[0];
  assert.equal(publicReview.score, 4);
  assert.equal(publicReview.pros, null);
  assert.equal(publicReview.author_id, undefined);
  const stolen = await bob.client.rpc('command', { p_action: 'save_review', p_data: { ...review, id: saved.id } });
  assert.ok(stolen.error);
  const rollback = await alice.client.rpc('command', {
    p_action: 'save_review',
    p_data: { ...review, _request_id: randomUUID(), details: { ...review.details, end_date: '2023-01-01' } },
  });
  assert.ok(rollback.error);
  assert.equal((await read(alice.client, 'reviews', { mine: true })).length, 1);
  pass('RPC ownership, computed score, receipt idempotency and atomic rollback');
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4a8AAAAASUVORK5CYII=', 'base64');
  const form = new FormData();
  form.set('bucket', 'community');
  form.set('file', new File([image], 'synthetic.png', { type: 'image/png' }));
  const uploaded = unwrap(await alice.client.functions.invoke('files', { body: form, headers: { Origin: 'http://127.0.0.1:4175' } }));
  assert.ok(uploaded.path.startsWith(alice.id + '/'));
  assert.ok((await bob.client.storage.from('community').createSignedUrl(uploaded.path, 60)).error);
  assert.ok((await alice.client.storage.from('community').createSignedUrl(uploaded.path, 60)).data?.signedUrl);
  assert.ok((await bob.client.storage.from('community').upload(bob.id + '/direct.png', image, { contentType: 'image/png' })).error);
  const post = await call(alice.client, 'save_post', {
    category: 'question',
    title: '실제 로컬 통합 질문 ' + tag,
    body: '합성 계정과 자료로만 검증하는 안전한 내용입니다.',
    attachments: [uploaded.path],
  });
  assert.ok((await anon.storage.from('community').createSignedUrl(uploaded.path, 60)).data?.signedUrl);
  const comment = await call(bob.client, 'save_comment', { post_id: post.id, body: '동료의 경험을 존중하며 함께 배우면 좋겠습니다.' });
  await call(alice.client, 'accept', { post_id: post.id, comment_id: comment.id });
  assert.equal((await read(anon, 'post', { id: post.id })).accepted_comment_id, comment.id);
  await call(bob.client, 'save_comment', { id: comment.id, post_id: post.id, body: '합성 연락처 010-1234-5678은 공개하지 않습니다.' });
  assert.equal((await read(anon, 'post', { id: post.id })).accepted_comment_id, null);
  pass('real Edge upload, Storage RLS/signed URL, replies and accepted award retraction');
  await db.query(`update private.settings set value='"external"' where key='moderation'`);
  const pending = await call(alice.client, 'save_post', {
    category: 'free',
    title: '검수 공급자 통합 ' + tag,
    body: '공급자의 허용 결과를 기다리는 합성 내용입니다.',
  });
  assert.equal(pending.status, 'pending');
  await automation('notify');
  assert.equal((await read(anon, 'post', { id: pending.id })).status, 'published');
  await db.query(`update private.settings set value='"rules"' where key='moderation'`);
  pass('real Edge/outbox external moderation through loopback fixture');
  const date = businessDate();
  for (const source of ['bokji', 'chest', 'wooyang']) await automation('crawl', { source, date });
  const first = await automation('publish', { date });
  const second = await automation('publish', { date });
  assert.equal(first.post_id, second.post_id);
  assert.equal((await db.query("select count(*)::int n from private.grants where external_id like 'synthetic-%'")).rows[0].n, 3);
  assert.equal((await automation('crawl', { source: 'bokji', date })).skipped, true);
  pass('three crawler fixtures, real job claims, dedupe and daily publication');
  // Local-only replacement of the network destination guard. Deployed migration stays HTTPS/project restricted.
  await db.query(
    `create or replace function private.invoke_automation(p_body jsonb) returns bigint language plpgsql security definer set search_path='' as $$begin return net.http_post(url:='http://127.0.0.1:54321/functions/v1/automation',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer synthetic-local-job-secret'),body:=p_body,timeout_milliseconds:=20000);end $$;`,
  );
  await db.query(
    "select vault.create_secret('http://127.0.0.1:54321/functions/v1/automation','needu_automation_url') where not exists(select 1 from vault.decrypted_secrets where name='needu_automation_url')",
  );
  await db.query(
    "select vault.create_secret('synthetic-local-job-secret','needu_job_secret') where not exists(select 1 from vault.decrypted_secrets where name='needu_job_secret')",
  );
  await db.query('select private.install_cron()');
  assert.equal((await db.query("select count(*)::int n from cron.job where jobname like 'needu-%'")).rows[0].n, 6);
  const previousResponse = (await db.query('select coalesce(max(id),0)::text id from net._http_response')).rows[0].id;
  await db.query(`select cron.schedule('needu-integration-tick','1 second',$q$select private.invoke_automation('{"action":"publish"}'::jsonb)$q$)`);
  let cronSuccess = false;
  for (let n = 0; n < 30; n++) {
    if ((await db.query('select 1 from net._http_response where id > $1 and status_code=200 limit 1', [previousResponse])).rowCount) {
      cronSuccess = true;
      break;
    }
    await new Promise(r => setTimeout(r, 1000));
  }
  assert.ok(cronSuccess, 'real pg_cron -> pg_net -> Edge response');
  pass('real pg_cron background worker -> pg_net -> Edge HTTP');
  const subEmail = `subscription-${tag}@example.invalid`;
  const subResponse = await fetch(env.API_URL + '/functions/v1/subscription', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:4175' },
    body: JSON.stringify({ action: 'subscribe', email: subEmail, captcha: 'synthetic-token' }),
  });
  assert.equal(subResponse.status, 200);
  await fetch('http://127.0.0.1:4199/fail', { method: 'POST', body: JSON.stringify({ host: 'api.resend.com', count: 1 }) });
  await automation('notify');
  assert.equal((await db.query("select status from private.outbox where kind='subscription' and payload->>'email'=$1", [subEmail])).rows[0].status, 'failed');
  await db.query("update private.outbox set available_at=now() where kind='subscription' and payload->>'email'=$1", [subEmail]);
  await automation('notify');
  const events = await (await fetch('http://127.0.0.1:4199/events')).json();
  const mail = events.filter((e: any) => e.host === 'api.resend.com' && e.body?.to?.[0] === subEmail).at(-1);
  const token = new URL(mail.body.text.match(/http:\/\/[^\s]+/)[0]).searchParams.get('token');
  assert.ok(token);
  const confirmed = await fetch(env.API_URL + '/functions/v1/subscription', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:4175' },
    body: JSON.stringify({ action: 'confirm', token }),
  });
  assert.equal(confirmed.status, 200);
  assert.ok((await db.query('select confirmed_at from private.subscriptions where email=$1', [subEmail])).rows[0].confirmed_at);
  pass('real subscription/CAPTCHA fixture, failed delivery retry and double opt-in');
  const hookBody = JSON.stringify({
    user: { email: 'hook-' + tag + '@example.invalid' },
    email_data: { token_hash: 'synthetic-only-token', email_action_type: 'signup' },
  });
  const now = new Date(),
    hookId = 'synthetic-email-' + tag;
  const hookResponse = await fetch(env.API_URL + '/functions/v1/auth-email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'webhook-id': hookId,
      'webhook-timestamp': String(Math.floor(now.valueOf() / 1000)),
      'webhook-signature': new Webhook('c3ludGhldGljLWhvb2stc2VjcmV0LWZvci10ZXN0cw==').sign(hookId, now, hookBody),
    },
    body: hookBody,
  });
  assert.equal(hookResponse.status, 200);
  assert.equal((await hookResponse.text()).includes('synthetic-only-token'), false);
  pass('real optional email Edge entrypoint signature and token non-disclosure');
  const status = await read(operator.client, 'admin');
  assert.ok(Array.isArray(status.pending));
  await db.query("update private.profiles set status='suspended' where id=$1", [operator.id]);
  assert.ok((await operator.client.rpc('read', { p_resource: 'admin', p_params: {} })).error);
  await db.query("update private.profiles set status='active' where id=$1", [operator.id]);
  pass('admin and suspended-token privilege enforcement');
  await writeFile(
    join(ctx.root, 'browser-fixture.json'),
    JSON.stringify({
      url: env.API_URL,
      key: env.ANON_KEY,
      member: { email: alice.email, password },
      admin: { email: operator.email, password },
      mailpit: env.MAILPIT_URL,
      institutionId: institution.id,
      tag,
    }),
    { mode: 0o600 },
  );
  await writeFile(
    join(ctx.root, 'integration-result.json'),
    JSON.stringify({ passed: steps.length, steps, realServices: true, externalProviderTransport: 'loopback fixtures', productionAccess: false }, null, 2),
    { mode: 0o600 },
  );
  console.log(JSON.stringify({ passed: steps.length, productionAccess: false, actualEmailSmsSent: 0 }));
} finally {
  await db.query("select cron.unschedule(jobid) from cron.job where jobname like 'needu-%'").catch(() => {});
  await db.query(`update private.settings set value='"rules"' where key='moderation'`).catch(() => {});
  await db.end();
}
