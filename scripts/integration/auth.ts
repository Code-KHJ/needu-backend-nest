import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { context } from './context';
const { env, root } = await context(true);
const password = 'Synthetic-auth-rehearsal-123!';
const tag = randomUUID().slice(0, 8);
const client = createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const service = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const signup = await client.auth.signUp({ email: `mail-${tag}@example.invalid`, password });
assert.ifError(signup.error);
assert.equal(signup.data.session, null);
let email: any;
for (let n = 0; n < 15; n++) {
  const list = await (await fetch(env.MAILPIT_URL + '/api/v1/messages')).json();
  const hit = list.messages?.find((m: any) => m.To?.some((t: any) => t.Address === `mail-${tag}@example.invalid`));
  if (hit) {
    email = await (await fetch(env.MAILPIT_URL + '/api/v1/message/' + hit.ID)).json();
    break;
  }
  await new Promise(r => setTimeout(r, 300));
}
assert.ok(email, 'Local Mailpit received signup mail');
const body = String(email.Text ?? email.HTML).replace(/&amp;/g, '&');
const link = body.match(/https?:\/\/[^\s"<>]+/g)?.find(x => x.includes('/auth/v1/verify'));
assert.ok(link);
const url = new URL(link);
assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
const verified = await client.auth.verifyOtp({ token_hash: url.searchParams.get('token')!, type: 'signup' });
assert.ifError(verified.error);
assert.ok(verified.data.session);
console.log('PASS real GoTrue signup -> local SMTP/Mailpit -> server email verification');
const phone = '+1555' + String(1000000 + Math.floor(Math.random() * 8999999));
const changed = await client.auth.updateUser({ phone });
if (changed.error) throw Error('SMS_LOCAL_FLOW: ' + changed.error.message);
const events = await (await fetch('http://127.0.0.1:4199/events')).json();
const sms = events.filter((x: any) => x.host === 'api.tason.com').at(-1);
assert.ok(sms, 'Signed Auth SMS hook reached loopback transport');
const otp = sms.body.data[0].map_content.match(/[0-9]{6}/)?.[0];
assert.ok(otp);
assert.equal(JSON.stringify(changed.data).includes(otp), false);
const confirmed = await client.auth.verifyOtp({ phone, token: otp, type: 'phone_change' });
assert.ifError(confirmed.error);
const me = await client.rpc('read', { p_resource: 'me', p_params: {} });
assert.equal(me.data.phone_verified, true);
console.log('PASS real GoTrue phone change -> signed Edge hook -> fake transport -> server OTP verification (not returned to client)');

await writeFile(
  join(root, 'auth-result.json'),
  JSON.stringify({ passed: 2, realGoTrue: true, mail: 'local Mailpit', sms: 'signed Edge Hook with loopback transport', actualExternalDeliveries: 0 }),
  { mode: 0o600 },
);
