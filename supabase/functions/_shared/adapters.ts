export type Environment = { get: (key: string) => string | undefined };
export function required(env: Environment, key: string) {
  const value = env.get(key);
  if (!value) throw new Error(`NOT_CONFIGURED:${key}`);
  return value;
}
export function siteUrl(env: Environment) {
  const url = new URL(required(env, 'SITE_URL'));
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('SITE_URL');
  return url.origin;
}
export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
export async function sendEmail(env: Environment, input: { to: string; subject: string; text: string; key: string }, fetcher: typeof fetch = fetch) {
  const response = await fetcher('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${required(env, 'RESEND_API_KEY')}`, 'Content-Type': 'application/json', 'Idempotency-Key': input.key },
    body: JSON.stringify({ from: required(env, 'MAIL_FROM'), to: [input.to], subject: input.subject, text: input.text }),
  });
  if (!response.ok) throw new Error(`EMAIL_HTTP:${response.status}`);
}
export async function sendSms(env: Environment, phone: string, code: string, fetcher: typeof fetch = fetch) {
  if (env.get('SMS_ENABLED') !== 'true' || env.get('SMS_PROVIDER') !== 'tason') throw new Error('SMS_NOT_CONFIGURED');
  phone = phone.startsWith('+') ? phone : '+' + phone;
  if (!/^\+[1-9][0-9]{7,14}$/.test(phone) || !/^\d{6}$/.test(code)) throw new Error('SMS_FORMAT');
  const response = await fetcher('https://api.tason.com/tas-api/send', {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tas_id: required(env, 'TASON_ID'),
      send_type: 'LM',
      auth_key: required(env, 'TASON_API_KEY'),
      data: [
        {
          user_name: 'user',
          user_email: phone,
          map_content: `[NEEDU] 인증번호는 ${code}입니다.`,
          sender: required(env, 'TASON_SENDER'),
          sender_name: 'NEEDU',
          subject: 'NEEDU 인증번호',
        },
      ],
    }),
  });
  if (!response.ok) throw new Error(`SMS_HTTP:${response.status}`);
  const data = (await response.json()) as Record<string, unknown>;
  if (data['MEM CNT'] !== 1) throw new Error('SMS_NOT_ACCEPTED');
}
export type Moderation = { status: 'allow' | 'block' | 'unknown'; reason: string };
export async function moderate(env: Environment, text: string, fetcher: typeof fetch = fetch): Promise<Moderation> {
  const configured = env.get('MODERATION_URL');
  if (!configured) return { status: 'unknown', reason: '검수 공급자가 설정되지 않았습니다' };
  try {
    const url = new URL(configured);
    if (url.protocol !== 'https:') throw new Error('URL');
    const response = await fetcher(url, {
      method: 'POST',
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
      headers: { Authorization: `Bearer ${required(env, 'MODERATION_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language: 'ko' }),
    });
    if (!response.ok) throw new Error('HTTP');
    const data = (await response.json()) as Record<string, unknown>;
    if (!['allow', 'block', 'unknown'].includes(String(data.status))) throw new Error('FORMAT');
    return { status: data.status as Moderation['status'], reason: typeof data.reason === 'string' ? data.reason.slice(0, 200) : '자동 검수 결과' };
  } catch {
    return { status: 'unknown', reason: '자동 검수를 완료하지 못했습니다. 운영자 확인을 기다립니다' };
  }
}
export function validateFile(bytes: Uint8Array, bucket: string) {
  if (!['avatars', 'community'].includes(bucket)) throw new Error('FILE_BUCKET');
  const max = bucket === 'avatars' ? 2097152 : 10485760;
  if (bytes.length < 12 || bytes.length > max) throw new Error('FILE_SIZE');
  let mime = '',
    ext = '';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    mime = 'image/jpeg';
    ext = 'jpg';
  } else if ([137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n)) {
    mime = 'image/png';
    ext = 'png';
  } else if (new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF' && new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP') {
    mime = 'image/webp';
    ext = 'webp';
  } else if (bucket === 'community' && new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-') {
    mime = 'application/pdf';
    ext = 'pdf';
  } else throw new Error('FILE_TYPE');
  return { mime, ext };
}
