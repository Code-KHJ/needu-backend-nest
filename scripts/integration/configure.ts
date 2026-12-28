/** Installs test interception ONLY in the isolated, marked copy, never in deployable function source. */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { context } from './context';
const { workdir } = await context();
let config = await readFile(join(workdir, 'supabase/config.toml'), 'utf8');
config = config.replace('[inbucket]', '[local_smtp]').replace(/\[auth\.sms\]\s*(?:enable_signup|enabled) = false/, '[auth.sms]\nenabled = true');
if (!config.includes('[auth.hook.send_sms]'))
  config +=
    '\n[auth.hook.send_sms]\nenabled = true\nuri = "http://127.0.0.1:54321/functions/v1/auth-sms"\nsecrets = "v1,whsec_c3ludGhldGljLWhvb2stc2VjcmV0LWZvci10ZXN0cw=="\n';
if (!config.includes('http://127.0.0.1:4175/auth/callback'))
  config = config.replace(
    'additional_redirect_urls = [',
    'additional_redirect_urls = ["http://127.0.0.1:4175/auth/callback", "http://127.0.0.1:4175/auth/confirm", "http://127.0.0.1:4175/auth/recovery", "http://127.0.0.1:4175/reset/password", ',
  );
await writeFile(join(workdir, 'supabase/config.toml'), config);
const functions = join(workdir, 'supabase/functions');
await writeFile(
  join(functions, '.env'),
  `SITE_URL=http://127.0.0.1:4175\nALLOWED_ORIGINS=http://127.0.0.1:4175,http://127.0.0.1:5173\nJOB_SECRET=synthetic-local-job-secret\nRESEND_API_KEY=synthetic-not-a-real-key\nMAIL_FROM=NEEDU <noreply@example.invalid>\nAUTH_EMAIL_HOOK_SECRET=v1,whsec_c3ludGhldGljLWhvb2stc2VjcmV0LWZvci10ZXN0cw==\nAUTH_SMS_HOOK_SECRET=v1,whsec_c3ludGhldGljLWhvb2stc2VjcmV0LWZvci10ZXN0cw==\nSMS_ENABLED=true\nSMS_PROVIDER=tason\nTASON_ID=synthetic\nTASON_API_KEY=synthetic\nTASON_SENDER=synthetic\nCAPTCHA_SECRET=synthetic\nMODERATION_URL=https://moderation.example.invalid/check\nMODERATION_KEY=synthetic\n`,
  { mode: 0o600 },
);
await writeFile(
  join(functions, '_shared/fixture-intercept.ts'),
  `// Synthetic copy ONLY. No traffic to upstream hosts is allowed.\nconst actualFetch = globalThis.fetch.bind(globalThis);\nconst upstream = new Set(['www.bokji.net','proposal.chest.or.kr','www.wooyang.org','api.resend.com','api.tason.com','challenges.cloudflare.com','moderation.example.invalid']);\nglobalThis.fetch = async (input, init) => {\n const request = new Request(input, init); const url = new URL(request.url);\n if (['127.0.0.1','localhost','[::1]'].includes(url.hostname)) return actualFetch(request);\n if (!upstream.has(url.hostname)) throw new Error('SYNTHETIC_EGRESS_DENIED');\n const target = new URL('/upstream','http://127.0.0.1:4199'); target.searchParams.set('url',url.href);\n return actualFetch(target, {method:request.method,headers:request.headers,body:['GET','HEAD'].includes(request.method)?undefined:await request.arrayBuffer(),signal:request.signal});\n};\n`,
);
for (const name of ['automation', 'files', 'auth-email', 'auth-sms', 'subscription']) {
  const path = join(functions, name, 'index.ts');
  let text = await readFile(path, 'utf8');
  if (!text.startsWith('import "../_shared/fixture-intercept.ts";')) await writeFile(path, 'import "../_shared/fixture-intercept.ts";\n' + text);
}
console.log(JSON.stringify({ syntheticCopyConfigured: true, productionFunctionSourceModified: false, outboundRequests: 'loopback fixture only' }));
