/** Explicit remote-design simulation only: no HTTP/DB transport, no secrets or writes. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Plan } from './migration';
import { validatePlan } from './reconcile';
import { validateDestination, verifyBackupProof, sha256 } from './migration-safety';
export async function simulateMigration(
  plan: Plan,
  target: { apiUrl: string; dbUrl: string; environment: string; confirm: string; allowRemote?: boolean; simulate?: boolean; apply?: boolean },
  proofPath: string,
  validation: { simulated: boolean; planSha256: string; schemaVersion: number; unresolved: number },
) {
  if (target.apply || target.simulate !== true) throw Error('SIMULATION_ONLY');
  validatePlan(plan);
  const destination = validateDestination(target);
  if (destination.mode !== 'remote-simulation') throw Error('REMOTE_DESIGN_SIMULATION_REQUIRED');
  if (validation.simulated !== true || validation.planSha256 !== sha256(JSON.stringify(plan)) || validation.schemaVersion !== 6 || validation.unresolved !== 0)
    throw Error('VALIDATION_REPORT_REQUIRED');
  await verifyBackupProof(proofPath, plan, { environment: target.environment, destination: destination.destination });
  return {
    mode: 'remote-design-simulation',
    destination: destination.destination,
    environment: target.environment,
    writesPerformed: 0,
    networkRequests: 0,
    productionReadinessVerified: false,
    authUsers: plan.auth.length,
    tableRows: Object.fromEntries(Object.entries(plan.tables).map(([k, v]) => [k, v.length])),
  };
}
async function main() {
  const args = process.argv.slice(2);
  const json = async (flag: string) => {
    if (!args.includes(flag)) throw Error('ARGUMENTS');
    return JSON.parse(await readFile(args[args.indexOf(flag) + 1], 'utf8'));
  };
  const proof = args[args.indexOf('--backup-proof') + 1];
  if (!args.includes('--backup-proof')) throw Error('BACKUP_PROOF');
  console.log(JSON.stringify(await simulateMigration(await json('--input'), await json('--target'), proof, await json('--validation'))));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch(() => {
    console.error('모의 이관 실패: 명시적 simulation·환경/목적지·복원된 DB/파일 백업·검증 보고서를 확인해 주세요. 원격 실행은 하지 않습니다.');
    process.exitCode = 1;
  });
