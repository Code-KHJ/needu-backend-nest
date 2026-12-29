export type Target = { projectRef: string; projectName: string; mode: string; origin: string };
function targetGate(env: Record<string, string | undefined>, target: Target) {
  if (
    env.GITHUB_REPOSITORY !== 'Code-KHJ/needu-backend-nest' ||
    env.GITHUB_REF !== 'refs/heads/refactor/cloudflare-supabase' ||
    !['push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME ?? '')
  )
    throw Error('BRANCH_OR_REPOSITORY');
  if (
    !/^[a-z]{20}$/.test(target.projectRef) ||
    target.projectRef !== env.SUPABASE_STAGING_PROJECT_REF ||
    target.projectName !== 'needu-staging' ||
    target.mode !== 'synthetic-only'
  )
    throw Error('EXACT_STAGING_TARGET');
  if (env.NEEDU_STAGING_ACK !== 'SYNTHETIC_ONLY_NO_EXTERNAL_SEND') throw Error('STAGING_ACK');
  if (!env.SUPABASE_ACCESS_TOKEN?.startsWith('sbp_fc')) throw Error('SCOPED_TOKEN_REQUIRED');
  const origin = new URL(env.NEEDU_STAGING_ORIGIN ?? '');
  if (
    origin.protocol !== 'https:' ||
    !origin.hostname.endsWith('.pages.dev') ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash ||
    origin.username ||
    origin.password ||
    origin.origin !== target.origin
  )
    throw Error('STAGING_PAGES_ORIGIN');
  return { enabled: true as const, ref: target.projectRef, origin: origin.origin };
}
export function deploymentGate(env: Record<string, string | undefined>, target: Target) {
  if (env.NEEDU_STAGING_ENABLED !== 'true' || !env.SUPABASE_ACCESS_TOKEN || !env.SUPABASE_DB_PASSWORD) return { enabled: false as const };
  return targetGate(env, target);
}
export function preflightGate(env: Record<string, string | undefined>, target: Target) {
  if (env.NEEDU_STAGING_ENABLED !== 'false' || !env.SUPABASE_ACCESS_TOKEN) return { enabled: false as const };
  return targetGate(env, target);
}
export function verifyRemoteBase(project: Record<string, unknown>, auth: Record<string, unknown>, target: Target, origin: string) {
  if (project.id !== target.projectRef || project.name !== target.projectName || project.status !== 'ACTIVE_HEALTHY') throw Error('PROJECT_IDENTITY');
  if (auth.disable_signup !== true || auth.external_anonymous_users_enabled !== false || auth.external_phone_enabled !== false)
    throw Error('AUTH_SIGNUP_OR_PHONE');
  if (auth.site_url !== origin || typeof auth.uri_allow_list !== 'string' || auth.uri_allow_list.includes('*')) throw Error('AUTH_ORIGIN');
  const urls = auth.uri_allow_list.split(',').filter(Boolean);
  if (
    urls.some(value => {
      try {
        return new URL(value.trim()).origin !== origin;
      } catch {
        return true;
      }
    })
  )
    throw Error('AUTH_REDIRECT_ORIGIN');
  for (const [key, value] of Object.entries(auth))
    if (
      /^external_.*_enabled$/.test(key) &&
      !['external_email_enabled', 'external_phone_enabled', 'external_anonymous_users_enabled'].includes(key) &&
      value === true
    )
      throw Error('OAUTH_MUST_BE_DISABLED');
}
export function verifyRemote(project: Record<string, unknown>, auth: Record<string, unknown>, target: Target, origin: string) {
  verifyRemoteBase(project, auth, target, origin);
  if (auth.hook_send_email_enabled !== true || auth.hook_send_email_uri !== `https://${target.projectRef}.supabase.co/functions/v1/auth-email`)
    throw Error('NO_SEND_EMAIL_HOOK_REQUIRED');
}
export function deploymentPhase(project: Record<string, unknown>, auth: Record<string, unknown>, target: Target, origin: string): 'auth-bootstrap' | 'full' {
  verifyRemoteBase(project, auth, target, origin);
  const expected = `https://${target.projectRef}.supabase.co/functions/v1/auth-email`;
  if (auth.hook_send_email_uri && auth.hook_send_email_uri !== expected) throw Error('EXISTING_EMAIL_HOOK_TARGET_CONFLICT');
  if (auth.hook_send_email_enabled === true) {
    verifyRemote(project, auth, target, origin);
    if (auth.external_email_enabled !== true) throw Error('EMAIL_SIGNIN_NOT_READY');
    return 'full';
  }
  if (auth.hook_send_email_enabled !== false) throw Error('EMAIL_HOOK_STATE_UNKNOWN');
  if (auth.external_email_enabled !== false) throw Error('DISABLE_EMAIL_PROVIDER_BEFORE_BOOTSTRAP');
  return 'auth-bootstrap';
}
export const noSendSource = `Deno.serve(() => new Response(JSON.stringify({error:'STAGING_DISABLED',message:'외부 발송·가입·크롤링은 staging에서 비활성입니다.'}),{status:503,headers:{'Content-Type':'application/json'}}));\n`;
export function deploymentCommands(phase: 'auth-bootstrap' | 'full', ref: string, bootstrapOnly = false) {
  if (bootstrapOnly && phase !== 'auth-bootstrap') throw Error('AUTH_BOOTSTRAP_ONLY');
  if (!/^[a-z]{20}$/.test(ref)) throw Error('REF');
  if (phase === 'auth-bootstrap') return [['functions', 'deploy', 'auth-email', `--remote=${ref}`, '--use-api', '--no-verify-jwt']];
  return [
    ['db', 'push', `--remote=${ref}`, '--skip-vault'],
    ['functions', 'deploy', 'automation', 'files', 'auth-email', 'auth-sms', 'subscription', `--remote=${ref}`, '--use-api', '--no-verify-jwt'],
  ];
}
export function egressSource(ref: string) {
  if (!/^[a-z]{20}$/.test(ref)) throw Error('REF');
  return `// STAGING ONLY: deny provider/crawler/redirect egress. Never log payloads or credentials.\nconst realFetch = globalThis.fetch.bind(globalThis);\nglobalThis.fetch = async (input, init) => {\n const request = new Request(input, init);\n if (new URL(request.url).origin !== 'https://${ref}.supabase.co') throw new Error('STAGING_EXTERNAL_EGRESS_DISABLED');\n return realFetch(request, {redirect:'error'});\n};\n`;
}

export function stagingSql(core: string, overlay: string) {
  const start = core.indexOf('create function public.read('),
    end = core.indexOf('$$;', start) + 3;
  const needle = 'begin\n case p_resource';
  if (start < 0 || end < 3 || !core.slice(start, end).includes(needle)) throw Error('READ_GUARD_ANCHOR');
  const read = core
    .slice(start, end)
    .replace('create function', 'create or replace function')
    .replace(
      needle,
      "begin\n if p_resource='me' and auth.uid() is null then return null;end if;\n if not private.staging_allowed() then raise exception '초대된 합성 테스트 계정만 이용할 수 있습니다' using errcode='42501';end if;\n case p_resource",
    );
  return overlay + '\n' + read;
}
