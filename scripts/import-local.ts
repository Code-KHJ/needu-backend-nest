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
import { columns, primaryKeys } from './migration-schema';
import { compareRow, readPlannedRow, validatePlan, verifyPlan } from './reconcile';
import { authorizeLocalApply } from './migration-safety';
const jsonColumns = new Set(['ratings', 'details']);
async function main() {
  const args = process.argv.slice(2);
  const input = args[args.indexOf('--input') + 1];
  if (!args.includes('--input')) throw new Error('INPUT');
  const plan = JSON.parse(await readFile(input, 'utf8')) as Plan;
  validatePlan(plan);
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
  const confirm = args[args.indexOf('--confirm-target') + 1];
  const proof = args[args.indexOf('--backup-proof') + 1];
  if (!args.includes('--confirm-target') || !args.includes('--backup-proof')) throw Error('APPLY_GUARDS_REQUIRED');
  await authorizeLocalApply({ apiUrl, dbUrl, confirm, proofPath: proof, plan });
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
    await db.query("select set_config('needu.import_mode','on',true)");
    await db.query('set constraints all deferred');
    for (const table of Object.keys(columns))
      for (const row of plan.tables[table] ?? []) {
        const keys = Object.keys(row);
        if (keys.some(k => !columns[table].includes(k))) throw new Error('COLUMN_ALLOWLIST');
        const values = keys.map(k => (jsonColumns.has(k) ? JSON.stringify(row[k]) : row[k]));
        const names = keys.map(k => '"' + k + '"').join(',');
        const existing = await readPlannedRow(db, table, row);
        if (existing && compareRow(existing, row)) continue;
        const bootstrap =
          table === 'profiles' && existing?.legacy_id === null && String(existing.nickname).startsWith('회원-') && existing.policy_accepted === false;
        if (existing && !bootstrap) throw new Error('TARGET_ROW_MISMATCH');
        const conflict = bootstrap
          ? `on conflict (id) do update set ` +
            keys
              .filter(k => k !== 'id')
              .map(k => `"${k}"=excluded."${k}"`)
              .join(',')
          : 'on conflict do nothing';
        await db.query(`insert into private."${table}"(${names}) values(${keys.map((_, i) => '$' + (i + 1)).join(',')}) ${conflict}`, values);
        if (!compareRow(await readPlannedRow(db, table, row), row)) throw new Error('TARGET_UNIQUE_CONFLICT');
      }
    await db.query(
      "select setval(pg_get_serial_sequence('private.institutions','id'),greatest(coalesce((select max(id) from private.institutions),1),1),true)",
    );
    const report = await verifyPlan(db, plan);
    if (report.missing || report.mismatched) throw Error('POST_WRITE_RECONCILIATION');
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
    console.error(
      '로컬 이관 리허설 실패: loopback·목적지 확인·복원 검증된 백업 증빙·미해결 항목·기존 행 충돌을 확인해 주세요. 상세 개인정보는 출력하지 않습니다.',
    );
    process.exitCode = 1;
  });
