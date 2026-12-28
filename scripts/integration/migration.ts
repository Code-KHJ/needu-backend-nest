import { resolveMediaReferences } from '../media-map';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { hash } from 'bcryptjs';
import { Client } from 'pg';
import { createClient } from '@supabase/supabase-js';
import { context, runtimeEnv } from './context';
import { createPlan, mappedId, type Bundle } from '../migration';
import { encryptBackup, decryptBackup } from '../backup';
import { sha256 } from '../migration-safety';
import { verifyPlan } from '../reconcile';
import { verifyMedia, type MediaEntry } from '../media';
const ctx = await context(true),
  env = ctx.env;
if (!env?.API_URL) throw Error('LOCAL_STACK_REQUIRED');
const folder = join(ctx.root, 'rehearsal-' + randomUUID().slice(0, 8));
await mkdir(folder, { mode: 0o700 });
const db = new Client({ connectionString: env.DB_URL });
await db.connect();
const steps: string[] = [];
const pass = (x: string) => {
  steps.push(x);
  console.log('PASS ' + x);
};
const password = 'Synthetic-legacy-password-123!';
const encryptedPassword = await hash(password, '$2b$10$abcdefghijklmnopqrstuu');
const source: Bundle = {
  database: 'needu_renewal',
  tables: {
    user: [
      {
        id: 900001,
        user_id: 'legacy-synthetic@example.invalid',
        nickname: '합성 이관 회원',
        profile_image: 'https://s3.example.invalid/avatar.png',
        password: encryptedPassword,
        authority: 1,
        created_date: '2025-01-01 09:00:00',
      },
      {
        id: 900002,
        user_id: 'legacy-second@example.invalid',
        nickname: '합성 이관 동료',
        password: encryptedPassword,
        authority: 0,
        created_date: '2025-01-02 09:00:00',
      },
    ],
    corp: [{ id: 990001, corp_name: '합성 MySQL 이관 기관', city: '서울', gugun: '중구' }],
    review_posts: [
      {
        id: 900007,
        user_id: 'legacy-synthetic@example.invalid',
        corp_name: '합성 MySQL 이관 기관',
        growth_score: 4,
        leadership_score: 4,
        reward_score: 4,
        worth_score: 4,
        culture_score: 4,
        worklife_score: 4,
        highlight: '이전 자료를 안전하게 대조하는 합성 리뷰',
        pros: '동료와 함께 배우는 기회가 충분하고 실무를 서로 논의하는 합성 기관입니다.',
        cons: '일정과 역할을 좀 더 자세히 공유한다면 더욱 안정적으로 협력할 수 있겠습니다.',
        created_date: '2025-02-01 09:00:00',
        modified_date: '2025-02-02 09:00:00',
        blind: 1,
        is_del: false,
      },
    ],
    user_career: [
      {
        id: 900001,
        user_id: 'legacy-synthetic@example.invalid',
        corp_name: '합성 MySQL 이관 기관',
        review_no: 900007,
        first_date: '2024-01-01',
        last_date: '2025-01-01',
        type: '사회복지사',
      },
    ],
    community_type: [{ id: 2, type: '질문' }],
    community_topic: [{ id: 900001, type_id: 2, topic: '실무' }],
    community_post: [
      {
        id: 900010,
        user_id: 900001,
        topic_id: 900001,
        title: '합성 이관 질문',
        content: '<p>원래 글과 댓글, 채택 관계를 대조합니다.</p><img src="https://s3.example.invalid/post.png">',
        created_at: '2025-03-01 09:00:00',
        blind: 1,
      },
    ],
    community_comment: [{ id: 900011, post_id: 900010, user_id: 900002, content: '합성 답변을 나눕니다.', created_at: '2025-03-02 09:00:00', blind: 1 }],
    community_comment_accepted: [{ id: 900009, post_id: 900010, comment_id: 900011 }],
    community_weekly_best: [{ id: 900008, post_id: 900010, is_del: false }],
    community_post_like: [{ id: 900001, user_id: 900002, post_id: 900010, type: 1 }],
    activity_type: [
      { id: 3, type: '리뷰 작성', point: 20 },
      { id: 4, type: '게시글 작성', point: 10 },
      { id: 5, type: '댓글 작성', point: 3 },
      { id: 6, type: '답변 채택', point: 10 },
      { id: 7, type: '주간 추천', point: 30 },
    ],
    activity_log: [
      { id: 900001, user_id: 900001, type_id: 3, reason: 'working900007', created_at: '2025-02-01 09:00:00' },
      { id: 900002, user_id: 900001, type_id: 4, reason: 'post900010', created_at: '2025-03-01 09:00:00' },
      { id: 900003, user_id: 900002, type_id: 5, reason: 'comment900011', created_at: '2025-03-02 09:00:00' },
      { id: 900004, user_id: 900002, type_id: 6, reason: 'accepted900009', created_at: '2025-03-03 09:00:00' },
      { id: 900005, user_id: 900001, type_id: 7, reason: 'weekly900008', created_at: '2025-03-04 09:00:00' },
    ],
    subscribe: [{ id: 900001, email: 'synthetic-subscriber@example.invalid', subscribe: true, created_at: '2025-01-01 09:00:00' }],
  },
};
const rawPlan = createPlan(source);
assert.equal(rawPlan.issues.length, 2);
const ownerId = mappedId('user', 900001);
const plan = resolveMediaReferences(rawPlan, source, [
  { sourceUrl: 'https://s3.example.invalid/avatar.png', ownerLegacyId: 900001, bucket: 'avatars', path: ownerId + '/legacy-avatar.png' },
  { sourceUrl: 'https://s3.example.invalid/post.png', ownerLegacyId: 900001, bucket: 'community', path: ownerId + '/legacy-image.png' },
]);
assert.equal(plan.issues.length, 0);
const planFile = join(folder, 'plan.json');
await writeFile(planFile, JSON.stringify(plan), { mode: 0o600 });
const sourceChecksum = sha256(JSON.stringify(source));
assert.equal(sourceChecksum, plan.source_checksum);
const passphrase = randomBytes(32).toString('hex');
const sourceEnc = encryptBackup(Buffer.from(JSON.stringify(source)), passphrase);
await writeFile(join(folder, 'mysql-source.enc'), sourceEnc, { mode: 0o600 });
assert.deepEqual(JSON.parse(decryptBackup(sourceEnc, passphrase).toString()), source);
pass('synthetic MySQL export -> deterministic plan and encrypted source round trip');
async function executable(name: string) {
  let path = join(ctx.root, 'supabase-home/cache/stack/slim-services/postgres');
  for (const part of [0, 1, 2]) {
    const dirs = await readdir(path, { withFileTypes: true });
    const options = dirs.filter(x => x.isDirectory() && !x.name.startsWith('.'));
    const next = part === 1 ? options.find(x => x.name === 'darwin-arm64') : options[0];
    if (!next) throw Error('POSTGRES_NATIVE_BIN');
    path = join(path, next.name);
  }
  return join(path, 'bin', name);
}
const pgDump = await executable('pg_dump'),
  pgRestore = await executable('pg_restore');
