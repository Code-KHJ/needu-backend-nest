import { createClient } from '@supabase/supabase-js';
import { required, type Environment } from './adapters.ts';
export function response(data: unknown, status = 200, origin?: string) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json;charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(origin
        ? {
            'Access-Control-Allow-Origin': origin,
            Vary: 'Origin',
            'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info',
            'Access-Control-Allow-Methods': 'POST,OPTIONS',
          }
        : {}),
    },
  });
}
export function allowedOrigin(request: Request, env: Environment) {
  const origin = request.headers.get('origin');
  if (!origin) return undefined;
  const allowed = required(env, 'ALLOWED_ORIGINS')
    .split(',')
    .map(x => x.trim());
  if (!allowed.includes(origin)) throw new Error('ORIGIN_DENIED');
  return origin;
}
export function clients(env: Environment, request?: Request) {
  const url = required(env, 'SUPABASE_URL');
  const key = required(env, 'SUPABASE_ANON_KEY');
  const service = createClient(url, required(env, 'SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  const user = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: request?.headers.get('Authorization') ?? '' } },
  });
  return { service, user };
}
export async function authenticated(env: Environment, request: Request) {
  const { user, service } = clients(env, request);
  const token = request.headers.get('Authorization')?.replace(/^Bearer /, '');
  if (!token) throw new Error('AUTH_REQUIRED');
  const { data, error } = await user.auth.getUser(token);
  if (error || !data.user) throw new Error('AUTH_REQUIRED');
  return { service, user, member: data.user };
}
export function checkJob(request: Request, env: Environment) {
  if (request.headers.get('Authorization') !== `Bearer ${required(env, 'JOB_SECRET')}`) throw new Error('AUTH_REQUIRED');
}
export async function jsonBody(request: Request) {
  const text = await limitedBody(request, 32768);
  return JSON.parse(new TextDecoder().decode(text)) as Record<string, unknown>;
}
export async function limitedBody(request: Request, max: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('BODY_REQUIRED');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) throw new Error('BODY_SIZE');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
export function failure(error: unknown, origin?: string) {
  const message = error instanceof Error ? error.message : '';
  const status = message === 'AUTH_REQUIRED' ? 401 : message === 'ORIGIN_DENIED' ? 403 : message.includes('NOT_CONFIGURED') ? 503 : 400;
  return response(
    {
      error:
        status === 401
          ? '로그인이 필요합니다'
          : status === 403
            ? '허용되지 않은 요청입니다'
            : status === 503
              ? '현재 서비스 설정을 준비 중입니다'
              : '요청을 완료하지 못했습니다. 입력값을 확인하거나 잠시 후 다시 시도해 주세요.',
    },
    status,
    origin,
  );
}
