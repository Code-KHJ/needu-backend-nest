import { type Environment, validateFile } from '../_shared/adapters.ts';
import { allowedOrigin, authenticated, failure, limitedBody, response } from '../_shared/http.ts';
export async function handler(request: Request, env: Environment) {
  let origin: string | undefined;
  try {
    origin = allowedOrigin(request, env);
    if (request.method === 'OPTIONS') return response({}, 200, origin);
    if (request.method !== 'POST') return response({ error: 'METHOD' }, 405, origin);
    const { member, service, user } = await authenticated(env, request);
    const access = await user.rpc('upload_access');
    if (access.error) throw new Error('AUTH_REQUIRED');
    const bytes = await limitedBody(request, 12 * 1024 * 1024);
    const form = await new Response(bytes, { headers: { 'Content-Type': request.headers.get('Content-Type') ?? '' } }).formData();
    const file = form.get('file');
    const bucket = String(form.get('bucket'));
    if (!(file instanceof File)) throw new Error('FILE_REQUIRED');
    const content = new Uint8Array(await file.arrayBuffer());
    const { mime, ext } = validateFile(content, bucket);
    const path = `${member.id}/${crypto.randomUUID()}.${ext}`;
    const { error } = await service.storage.from(bucket).upload(path, content, { contentType: mime, upsert: false });
    if (error) throw new Error('FILE_UPLOAD');
    const registered = await service.rpc('service_register_asset', { p_bucket: bucket, p_path: path, p_user: member.id, p_bytes: content.length });
    if (registered.error) {
      await service.storage.from(bucket).remove([path]);
      throw new Error('FILE_QUOTA');
    }
    return response({ path, bucket }, 201, origin);
  } catch (error) {
    return failure(error, origin);
  }
}
if (typeof Deno !== 'undefined') Deno.serve(request => handler(request, Deno.env));
