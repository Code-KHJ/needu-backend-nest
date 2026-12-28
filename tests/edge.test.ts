import { afterEach, test, expect, vi } from 'vitest';
import { Webhook } from 'standardwebhooks';
import { handler as emailHandler } from '../supabase/functions/auth-email/index';
import { handler as smsHandler } from '../supabase/functions/auth-sms/index';
import { handler as filesHandler } from '../supabase/functions/files/index';
import { handler as automationHandler } from '../supabase/functions/automation/index';
const secret = Buffer.from('synthetic-hook-secret-for-local-tests').toString('base64');
const env = (extra: Record<string, string> = {}) => ({
  get: (key: string) =>
    (
      ({
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_ANON_KEY: 'synthetic-anon',
        SUPABASE_SERVICE_ROLE_KEY: 'synthetic-service',
        SITE_URL: 'http://localhost:5173',
        ALLOWED_ORIGINS: 'http://localhost:5173',
        AUTH_EMAIL_HOOK_SECRET: secret,
        AUTH_SMS_HOOK_SECRET: secret,
        JOB_SECRET: 'synthetic-job',
        RESEND_API_KEY: 'synthetic-mail',
        MAIL_FROM: 'test@example.invalid',
        ...extra,
      }) as Record<string, string>
    )[key],
});
function signed(body: object) {
  const value = JSON.stringify(body),
    id = 'synthetic-webhook',
    now = new Date(),
    timestamp = String(Math.floor(now.valueOf() / 1000));
  return new Request('http://localhost/hook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': timestamp,
      'webhook-signature': new Webhook(secret).sign(id, now, value),
    },
    body: value,
  });
}
afterEach(() => vi.unstubAllGlobals());
test('actual email Hook entry verifies signature, uses trusted redirect and never returns token', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"id":"synthetic"}'));
  vi.stubGlobal('fetch', fetcher);
  const response = await emailHandler(
    signed({
      user: { email: 'member@example.invalid' },
      email_data: { token_hash: 'synthetic-token', email_action_type: 'signup', redirect_to: 'https://evil.invalid' },
    }),
    env(),
  );
  expect(response.status).toBe(200);
  expect(await response.text()).not.toContain('synthetic-token');
  const mail = String(fetcher.mock.calls[0][1]?.body);
  expect(mail).toContain('http://localhost:5173/auth/confirm');
  expect(mail).not.toContain('evil.invalid');
});
test('invalid Hook signature cannot send email', async () => {
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetcher);
  const response = await emailHandler(new Request('http://localhost/hook', { method: 'POST', body: '{}' }), env());
  expect(response.status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});
test('SMS Hook without enabled provider never acknowledges OTP delivery', async () => {
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetcher);
  const response = await smsHandler(signed({ user: { phone: '+821012345678' }, sms: { otp: '123456' } }), env());
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain('123456');
  expect(fetcher).not.toHaveBeenCalled();
});
test('files and automation entry points deny missing authentication before any network', async () => {
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetcher);
  const files = await filesHandler(
    new Request('http://localhost/files', { method: 'POST', headers: { Origin: 'http://localhost:5173' }, body: 'test' }),
    env(),
  );
  expect(files.status).toBe(401);
  const job = await automationHandler(new Request('http://localhost/automation', { method: 'POST', body: '{}' }), env());
  expect(job.status).toBe(401);
  expect(fetcher).not.toHaveBeenCalled();
});
test('SMS phone-change hook targets signed sms.phone/new_phone and accepts canonical GoTrue number', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"MEM CNT":1}'));
  vi.stubGlobal('fetch', fetcher);
  const response = await smsHandler(
    signed({ user: { phone: '', new_phone: '15555550102' }, sms: { phone: '15555550102', otp: '123456' } }),
    env({ SMS_ENABLED: 'true', SMS_PROVIDER: 'tason', TASON_ID: 'synthetic', TASON_API_KEY: 'synthetic', TASON_SENDER: 'synthetic' }),
  );
  expect(response.status).toBe(200);
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body)).data[0].user_email).toBe('+15555550102');
  expect(await response.text()).not.toContain('123456');
});