const run = (bin: string, args: string[], customEnv: any = {}) => {
  const r = spawnSync(bin, args, { encoding: 'utf8', env: { ...runtimeEnv, ...customEnv }, timeout: 120000 });
  if (r.status !== 0) {
    console.error(r.stderr?.slice(-1800));
    throw Error('LOCAL_TOOL_FAILED ' + bin.split('/').pop());
  }
  return r.stdout;
};
const counts = async (client: Client) => {
  const rows = await client.query("select tablename from pg_tables where schemaname='private' order by tablename");
  const result: Record<string, number> = {};
  for (const row of rows.rows) result[row.tablename] = (await client.query(`select count(*)::int n from private."${row.tablename}"`)).rows[0].n;
  return result;
};
const baseline = await counts(db);
const dump = join(folder, 'db.dump');
run(pgDump, [
  '--dbname',
  env.DB_URL,
  '--format=custom',
  '--no-owner',
  '--schema=public',
  '--schema=private',
  '--schema=auth',
  '--schema=storage',
  '--file',
  dump,
]);
const encryptedDb = encryptBackup(await readFile(dump), passphrase),
  dbEnc = join(folder, 'database.enc');
await writeFile(dbEnc, encryptedDb, { mode: 0o600 });
const restoredDump = join(folder, 'restored.dump');
await writeFile(restoredDump, decryptBackup(encryptedDb, passphrase), { mode: 0o600 });
assert.equal(sha256(await readFile(dump)), sha256(await readFile(restoredDump)));
const restoreName = 'needu_restore_' + randomUUID().replaceAll('-', '').slice(0, 10);
await db.query(`create database "${restoreName}"`);
const restoreUrl = new URL(env.DB_URL);
restoreUrl.pathname = '/' + restoreName;
const restoreDb = new Client({ connectionString: restoreUrl.href });
try {
  await restoreDb.connect();
  await restoreDb.query('create schema if not exists extensions');
  const toc = run(pgRestore, ['--list', restoredDump]);
  if (/SCHEMA - public /.test(toc)) await restoreDb.query('drop schema public cascade');
  // Managed-role default ACL requires platform role membership; preserve object ACL,
  // but validate that platform provisioning separately from this app restore.
  const restoreList = join(folder, 'restore.list');
  await writeFile(
    restoreList,
    toc
      .split('\n')
      .filter(line => !/ DEFAULT ACL /.test(line))
      .join('\n'),
    { mode: 0o600 },
  );
  run(pgRestore, ['--dbname', restoreUrl.href, '--no-owner', '--exit-on-error', '--use-list', restoreList, restoredDump]);
  assert.deepEqual(await counts(restoreDb), baseline);
  const identity = (await db.query('select id from private.profiles order by created_at limit 1')).rows[0].id;
  await restoreDb.query("select set_config('request.jwt.claim.sub',$1,false)", [identity]);
  await restoreDb.query('set role authenticated');
  assert.equal((await restoreDb.query("select public.read('me','{}') value")).rows[0].value.id, identity);
  assert.equal((await restoreDb.query('select count(*)::int n from private.profiles')).rows[0].n, 1);
  await restoreDb.query('reset role');
  assert.equal((await restoreDb.query("select has_function_privilege('anon','public.service_outbox_claim()','EXECUTE') allowed")).rows[0].allowed, false);
  assert.equal(
    (await restoreDb.query("select has_function_privilege('service_role','public.service_outbox_claim()','EXECUTE') allowed")).rows[0].allowed,
    true,
  );

  pass('real pg_dump with RPC/ACL -> encrypted DB -> separate restore -> counts, self RLS and service privileges');
} finally {
  await restoreDb.end();
  await db.query(`drop database "${restoreName}" with (force)`);
}
const objectRoot = join(folder, 's3-objects');
await mkdir(objectRoot, { mode: 0o700 });
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4a8AAAAASUVORK5CYII=', 'base64');
await writeFile(join(objectRoot, 'legacy-image.png'), image, { mode: 0o600 });
await writeFile(join(objectRoot, 'legacy-avatar.png'), image, { mode: 0o600 });
const manifest: MediaEntry[] = [
  {
    key: 'legacy-avatar.png',
    bytes: image.length,
    sha256: sha256(image),
    contentType: 'image/png',
    targetBucket: 'avatars',
    targetPath: ownerId + '/legacy-avatar.png',
  },
  {
    key: 'legacy-image.png',
    bytes: image.length,
    sha256: sha256(image),
    contentType: 'image/png',
    targetBucket: 'community',
    targetPath: mappedId('user', 900001) + '/legacy-image.png',
  },
];
await writeFile(join(folder, 'manifest.json'), JSON.stringify(manifest), { mode: 0o600 });
const filesSource = Buffer.from(
  JSON.stringify({ manifest, objects: { 'legacy-image.png': image.toString('base64'), 'legacy-avatar.png': image.toString('base64') } }),
);
const filesEnc = encryptBackup(filesSource, passphrase),
  filesPath = join(folder, 'files.enc');
