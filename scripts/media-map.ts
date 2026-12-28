import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
/** Pure offline URL -> private object references. Never fetches source URLs. */
import { createHash } from 'node:crypto';
import { mappedId, plainHtml, type Plan, type Bundle } from './migration';
export type MediaMapping = { sourceUrl: string; ownerLegacyId: number | string; bucket: 'avatars' | 'community'; path: string };
export function resolveMediaReferences(input: Plan, source: Bundle, mappings: MediaMapping[]): Plan {
  if (createHash('sha256').update(JSON.stringify(source)).digest('hex') !== input.source_checksum) throw Error('SOURCE_CHECKSUM');
  const plan = structuredClone(input);
  const index = new Map<string, MediaMapping>();
  for (const m of mappings) {
    const owner = mappedId('user', m.ownerLegacyId);
    if (
      !plan.auth.some(x => x.id === owner) ||
      !m.path.startsWith(owner + '/') ||
      m.path.split('/').some(x => !x || x === '.' || x === '..') ||
      m.path.includes('\\') ||
      m.path.includes('%')
    )
      throw Error('MEDIA_OWNER_MAPPING');
    const key = m.sourceUrl + ':' + m.ownerLegacyId + ':' + m.bucket;
    if (index.has(key)) throw Error('DUPLICATE_MEDIA_MAPPING');
    index.set(key, m);
  }
  const resolved = new Set<string>();
  for (const user of source.tables.user ?? []) {
    if (!user.profile_image) continue;
    const m = index.get(String(user.profile_image) + ':' + user.id + ':avatars');
    if (!m) continue;
    const profile = plan.tables.profiles.find(x => x.id === mappedId('user', user.id));
    if (!profile) throw Error('PROFILE_MAPPING');
    profile.avatar_path = m.path;
    resolved.add('user:' + user.id + ':AVATAR_URL_MAPPING_REQUIRED');
  }
  for (const entity of ['community_post', 'notice'])
    for (const row of source.tables[entity] ?? []) {
      const images = plainHtml(row.content).images;
      if (!images.length) continue;
      const files = images.map(url => index.get(url + ':' + row.user_id + ':community'));
      if (files.some(x => !x)) continue;
      const post = plan.tables.posts.find(x => x.id === mappedId(entity, row.id));
      if (!post || post.author_id !== mappedId('user', row.user_id)) throw Error('POST_MEDIA_OWNER');
      post.attachments = [...new Set(files.map(x => x!.path))];
      resolved.add(entity + ':' + row.id + ':IMAGE_MAPPING_REQUIRED');
    }
  plan.issues = plan.issues.filter(i => !resolved.has(i.entity + ':' + i.id + ':' + i.code));
  return plan;
}

async function main() {
  const args = process.argv.slice(2);
  const path = (flag: string) => {
    const index = args.indexOf(flag);
    if (index < 0 || !args[index + 1] || args[index + 1].startsWith('--')) throw Error('ARGUMENTS');
    return args[index + 1];
  };
  const read = async (flag: string) => JSON.parse(await readFile(path(flag), 'utf8'));
  const output = resolveMediaReferences(await read('--input'), await read('--source'), await read('--mapping'));
  await writeFile(path('--out'), JSON.stringify(output, null, 2), { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ offline: true, unresolved: output.issues.length, sourceChecksum: output.source_checksum }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch(() => {
    console.error('오프라인 파일 매핑 실패: 원본·소유자·경로와 새 출력 파일을 확인해 주세요.');
    process.exitCode = 1;
  });
