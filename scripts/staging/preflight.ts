/** Read-only readiness: uses only the scoped PAT. No DB password, CLI, writes or provider calls. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { preflightGate, deploymentPhase, type Target } from './guards';
export async function inspectReadiness(env: Record<string, string | undefined>, target: Target, fetcher: typeof fetch = fetch) {
  const gate = preflightGate(env, target);
  if (!gate.enabled) return { readOnly: true, skipped: true, reason: 'disabled flag or scoped PAT unavailable', deploymentPerformed: false };
  const read = async (path: string) => {
    const r = await fetcher(`https://api.supabase.com/v1/projects/${gate.ref}${path}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` },
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw Error(`PREFLIGHT_HTTP_${r.status}`);
    return r.json() as Promise<Record<string, unknown>>;
  };
  const project = await read('');
  if (project.id !== target.projectRef || project.name !== target.projectName || project.status !== 'ACTIVE_HEALTHY') {
    console.log(
      JSON.stringify({
        readOnly: true,
        projectIdentity: {
          idMatches: project.id === target.projectRef,
          refFieldMatches: project.ref === target.projectRef,
          nameMatches: project.name === target.projectName,
          healthy: project.status === 'ACTIVE_HEALTHY',
        },
        deploymentPerformed: false,
      }),
    );
    if (project.id !== target.projectRef) throw Error('PREFLIGHT_PROJECT_REF_MISMATCH');
    if (project.name !== target.projectName) throw Error('PREFLIGHT_PROJECT_NAME_MISMATCH');
    throw Error('PREFLIGHT_PROJECT_HEALTH_NOT_READY');
  }
  const auth = await read('/config/auth');
  let phase: 'auth-bootstrap' | 'full' | 'blocked' = 'blocked',
    blocker: string | null = null;
  try {
    phase = deploymentPhase(project, auth, target, gate.origin);
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    blocker = /^[A-Z0-9_]+$/.test(code) ? code : 'READINESS_CHECK_FAILED';
  }
  return {
    readOnly: true,
    credentialProjectReadVerified: true,
    projectRef: gate.ref,
    projectNameMatches: true,
    projectHealthy: true,
    planVerified: false,
    accountWideScopeVerified: false,
    auth: {
      signupDisabled: auth.disable_signup === true,
      anonymousDisabled: auth.external_anonymous_users_enabled === false,
      phoneDisabled: auth.external_phone_enabled === false,
      emailProviderEnabled: auth.external_email_enabled === true,
      emailHookEnabled: auth.hook_send_email_enabled === true,
      emailHookTargetMatches: auth.hook_send_email_uri === `https://${gate.ref}.supabase.co/functions/v1/auth-email`,
      siteUrlMatches: auth.site_url === gate.origin,
      externalOAuthEnabled: Object.entries(auth).some(
        ([k, v]) =>
          /^external_.*_enabled$/.test(k) &&
          !['external_email_enabled', 'external_phone_enabled', 'external_anonymous_users_enabled'].includes(k) &&
          v === true,
      ),
    },
    phaseWhenSeparatelyEnabled: phase,
    blocker,
    deploymentPerformed: false,
    dbConnected: false,
    externalEmailSmsSent: 0,
  };
}
async function main() {
  const target = JSON.parse(await readFile('deployment/staging-target.json', 'utf8')) as Target;
  console.log(JSON.stringify(await inspectReadiness(process.env, target), null, 2));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch(error => {
    const code = error instanceof Error ? error.message : '';
    console.error(
      /^(PREFLIGHT_HTTP_\d{3}|PREFLIGHT_PROJECT_(REF_MISMATCH|NAME_MISMATCH|HEALTH_NOT_READY)|SCOPED_TOKEN_REQUIRED|BRANCH_OR_REPOSITORY|EXACT_STAGING_TARGET|STAGING_ACK|STAGING_PAGES_ORIGIN)$/.test(
        code,
      )
        ? code
        : 'READ_ONLY_PREFLIGHT_FAILED',
    );
    process.exitCode = 1;
  });
