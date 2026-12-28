/** Human-error gates, not a replacement for authorization. Remote transport is intentionally not implemented. */
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import type { Plan } from './migration';
export const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
export function validateDestination(input: { apiUrl: string; dbUrl: string; environment: string; confirm: string; allowRemote?: boolean; simulate?: boolean }) {
  const api = new URL(input.apiUrl),
    db = new URL(input.dbUrl);
  if (
    !['http:', 'https:'].includes(api.protocol) ||
    !['postgres:', 'postgresql:'].includes(db.protocol) ||
    api.username ||
    api.password ||
    api.pathname !== '/'
  )
    throw Error('DESTINATION_PROTOCOL');
  const local = ['localhost', '127.0.0.1', '[::1]'];
  if (local.includes(api.hostname) && local.includes(db.hostname)) {
    if (input.environment !== 'local-synthetic' || input.confirm !== api.origin) throw Error('DESTINATION_CONFIRMATION');
    return { mode: 'local' as const, destination: api.origin };
  }
  const ref = api.hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
  if (
    !input.allowRemote ||
    !input.simulate ||
    !['staging', 'production'].includes(input.environment) ||
    api.protocol !== 'https:' ||
    !ref ||
    db.hostname !== `db.${ref}.supabase.co` ||
    input.confirm !== ref
  )
    throw Error('REMOTE_EXECUTION_FORBIDDEN');
  return { mode: 'remote-simulation' as const, destination: api.origin };
}
export async function authorizeLocalApply(input: { apiUrl: string; dbUrl: string; confirm: string; proofPath: string; plan: Plan }) {
  const target = validateDestination({ ...input, environment: 'local-synthetic' });
  return verifyBackupProof(input.proofPath, input.plan, { environment: 'local-synthetic', destination: target.destination });
}
export async function verifyBackupProof(proofPath: string, plan: Plan, expected: { environment: string; destination: string }) {
  const proof = JSON.parse(await readFile(proofPath, 'utf8'));
  if (
    proof.environment !== expected.environment ||
    proof.destination !== expected.destination ||
    proof.sourceChecksum !== plan.source_checksum ||
    proof.planSha256 !== sha256(JSON.stringify(plan)) ||
    Date.now() - Date.parse(proof.restoredAt) > 86400000 ||
    Date.parse(proof.restoredAt) > Date.now() + 300000 ||
    proof.database?.path === proof.files?.path ||
    !Number.isFinite(Date.parse(proof.restoredAt))
  )
    throw Error('BACKUP_PROOF_MISMATCH');
  for (const item of [proof.database, proof.files]) {
    if (!item?.restored || !item.path || !item.sha256) throw Error('BACKUP_RESTORE_REQUIRED');
    const bytes = await readFile(item.path);
    if (sha256(bytes) !== item.sha256 || JSON.parse(bytes.toString()).format !== 'NEEDU-BACKUP-v1') throw Error('BACKUP_CHECKSUM');
  }
  return true;
}
