import { Webhook } from 'standardwebhooks';
import { required, sendEmail, siteUrl, type Environment } from '../_shared/adapters.ts';
import { limitedBody, response, failure } from '../_shared/http.ts';
export async function handler(request: Request, env: Environment) {
  try {
    if (request.method !== 'POST') return response({ error: 'METHOD' }, 405);
    const payload = new TextDecoder().decode(await limitedBody(request, 32768));
    const hook = new Webhook(
      required(env, 'AUTH_EMAIL_HOOK_SECRET')
        .replace(/^v1,whsec_/, '')
        .replace(/^whsec_/, ''),
    );
    const event = hook.verify(payload, Object.fromEntries(request.headers)) as {
      user: { email: string };
      email_data: { token_hash: string; email_action_type: string };
    };
    const type = event.email_data.email_action_type;
    if (!['signup', 'recovery', 'invite', 'magiclink', 'email_change', 'reauthentication'].includes(type)) throw new Error('HOOK_ACTION');
    const url = new URL('/auth/confirm', siteUrl(env));
    url.searchParams.set('token_hash', event.email_data.token_hash);
    url.searchParams.set('type', type);
    await sendEmail(env, {
      to: event.user.email,
      subject: type === 'recovery' ? 'NEEDU 비밀번호 재설정' : 'NEEDU 본인 확인',
      text: `요청한 본인 확인을 아래 주소에서 완료해 주세요. 요청한 적이 없다면 무시해 주세요.\n${url.href}`,
      key: request.headers.get('webhook-id') ?? crypto.randomUUID(),
    });
    return response({});
  } catch (error) {
    return failure(error);
  }
}
if (typeof Deno !== 'undefined') Deno.serve(request => handler(request, Deno.env));
