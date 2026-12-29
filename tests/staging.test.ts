import { test, expect, vi } from 'vitest';
import { deploymentGate, verifyRemote, egressSource } from '../scripts/staging/guards';
import { runInNewContext } from 'node:vm';
const target = { projectRef: 'abcdefghijklmnopqrst', projectName: 'needu-staging', mode: 'synthetic-only', origin: 'https://needu-staging.pages.dev' };
const env = {
  NEEDU_STAGING_ENABLED: 'true',
  NEEDU_STAGING_ACK: 'SYNTHETIC_ONLY_NO_EXTERNAL_SEND',
  GITHUB_REPOSITORY: 'Code-KHJ/needu-backend-nest',
  GITHUB_REF: 'refs/heads/refactor/cloudflare-supabase',
  GITHUB_EVENT_NAME: 'push',
  SUPABASE_STAGING_PROJECT_REF: target.projectRef,
  SUPABASE_ACCESS_TOKEN: 'sbp_fc_synthetic_not_a_real_token',
  SUPABASE_DB_PASSWORD: 'synthetic-test-only',
  NEEDU_STAGING_ORIGIN: 'https://needu-staging.pages.dev',
};
test('disabled and missing credentials are offline no-ops', () => {
  expect(deploymentGate({}, target).enabled).toBe(false);
  expect(deploymentGate({ ...env, SUPABASE_DB_PASSWORD: '' }, target).enabled).toBe(false);
});
test('exact repository, branch, reviewed ref, scoped token and HTTPS Pages origin are mandatory', () => {
  expect(deploymentGate(env, target).enabled).toBe(true);
  for (const change of [
    { GITHUB_REF: 'refs/heads/main' },
    { GITHUB_REPOSITORY: 'other/repo' },
    { SUPABASE_STAGING_PROJECT_REF: 'other' },
    { SUPABASE_ACCESS_TOKEN: 'legacy' },
    { NEEDU_STAGING_ACK: '' },
    { NEEDU_STAGING_ORIGIN: 'https://production.example.com' },
  ])
    expect(() => deploymentGate({ ...env, ...change }, target)).toThrow();
  expect(() => deploymentGate(env, { ...target, projectRef: '' })).toThrow();
});
test('remote metadata and Auth signup/email/phone/OAuth must already be locked down', () => {
  const project = { id: target.projectRef, name: target.projectName, status: 'ACTIVE_HEALTHY' };
  const auth = {
    disable_signup: true,
    external_phone_enabled: false,
    external_anonymous_users_enabled: false,
    hook_send_email_enabled: true,
    hook_send_email_uri: `https://${target.projectRef}.supabase.co/functions/v1/auth-email`,
    site_url: env.NEEDU_STAGING_ORIGIN,
    uri_allow_list: env.NEEDU_STAGING_ORIGIN + '/auth/callback',
  };
  expect(() => verifyRemote(project, auth, target, env.NEEDU_STAGING_ORIGIN)).not.toThrow();
  for (const change of [
    { disable_signup: false },
    { external_anonymous_users_enabled: undefined },
    { external_google_enabled: true },
    { hook_send_email_enabled: false },
    { uri_allow_list: 'https://evil.example/callback' },
    { external_phone_enabled: true },
  ])
    expect(() => verifyRemote(project, { ...auth, ...change }, target, env.NEEDU_STAGING_ORIGIN)).toThrow();
  expect(() => verifyRemote({ ...project, name: 'production' }, auth, target, env.NEEDU_STAGING_ORIGIN)).toThrow();
});
test('staging fetch interceptor denies provider/sites/redirects before network transport', async () => {
  const transport = vi.fn(async (_request: Request, _init?: RequestInit) => new Response('synthetic'));
  const context: any = { fetch: transport, Request, URL, Error };
  runInNewContext(egressSource(target.projectRef), context);
  await expect(context.fetch('https://api.resend.com/emails')).rejects.toThrow('EGRESS');
  await expect(context.fetch('https://www.bokji.net/')).rejects.toThrow('EGRESS');
  expect(transport).not.toHaveBeenCalled();
  await context.fetch(`https://${target.projectRef}.supabase.co/rest/v1/rpc/read`);
  expect(transport.mock.calls[0][1]).toEqual({ redirect: 'error' });
});

test('Hook bootstrap breaks first-deploy dependency with Email provider disabled and no database commands', async () => {
  const { deploymentPhase, deploymentCommands, noSendSource } = await import('../scripts/staging/guards');
  const project = { id: target.projectRef, name: target.projectName, status: 'ACTIVE_HEALTHY' };
  const auth = {
    disable_signup: true,
    external_anonymous_users_enabled: false,
    external_phone_enabled: false,
    external_email_enabled: false,
    hook_send_email_enabled: false,
    hook_send_email_uri: '',
    site_url: env.NEEDU_STAGING_ORIGIN,
    uri_allow_list: env.NEEDU_STAGING_ORIGIN + '/auth/callback',
  };
  expect(deploymentPhase(project, auth, target, env.NEEDU_STAGING_ORIGIN)).toBe('auth-bootstrap');
  const commands = deploymentCommands('auth-bootstrap', target.projectRef);
  expect(commands).toEqual([['functions', 'deploy', 'auth-email', `--remote=${target.projectRef}`, '--use-api', '--no-verify-jwt']]);
  expect(deploymentCommands('full', target.projectRef).map(args => args.slice(0, 2))).toEqual([
    ['db', 'push'],
    ['functions', 'deploy'],
  ]);
  const ready = {
    ...auth,
    external_email_enabled: true,
    hook_send_email_enabled: true,
    hook_send_email_uri: `https://${target.projectRef}.supabase.co/functions/v1/auth-email`,
  };
  expect(deploymentPhase(project, ready, target, env.NEEDU_STAGING_ORIGIN)).toBe('full');
  let handler: any;
  const fetcher = vi.fn();
  runInNewContext(noSendSource, { Deno: { serve: (h: any) => (handler = h) }, Response, fetch: fetcher });
  const result = await handler(new Request('https://synthetic.invalid', { method: 'POST', body: 'synthetic otp never echoed' }));
  expect(result.status).toBe(503);
  expect(await result.text()).not.toContain('otp');
  expect(fetcher).not.toHaveBeenCalled();
});
test('bootstrap refuses active Email without Hook, foreign Hook, unknown states and mismatched committed origin', async () => {
  const { deploymentPhase } = await import('../scripts/staging/guards');
  const project = { id: target.projectRef, name: target.projectName, status: 'ACTIVE_HEALTHY' };
  const auth = {
    disable_signup: true,
    external_anonymous_users_enabled: false,
    external_phone_enabled: false,
    external_email_enabled: false,
    hook_send_email_enabled: false,
    hook_send_email_uri: '',
    site_url: env.NEEDU_STAGING_ORIGIN,
    uri_allow_list: '',
  };
  for (const change of [
    { external_email_enabled: true },
    { hook_send_email_uri: 'https://other.example/hook' },
    { hook_send_email_enabled: undefined },
    { disable_signup: false },
  ])
    expect(() => deploymentPhase(project, { ...auth, ...change }, target, env.NEEDU_STAGING_ORIGIN)).toThrow();
  expect(() => deploymentGate(env, { ...target, origin: 'https://other.pages.dev' })).toThrow('ORIGIN');
});
