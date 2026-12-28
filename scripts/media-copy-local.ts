import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { assertLocal } from './import-local';
import { verifyMedia, type MediaEntry } from './media';
async function main() {
  const args = process.argv.slice(2);
  if (!args.includes('--root') || !args.includes('--manifest')) throw new Error('ARGUMENTS');
  const root = args[args.indexOf('--root') + 1];
  const entries = JSON.parse(await readFile(args[args.indexOf('--manifest') + 1], 'utf8')) as MediaEntry[];
  const summary = await verifyMedia(root, entries);
  if (!args.includes('--apply')) {
    console.log(JSON.stringify({ ...summary, dryRun: true }));
    return;
  }
  const url = process.env.LOCAL_SUPABASE_URL,
    key = process.env.LOCAL_SUPABASE_SERVICE_KEY;
  if (!url || !key) throw new Error('LOCAL_CONFIG');
  assertLocal(url);
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  let copied = 0,
    alreadyVerified = 0;
  for (const item of entries) {
    const bucket = client.storage.from(item.targetBucket);
    const existing = await bucket.download(item.targetPath);
    if (existing.data) {
      const bytes = new Uint8Array(await existing.data.arrayBuffer());
      if (createHash('sha256').update(bytes).digest('hex') !== item.sha256) throw new Error('DESTINATION_MISMATCH');
      alreadyVerified++;
    } else {
      if (!['404', '400'].includes(String((existing.error as { statusCode?: string } | null)?.statusCode))) throw new Error('DESTINATION_CHECK');
      const data = await readFile(resolve(root, item.key));
      if (data.length !== item.bytes || createHash('sha256').update(data).digest('hex') !== item.sha256) throw new Error('SOURCE_CHANGED');
      const { error } = await bucket.upload(item.targetPath, data, { upsert: false, contentType: item.contentType });
      if (error) throw new Error('UPLOAD');
      copied++;
    }
    const registered = await client.rpc('service_register_asset', {
      p_bucket: item.targetBucket,
      p_path: item.targetPath,
      p_user: item.targetPath.split('/')[0],
      p_bytes: item.bytes,
    });
    if (registered.error) throw new Error('ASSET_REGISTER');
  }
  console.log(JSON.stringify({ copied, alreadyVerified, localOnly: true }));
}
main().catch(() => {
  console.error('로컬 파일 이관 실패: manifest·대상 객체·버킷 제한·소유자 매핑을 확인해 주세요. 기존 객체는 덮어쓰지 않습니다.');
  process.exitCode = 1;
});
