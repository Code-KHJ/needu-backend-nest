import type { Client } from 'pg';
import type { Plan } from './migration';
import { columns, primaryKeys } from './migration-schema';
function canonical(value: any): any {
  if (value === undefined) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:/.test(value)) return new Date(value).toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map(k => [k, canonical(value[k])]),
    );
  return value;
}
export function compareRow(actual: any, expected: Record<string, unknown>) {
  return !!actual && Object.entries(expected).every(([key, value]) => JSON.stringify(canonical(actual[key])) === JSON.stringify(canonical(value)));
}
export function validatePlan(plan: Plan) {
  if (plan.version !== 1 || plan.source_database !== 'needu_renewal' || plan.issues.length) throw Error('PREFLIGHT_ISSUES');
  const identities = new Set<string>(),
    emails = new Set<string>();
  for (const identity of plan.auth) {
    if (Object.keys(identity).some(k => !['id', 'email', 'password_hash', 'email_confirm'].includes(k)) || identity.email_confirm !== false)
      throw Error('AUTH_PRIVILEGE_OR_VERIFICATION');
    const id = String(identity.id),
      email = String(identity.email).toLowerCase();
    if (identities.has(id) || emails.has(email)) throw Error('DUPLICATE_AUTH_IDENTITY');
    identities.add(id);
    emails.add(email);
    if (identity.password_hash && !/^\$2[aby]\$\d{2}\$[A-Za-z0-9./]{53}$/.test(String(identity.password_hash))) throw Error('PASSWORD_HASH_FORMAT');
  }
  if (
    (plan.tables.profiles ?? []).length !== identities.size ||
    (plan.tables.profiles ?? []).some(p => !identities.has(String(p.id)) || p.policy_accepted !== false)
  )
    throw Error('AUTH_PROFILE_RECONFIRMATION');
  for (const profile of plan.tables.profiles ?? [])
    if (profile.avatar_path && !String(profile.avatar_path).startsWith(String(profile.id) + '/')) throw Error('AVATAR_OWNER_MAPPING');
  for (const post of plan.tables.posts ?? [])
    if (!Array.isArray(post.attachments) || post.attachments.some(x => !String(x).startsWith(String(post.author_id) + '/')))
      throw Error('POST_ATTACHMENT_OWNER_MAPPING');
  if ((plan.tables.member_private ?? []).some(p => p.marketing_email !== false || p.marketing_sms !== false)) throw Error('MARKETING_RECONFIRMATION');
  for (const [table, rows] of Object.entries(plan.tables)) {
    if (!columns[table]) throw Error('TABLE_ALLOWLIST');
    const seen = new Set<string>();
    for (const row of rows) {
      if (Object.keys(row).some(k => !columns[table].includes(k))) throw Error('COLUMN_ALLOWLIST');
      const keys = primaryKeys[table];
      if (keys.some(k => row[k] === null || row[k] === undefined)) throw Error('PRIMARY_KEY');
      const key = JSON.stringify(keys.map(k => row[k]));
      if (seen.has(key)) throw Error('DUPLICATE_PLAN_ROW');
      seen.add(key);
    }
  }
}
export async function readPlannedRow(db: Client, table: string, row: Record<string, unknown>) {
  if (!columns[table]) throw Error('TABLE_ALLOWLIST');
  const keys = primaryKeys[table];
  const result = await db.query(
    `select to_jsonb(t) row from private."${table}" t where ${keys.map((k, i) => `"${k}"=$${i + 1}`).join(' and ')}`,
    keys.map(k => row[k]),
  );
  return result.rows[0]?.row;
}
export async function verifyPlan(db: Client, plan: Plan) {
  validatePlan(plan);
  const result = {
    expected: 0,
    matched: 0,
    missing: 0,
    mismatched: 0,
    tables: {} as Record<string, { expected: number; matched: number; missing: number; mismatched: number }>,
  };
  for (const [table, rows] of Object.entries(plan.tables)) {
    const count = { expected: rows.length, matched: 0, missing: 0, mismatched: 0 };
    for (const row of rows) {
      const actual = await readPlannedRow(db, table, row);
      if (!actual) count.missing++;
      else if (compareRow(actual, row)) count.matched++;
      else count.mismatched++;
    }
    result.tables[table] = count;
    for (const k of ['expected', 'matched', 'missing', 'mismatched'] as const) result[k] += count[k];
  }
  return result;
}
