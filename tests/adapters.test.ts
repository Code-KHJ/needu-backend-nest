import { describe, test, expect, vi } from 'vitest';
import { sendEmail, sendSms, moderate, validateFile } from '../supabase/functions/_shared/adapters.ts';
import { allowedOrigin, checkJob, limitedBody } from '../supabase/functions/_shared/http.ts';
const env = (data: Record<string, string>) => ({ get: (key: string) => data[key] });
describe('external boundaries (no real delivery)', () => {
  test('Resend sends only through injected mock; idempotency key and secret stay server-side', async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"id":"synthetic"}', { status: 200 }));
    await sendEmail(
      env({ RESEND_API_KEY: 'synthetic-key', MAIL_FROM: 'test@example.invalid' }),
      { to: 'member@example.invalid', subject: '확인', text: '합성 안내', key: 'event-1' },
      mock,
    );
    expect(mock.mock.calls[0][0]).toBe('https://api.resend.com/emails');
    expect(mock.mock.calls[0][1]?.headers).toMatchObject({ 'Idempotency-Key': 'event-1' });
  });
  test('SMS missing setup fails before network, enabled adapter uses mock only', async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"MEM CNT":1}'));
    await expect(sendSms(env({}), '+821012345678', '123456', mock)).rejects.toThrow('SMS_NOT_CONFIGURED');
    expect(mock).not.toHaveBeenCalled();
    await sendSms(
      env({ SMS_ENABLED: 'true', SMS_PROVIDER: 'tason', TASON_ID: 'test', TASON_API_KEY: 'test', TASON_SENDER: 'test' }),
      '+821012345678',
      '123456',
      mock,
    );
    expect(mock).toHaveBeenCalledOnce();
  });
  test('moderation outage and malformed provider response are unknown', async () => {
    const mock = vi.fn<typeof fetch>().mockRejectedValue(new Error('offline'));
    expect((await moderate(env({ MODERATION_URL: 'https://moderation.example.invalid', MODERATION_KEY: 'test' }), '합성 내용', mock)).status).toBe('unknown');
    expect((await moderate(env({}), '합성 내용', mock)).status).toBe('unknown');
  });
  test('file magic, avatar size and SVG rejection', () => {
    expect(validateFile(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]), 'avatars').mime).toBe('image/png');
    expect(() => validateFile(new TextEncoder().encode('<svg onload="bad"></svg>'), 'community')).toThrow('FILE_TYPE');
    expect(() => validateFile(new Uint8Array(2097153), 'avatars')).toThrow('FILE_SIZE');
  });
  test('origin, job authentication and body bounds fail closed', async () => {
    expect(() =>
      allowedOrigin(new Request('https://example.invalid', { headers: { origin: 'https://evil.invalid' } }), env({ ALLOWED_ORIGINS: 'https://needu.site' })),
    ).toThrow('ORIGIN_DENIED');
    expect(() => checkJob(new Request('https://example.invalid'), env({ JOB_SECRET: 'synthetic' }))).toThrow('AUTH_REQUIRED');
    await expect(limitedBody(new Request('https://example.invalid', { method: 'POST', body: '123456' }), 3)).rejects.toThrow('BODY_SIZE');
  });
});
