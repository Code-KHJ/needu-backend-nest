import { required, siteUrl, type Environment } from '../_shared/adapters.ts';
import { allowedOrigin, clients, failure, jsonBody, response } from '../_shared/http.ts';
const hash = async (value: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
    .map(x => x.toString(16).padStart(2, '0'))
    .join('');
export async function handler(request: Request, env: Environment) {
  let origin: string | undefined;
  try {
    origin = allowedOrigin(request, env);
    if (request.method === 'OPTIONS') return response({}, 200, origin);
    if (request.method !== 'POST') return response({ error: 'METHOD' }, 405, origin);
    const body = await jsonBody(request);
    const { service } = clients(env);
    if (body.action === 'confirm' || body.action === 'unsubscribe') {
      if (typeof body.token !== 'string' || body.token.length < 32 || body.token.length > 200) throw new Error('TOKEN');
      const { data, error } = await service.rpc('service_subscription_confirm', {
        p_hash: await hash(body.token),
        p_unsubscribe: body.action === 'unsubscribe',
      });
      if (error || !data) throw new Error('TOKEN');
      return response({ ok: true }, 200, origin);
    }
    if (body.action !== 'subscribe' || typeof body.email !== 'string' || typeof body.captcha !== 'string') throw new Error('FORMAT');
    const captcha = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      signal: AbortSignal.timeout(5000),
      body: new URLSearchParams({ secret: required(env, 'CAPTCHA_SECRET'), response: body.captcha }),
    });
    const verified = (await captcha.json()) as { success: boolean };
    if (!verified.success) throw new Error('CAPTCHA');
    const token = crypto.randomUUID() + crypto.randomUUID();
    const url = new URL('/subscribe', siteUrl(env));
    url.searchParams.set('token', token);
    const { error } = await service.rpc('service_subscribe', { p_email: body.email, p_hash: await hash(token), p_url: url.href });
    if (error) throw new Error('SUBSCRIPTION');
    return response({ message: '확인 메일을 보낼 예정입니다. 받은 메일에서 구독을 완료해 주세요.' }, 200, origin);
  } catch (error) {
    return failure(error, origin);
  }
}
if (typeof Deno !== 'undefined') Deno.serve(request => handler(request, Deno.env));
