import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { validateFile } from '../supabase/functions/_shared/adapters';
import { pathToFileURL } from 'node:url';
export type MediaEntry = { key: string; bytes: number; sha256: string; contentType: string; targetBucket: 'avatars' | 'community'; targetPath: string };
export async function verifyMedia(root: string, entries: MediaEntry[]) {
  const base = await realpath(root);
  let total = 0;
  const destinations = new Set<string>();
  for (const entry of entries) {
    if (!['avatars', 'community'].includes(entry.targetBucket)) throw Error('FILE_BUCKET');
    const destination = entry.targetBucket + ':' + entry.targetPath;
    if (destinations.has(destination)) throw Error('DUPLICATE_DESTINATION');
    destinations.add(destination);
    const candidate = resolve(base, entry.key);
    if (!candidate.startsWith(base + sep)) throw new Error('PATH_TRAVERSAL');
    const actual = await realpath(candidate);
    if (!actual.startsWith(base + sep)) throw new Error('SYMLINK_ESCAPE');
    const data = await readFile(actual);
    if (data.length !== entry.bytes || createHash('sha256').update(data).digest('hex') !== entry.sha256) throw new Error('OBJECT_MISMATCH');
    if (validateFile(new Uint8Array(data), entry.targetBucket).mime !== entry.contentType) throw Error('CONTENT_TYPE_MISMATCH');
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//.test(entry.targetPath) ||
      entry.targetPath.split('/').some(x => !x || x === '..' || x === '.') ||
      entry.targetPath.includes('\\')
    )
      throw new Error('OWNER_MAPPING');
    total += data.length;
  }
  return { objects: entries.length, bytes: total, verified: true };
}
async function main() {
  const args = process.argv.slice(2);
  if (!args.includes('--root') || !args.includes('--manifest')) throw new Error('ARGUMENTS');
  console.log(JSON.stringify(await verifyMedia(args[args.indexOf('--root') + 1], JSON.parse(await readFile(args[args.indexOf('--manifest') + 1], 'utf8')))));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch(() => {
    console.error('파일 대조 실패: 개수·크기·체크섬·소유자 매핑·경로를 확인해 주세요.');
    process.exitCode = 1;
  });
