/** Local rehearsal only: refuses every non-loopback host. Never loads .env. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { createClient } from '@supabase/supabase-js';
import type { Plan } from './migration';
export function assertLocal(value: string) {
  const url = new URL(value);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('LOCAL_ONLY');
  return url;
}
const columns: Record<string, string[]> = {
  profiles: ['id', 'legacy_id', 'nickname', 'avatar_path', 'contributor', 'policy_accepted', 'policy_version', 'created_at'],
  member_private: ['user_id', 'marketing_email', 'marketing_sms', 'comment_notifications'],
  institutions: ['id', 'name', 'city', 'district', 'tags'],
  reviews: [
    'id',
    'legacy_id',
    'kind',
    'institution_id',
    'author_id',
    'ratings',
    'score',
    'summary',
    'pros',
    'cons',
    'tags',
    'details',
    'status',
    'moderation_reason',
    'created_at',
    'updated_at',
  ],
  careers: ['id', 'user_id', 'review_id', 'institution_id', 'start_date', 'end_date', 'role'],
  posts: [
    'id',
    'legacy_id',
    'legacy_entity',
    'author_id',
    'category',
    'topic',
    'title',
    'body',
    'attachments',
    'status',
    'moderation_reason',
    'featured',
    'accepted_comment_id',
    'created_at',
    'updated_at',
  ],
  comments: ['id', 'legacy_id', 'post_id', 'author_id', 'parent_id', 'body', 'status', 'moderation_reason', 'created_at', 'updated_at'],
  likes: ['user_id', 'target_type', 'target_id', 'reaction', 'created_at'],
  points: ['user_id', 'event_key', 'amount', 'reason', 'created_at'],
  reports: ['id', 'reporter_id', 'target_type', 'target_id', 'reason', 'status', 'resolution', 'created_at'],
  subscriptions: ['id', 'email', 'confirmed_at', 'cancelled_at', 'created_at'],
  import_records: ['entity', 'legacy_id', 'new_id', 'checksum'],
};
const jsonColumns = new Set(['ratings', 'details']);
async function main() {
  const args = process.argv.slice(2);
  const input = args[args.indexOf('--input') + 1];
  if (!args.includes('--input')) throw new Error('INPUT');
  const plan = JSON.parse(await readFile(input, 'utf8')) as Plan;
  if (plan.version !== 1 || plan.source_database !== 'needu_renewal' || plan.issues.length) throw new Error('PREFLIGHT_ISSUES');
  if (!args.includes('--apply')) {
    console.log(
      JSON.stringify({ dryRun: true, auth: plan.auth.length, tables: Object.fromEntries(Object.entries(plan.tables).map(([k, v]) => [k, v.length])) }),
    );
    return;
  }
  const dbUrl = process.env.LOCAL_DATABASE_URL,
    apiUrl = process.env.LOCAL_SUPABASE_URL,
    key = process.env.LOCAL_SUPABASE_SERVICE_KEY;
  if (!dbUrl || !apiUrl || !key) throw new Error('LOCAL_CONFIG');
  assertLocal(dbUrl);
  assertLocal(apiUrl);
  const auth = createClient(apiUrl, key, { auth: { persistSession: false, autoRefreshToken: false } });
  for (const item of plan.auth) {
    const id = String(item.id);
    const existing = await auth.auth.admin.getUserById(id);
    if (existing.data.user) {
      if (existing.data.user.email !== item.email) throw new Error('IDENTITY_CONFLICT');
      continue;
    }
    const { error } = await auth.auth.admin.createUser(item);
    if (error) throw new Error('AUTH_IMPORT');
  }
  const db = new Client({ connectionString: dbUrl });
  await db.connect();
  try {
    await db.query('begin');
    await db.query('set constraints all deferred');
    for (const table of Object.keys(columns))
      for (const row of plan.tables[table] ?? []) {
        const keys = Object.keys(row);
        if (keys.some(k => !columns[table].includes(k))) throw new Error('COLUMN_ALLOWLIST');
        const values = keys.map(k => (jsonColumns.has(k) ? JSON.stringify(row[k]) : row[k]));
        const names = keys.map(k => '"' + k + '"').join(',');
        let conflict = 'on conflict do nothing';
        if (table === 'profiles' || table === 'member_private') {
          const primary = table === 'profiles' ? 'id' : 'user_id';
          conflict =
            `on conflict (${primary}) do update set ` +
            keys
              .filter(k => k !== primary)
              .map(k => `"${k}"=excluded."${k}"`)
              .join(',');
        }
        await db.query(`insert into private."${table}"(${names}) values(${keys.map((_, i) => '$' + (i + 1)).join(',')}) ${conflict}`, values);
      }
    await db.query(
      "select setval(pg_get_serial_sequence('private.institutions','id'),greatest(coalesce((select max(id) from private.institutions),1),1),true)",
    );
    await db.query('commit');
    console.log(JSON.stringify({ localRehearsalImported: true, adminRolesGranted: 0, verificationGranted: 0 }));
  } catch (error) {
    await db.query('rollback');
    throw error;
  } finally {
    await db.end();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch(() => {
    console.error('로컬 이관 리허설 실패: 대상은 loopback만 허용하며 미해결 항목·제약조건·ID 매핑을 확인해야 합니다. 상세 개인정보는 출력하지 않습니다.');
    process.exitCode = 1;
  });
