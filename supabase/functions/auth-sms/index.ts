import { Webhook } from 'standardwebhooks';
import { required, sendSms, type Environment } from '../_shared/adapters.ts';
import { limitedBody, response, failure } from '../_shared/http.ts';
export async function handler(request: Request, env: Environment) {
  try {
    if (request.method !== 'POST') return response({ error: 'METHOD' }, 405);
    const payload = new TextDecoder().decode(await limitedBody(request, 32768));
    const hook = new Webhook(
      required(env, 'AUTH_SMS_HOOK_SECRET')
        .replace(/^v1,whsec_/, '')
        .replace(/^whsec_/, ''),
    );
    const event = hook.verify(payload, Object.fromEntries(request.headers)) as {
      user: { phone?: string; phone_change?: string; new_phone?: string };
      sms: { otp: string; phone?: string };
    };
    await sendSms(env, event.sms.phone || event.user.new_phone || event.user.phone_change || event.user.phone || '', event.sms.otp);
    return response({});
  } catch (error) {
    return failure(error);
  }
}
if (typeof Deno !== 'undefined') Deno.serve(request => handler(request, Deno.env));