await writeFile(filesPath, filesEnc, { mode: 0o600 });
const restoredFiles = JSON.parse(decryptBackup(filesEnc, passphrase).toString());
assert.equal(sha256(Buffer.from(restoredFiles.objects['legacy-image.png'], 'base64')), manifest[0].sha256);
const restoredObjectRoot = join(folder, 'restored-objects');
await mkdir(restoredObjectRoot, { mode: 0o700 });
for (const [key, value] of Object.entries(restoredFiles.objects))
  await writeFile(join(restoredObjectRoot, key), Buffer.from(value as string, 'base64'), { mode: 0o600 });
await verifyMedia(restoredObjectRoot, restoredFiles.manifest);
assert.deepEqual(await verifyMedia(objectRoot, manifest), { objects: 2, bytes: image.length * 2, verified: true });
// Snapshot every existing destination object before writes; this is separate from source file backup.
const backupClient = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const destinationObjects: Array<{ bucket: string; path: string; data: string; sha256: string; mime: string; metadata: unknown }> = [];
let destinationBytes = 0;
async function walkBucket(bucket: string, prefix = '') {
  for (let offset = 0; ; offset += 100) {
    const list = await backupClient.storage.from(bucket).list(prefix, { limit: 100, offset });
    assert.ifError(list.error);
    const items = list.data ?? [];
    for (const item of items) {
      const path = prefix ? prefix + '/' + item.name : item.name;
      if (path.split('/').some(x => !x || x === '.' || x === '..')) throw Error('BACKUP_OBJECT_PATH');
      if (!item.id) {
        await walkBucket(bucket, path);
        continue;
      }
      const blob = await backupClient.storage.from(bucket).download(path);
      assert.ifError(blob.error);
      const bytes = Buffer.from(await blob.data!.arrayBuffer());
      destinationBytes += bytes.length;
      if (destinationBytes > 104857600) throw Error('REHEARSAL_BACKUP_SIZE_LIMIT');
      destinationObjects.push({ bucket, path, data: bytes.toString('base64'), sha256: sha256(bytes), mime: blob.data!.type, metadata: item.metadata });
    }
    if (items.length < 100) break;
  }
}
for (const bucket of ['avatars', 'community']) await walkBucket(bucket);
const destinationArchive = encryptBackup(Buffer.from(JSON.stringify({ destination: env.API_URL, objects: destinationObjects })), passphrase);
const destinationPath = join(folder, 'destination-storage.enc');
await writeFile(destinationPath, destinationArchive, { mode: 0o600 });
const restoredDestination = JSON.parse(decryptBackup(destinationArchive, passphrase).toString());
const restoreBucket = 'needu-restore-' + randomUUID().slice(0, 8);
const bucketCreated = await backupClient.storage.createBucket(restoreBucket, { public: false });
assert.ifError(bucketCreated.error);
try {
  for (const item of restoredDestination.objects) {
    const path = item.bucket + '/' + item.path;
    const bytes = Buffer.from(item.data, 'base64');
    assert.equal(sha256(bytes), item.sha256);
    const uploaded = await backupClient.storage.from(restoreBucket).upload(path, bytes, { contentType: item.mime, upsert: false });
    assert.ifError(uploaded.error);
    const fetched = await backupClient.storage.from(restoreBucket).download(path);
    assert.ifError(fetched.error);
    assert.equal(sha256(Buffer.from(await fetched.data!.arrayBuffer())), item.sha256);
  }
} finally {
  assert.ifError((await backupClient.storage.emptyBucket(restoreBucket)).error);
  assert.ifError((await backupClient.storage.deleteBucket(restoreBucket)).error);
}
pass('pre-write destination Storage snapshot -> encrypted archive -> private restore bucket -> every SHA256');
const proof = {
  environment: 'local-synthetic',
  destination: env.API_URL,
  sourceChecksum: plan.source_checksum,
  planSha256: sha256(JSON.stringify(plan)),
  restoredAt: new Date().toISOString(),
  database: { path: dbEnc, sha256: sha256(encryptedDb), restored: true },
  files: { path: destinationPath, sha256: sha256(destinationArchive), restored: true },
};
const proofPath = join(folder, 'backup-proof.json');
await writeFile(proofPath, JSON.stringify(proof), { mode: 0o600 });
pass('separate encrypted file archive restored and object manifest checksum verified');
const toolEnv = { LOCAL_DATABASE_URL: env.DB_URL, LOCAL_SUPABASE_URL: env.API_URL, LOCAL_SUPABASE_SERVICE_KEY: env.SERVICE_ROLE_KEY };
run(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/import-local.ts', '--input', planFile], toolEnv);
run(
  process.execPath,
  ['node_modules/tsx/dist/cli.mjs', 'scripts/import-local.ts', '--input', planFile, '--apply', '--confirm-target', env.API_URL, '--backup-proof', proofPath],
  toolEnv,
);
assert.equal(
  (await db.query('select count(*)::int n from private.outbox where user_id=any($1::uuid[])', [plan.auth.map(x => x.id)])).rows[0].n,
  0,
  'historical import must not queue notifications',
);
const first = await verifyPlan(db, plan);
assert.equal(first.missing + first.mismatched, 0);
run(
  process.execPath,
  ['node_modules/tsx/dist/cli.mjs', 'scripts/import-local.ts', '--input', planFile, '--apply', '--confirm-target', env.API_URL, '--backup-proof', proofPath],
  toolEnv,
);
assert.deepEqual(await verifyPlan(db, plan), first);
pass('dry run -> guarded real local import -> second import -> read-only row reconciliation without duplicates');
for (let n = 0; n < 2; n++)
  run(
    process.execPath,
    [
      'node_modules/tsx/dist/cli.mjs',
      'scripts/media-copy-local.ts',
      '--root',
      objectRoot,
      '--manifest',
      join(folder, 'manifest.json'),
      ...(n === 0 ? [] : ['--apply']),
    ],
    toolEnv,
  );
run(
  process.execPath,
  ['node_modules/tsx/dist/cli.mjs', 'scripts/media-copy-local.ts', '--root', objectRoot, '--manifest', join(folder, 'manifest.json'), '--apply'],
  toolEnv,
);
const service = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
for (const item of manifest) {
  const target = await service.storage.from(item.targetBucket).download(item.targetPath);
  assert.ifError(target.error);
  assert.equal(sha256(new Uint8Array(await target.data!.arrayBuffer())), item.sha256);
}
const communityItem = manifest.find(x => x.targetBucket === 'community')!;
const avatarItem = manifest.find(x => x.targetBucket === 'avatars')!;
const anonymous = createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
assert.ok((await anonymous.storage.from('community').createSignedUrl(communityItem.targetPath, 60)).data?.signedUrl);
assert.ok(
  (await anonymous.storage.from('avatars').createSignedUrl(avatarItem.targetPath, 60)).error,
  'imported avatar must stay private until policy reconfirmation',
);
pass('S3-shaped local object -> real Storage -> repeated copy and destination SHA256');
const id = mappedId('user', 900001);
const authUser = await service.auth.admin.getUserById(id);
assert.equal(authUser.data.user?.email_confirmed_at, undefined);
const login = createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
assert.ok((await login.auth.signInWithPassword({ email: 'legacy-synthetic@example.invalid', password })).error);
await service.auth.admin.updateUserById(id, { email_confirm: true });
assert.ifError((await login.auth.signInWithPassword({ email: 'legacy-synthetic@example.invalid', password })).error);
await login.auth.signOut();
await db.query('update auth.users set email_confirmed_at=null where id=$1', [id]);
pass('legacy bcrypt import works after explicit synthetic email verification; importer does not grant verification');
await db.query("update private.posts set title='합성 충돌 검사' where id=$1", [mappedId('community_post', 900010)]);
const conflict = spawnSync(
  process.execPath,
  ['node_modules/tsx/dist/cli.mjs', 'scripts/import-local.ts', '--input', planFile, '--apply', '--confirm-target', env.API_URL, '--backup-proof', proofPath],
  { env: { ...runtimeEnv, ...toolEnv }, encoding: 'utf8' },
);
assert.notEqual(conflict.status, 0);
assert.equal((await verifyPlan(db, plan)).mismatched, 1);
await db.query('update private.posts set title=$1 where id=$2', ['합성 이관 질문', mappedId('community_post', 900010)]);
const missing = join(objectRoot, 'legacy-image.png');
await rm(missing);
await assert.rejects(() => verifyMedia(objectRoot, manifest));
await writeFile(missing, image, { mode: 0o600 });
pass('changed destination row and missing source object fail closed without overwrite');
const final = await verifyPlan(db, plan);
assert.equal(final.missing + final.mismatched, 0);
const result = {
  passed: steps.length,
  steps,
  reconciliation: final,
  productionAccess: false,
  actualEmailSmsSent: 0,
  sourceObjects: manifest.length,
  destinationSnapshotObjects: destinationObjects.length,
  destinationSnapshotBytes: destinationBytes,
  backupScope: 'public RPC/ACL + private/auth/storage logical dump; managed roles/default ACL/extensions/Vault/config separate',
};
await writeFile(join(ctx.root, 'migration-result.json'), JSON.stringify(result, null, 2), { mode: 0o600 });
console.log(JSON.stringify({ passed: steps.length, matched: final.matched, missing: final.missing, mismatched: final.mismatched, productionAccess: false }));
await db.end();
