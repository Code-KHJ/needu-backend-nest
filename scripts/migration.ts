import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { v5 as uuidv5 } from 'uuid';
import { parseDocument } from 'htmlparser2';
import { selectAll } from 'css-select';
import { textContent, removeElement } from 'domutils';
import { Text, type AnyNode, type Element } from 'domhandler';
type Row = Record<string, unknown>;
export type Bundle = { database: string; tables: Record<string, Row[]> };
export type Plan = {
  version: 1;
  source_database: string;
  source_checksum: string;
  auth: Row[];
  tables: Record<string, Row[]>;
  issues: { entity: string; id: string; code: string }[];
  admin_candidates: string[];
  archive_tables: string[];
};
const namespace = 'a15d9a3d-e3df-4daf-8249-b2e45772d319';
export const mappedId = (entity: string, id: unknown) => uuidv5(`${entity}:${String(id)}`, namespace);
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const truth = (v: unknown) => v === true || v === 1 || v === '1';
function dateOnly(value: unknown) {
  if (value === null || value === undefined || value === '') return null;
  const s = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || s.startsWith('0000') || new Date(s).toISOString().slice(0, 10) !== s) throw new Error('DATE');
  return s;
}
function timestamp(value: unknown) {
  if (!value) return undefined;
  const s = String(value).replace(' ', 'T');
  const time = new Date(/[Zz]|[+-]\d\d:?\d\d$/.test(s) ? s : s + '+09:00');
  if (Number.isNaN(time.valueOf())) throw new Error('DATETIME');
  return time.toISOString();
}
export function plainHtml(html: unknown) {
  const doc = parseDocument(
    String(html ?? '')
      .replace(/<br\s*\/?\s*>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6])>/gi, '\n'),
  );
  for (const node of selectAll<AnyNode, Element>('script,style,iframe,object', doc)) removeElement(node);
  for (const a of selectAll<AnyNode, Element>('a', doc)) {
    const label = textContent(a);
    a.children = [new Text(label + (/^https:\/\//.test(a.attribs.href ?? '') ? ` (${a.attribs.href})` : ''))];
  }
  return {
    text: textContent(doc).trim(),
    images: selectAll<AnyNode, Element>('img', doc)
      .map(x => x.attribs.src)
      .filter(Boolean),
  };
}
export function createPlan(bundle: Bundle): Plan {
  if (bundle.database !== 'needu_renewal') throw new Error('SOURCE_DATABASE: 운영 대상은 needu_renewal입니다. 과거/테스트 DB는 별도 승인·검토가 필요합니다.');
  const tables = bundle.tables;
  const rows = (name: string) => tables[name] ?? [];
  const issues: Plan['issues'] = [];
  const out: Plan = {
    version: 1,
    source_database: bundle.database,
    source_checksum: hash(bundle),
    auth: [],
    tables: {
      profiles: [],
      member_private: [],
      institutions: [],
      reviews: [],
      careers: [],
      posts: [],
      comments: [],
      likes: [],
      points: [],
      reports: [],
      subscriptions: [],
      import_records: [],
    },
    issues,
    admin_candidates: [],
    archive_tables: ['activity_type', 'career_type', 'blind_type', 'review_hashtag', 'community_topic', 'community_type'],
  };
  const known = new Set([
    'user',
    'corp',
    'review_posts',
    'review_posts_training',
    'user_career',
    'review_like',
    'review_training_like',
    'community_post',
    'community_topic',
    'community_type',
    'community_comment',
    'community_post_like',
    'community_comment_like',
    'community_comment_accepted',
    'community_weekly_best',
    'activity_log',
    'activity_type',
    'career_type',
    'blind_type',
    'review_hashtag',
    'report',
    'subscribe',
    'notice',
    'notice_like',
    'notice_comment',
    'notice_comment_like',
  ]);
  for (const name of Object.keys(tables)) if (!known.has(name)) issues.push({ entity: name, id: '*', code: 'UNMAPPED_TABLE_PRESERVE_ENCRYPTED_ARCHIVE' });
  const userByEmail = new Map(rows('user').map(r => [String(r.user_id).trim().toLowerCase(), mappedId('user', r.id)]));
  const userById = new Map(rows('user').map(r => [String(r.id), mappedId('user', r.id)]));
  const corpByName = new Map(rows('corp').map(r => [String(r.corp_name), r.id]));
  const tagMap = new Map(rows('review_hashtag').map(r => [String(r.id), String(r.hashtag ?? r.content ?? r.name ?? r.id)]));
  const tagList = (raw: unknown) => {
    const list = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(list) ? list.map(x => tagMap.get(String(x)) ?? String(x)) : [];
  };
  const issue = (entity: string, row: Row, code: string) => issues.push({ entity, id: String(row.id ?? '?'), code });
  const put = (table: string, row: Row) => out.tables[table].push(Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined)));
  const each = (entity: string, fn: (r: Row) => void) => {
    for (const row of rows(entity)) {
      try {
        fn(row);
        put('import_records', {
          entity,
          legacy_id: String(row.id),
          new_id: entity === 'corp' ? String(row.id) : mappedId(entity === 'user' ? 'user' : entity, row.id),
          checksum: hash(row),
        });
      } catch (e) {
        issue(entity, row, e instanceof Error ? e.message : 'INVALID_ROW');
      }
    }
  };
  each('user', r => {
    const id = userById.get(String(r.id))!;
    const email = String(r.user_id).trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('EMAIL');
    const password = String(r.password ?? '');
    if (password && !/^\$2[aby]\$\d{2}\$/.test(password)) throw new Error('PASSWORD_HASH_FORMAT');
    out.auth.push({ id, email, ...(password ? { password_hash: password } : {}), email_confirm: false });
    put('profiles', {
      id,
      legacy_id: r.id,
      nickname: String(r.nickname),
      avatar_path: null,
      contributor: Number(r.authority) >= 1,
      policy_accepted: false,
      policy_version: 'legacy-reconfirmation-required',
      created_at: timestamp(r.created_date),
    });
    put('member_private', { user_id: id, marketing_email: false, marketing_sms: false, comment_notifications: true });
    if (Number(r.authority) === 100) out.admin_candidates.push(id);
    if (r.profile_image) issue('user', r, 'AVATAR_URL_MAPPING_REQUIRED');
    if (r.phonenumber) issue('user', r, 'PHONE_REVERIFY_REQUIRED');
  });
  each('corp', r => put('institutions', { id: r.id, name: r.corp_name, city: r.city ?? '', district: r.gugun ?? '', tags: tagList(r.hashtag) }));
  for (const [entity, kind, keys] of [
    ['review_posts', 'working', ['growth', 'leadership', 'reward', 'worth', 'culture', 'worklife']],
    ['review_posts_training', 'training', ['growth', 'worth', 'recommend', 'supervisor']],
  ] as const) {
    each(entity, r => {
      const id = mappedId(entity, r.id),
        author = userByEmail.get(String(r.user_id).toLowerCase()),
        institution = corpByName.get(String(r.corp_name));
      if (!author || !institution) throw new Error('REVIEW_FOREIGN_KEY');
      const ratings = Object.fromEntries(keys.map(k => [k, Number(r[k + '_score'])]));
      if (Object.values(ratings).some(v => !Number.isFinite(v) || v < 1 || v > 5)) throw new Error('RATING_RANGE');
      const career = rows('user_career').find(c => String(c.review_no) === String(r.id));
      const details =
        kind === 'working'
          ? { start_date: dateOnly(career?.first_date), end_date: dateOnly(career?.last_date), role: String(career?.type ?? '') }
          : { year: r.year, season: r.season, cost: Number(r.cost), number_of_participants: Number(r.number_of_participants), duration: Number(r.duration) };
      put('reviews', {
        id,
        legacy_id: r.id,
        kind,
        institution_id: institution,
        author_id: author,
        ratings,
        score: Math.round((Object.values(ratings).reduce((a, b) => a + b, 0) / keys.length) * 10) / 10,
        summary: r.highlight,
        pros: plainHtml(r.pros).text,
        cons: plainHtml(r.cons).text,
        tags: kind === 'working' ? tagList(r.hashtag) : [],
        details,
        status: truth(r.is_del) ? 'deleted' : Number(r.blind ?? 1) > 1 ? 'blocked' : 'published',
        moderation_reason: '기존 게시 상태 이전·별도 개인정보 점검 필요',
        created_at: timestamp(r.created_date),
        updated_at: timestamp(r.modified_date ?? r.created_date),
      });
    });
  }
  each('user_career', r => {
    const user = userByEmail.get(String(r.user_id).toLowerCase()),
      institution = corpByName.get(String(r.corp_name));
    if (!user || !institution) throw new Error('CAREER_FOREIGN_KEY');
    if (truth(r.is_del)) return;
    put('careers', {
      id: mappedId('user_career', r.id),
      user_id: user,
      institution_id: institution,
      review_id: r.review_no ? mappedId('review_posts', r.review_no) : null,
      start_date: dateOnly(r.first_date),
      end_date: dateOnly(r.last_date),
      role: String(r.type),
    });
  });
  for (const entity of ['community_post', 'notice'])
    each(entity, r => {
      const topic = rows('community_topic').find(x => String(x.id) === String(r.topic_id));
      const author = userById.get(String(r.user_id));
      if (r.user_id != null && !author) throw Error('POST_AUTHOR_MAPPING_REVIEW_REQUIRED');
      const content = plainHtml(r.content);
      if (content.images.length) issue(entity, r, 'IMAGE_MAPPING_REQUIRED');
      if (!content.text) throw new Error('EMPTY_TEXT_AFTER_HTML_CONVERSION');
      put('posts', {
        id: mappedId(entity, r.id),
        legacy_id: r.id,
        legacy_entity: entity,
        author_id: author ?? null,
        category: entity === 'notice' ? 'notice' : Number(topic?.type_id) === 2 ? 'question' : 'free',
        topic: String(topic?.topic ?? ''),
        title: r.title,
        body: content.text,
        attachments: [],
        featured: rows('community_weekly_best').some(w => String(w.post_id) === String(r.id) && !truth(w.is_del)),
        status: truth(r.is_del) ? 'deleted' : Number(r.blind ?? 1) > 1 ? 'blocked' : entity === 'notice' && !truth(r.is_show) ? 'pending' : 'published',
        moderation_reason: '기존 게시 상태 이전·별도 개인정보 점검 필요',
        created_at: timestamp(r.created_at),
        updated_at: timestamp(r.updated_at ?? r.created_at),
      });
    });
  for (const entity of ['community_comment', 'notice_comment'])
    each(entity, r => {
      if (r.user_id != null && !userById.has(String(r.user_id))) throw Error('COMMENT_AUTHOR_MAPPING_REVIEW_REQUIRED');
      if (plainHtml(r.content).images.length) issue(entity, r, 'COMMENT_IMAGE_MAPPING_REVIEW_REQUIRED');
      put('comments', {
        id: mappedId(entity, r.id),
        legacy_id: r.id,
        post_id: mappedId(entity === 'community_comment' ? 'community_post' : 'notice', r.post_id),
        author_id: userById.get(String(r.user_id)) ?? null,
        parent_id: r.parent_id ? mappedId(entity, r.parent_id) : null,
        body: plainHtml(r.content).text,
        status: truth(r.is_del) ? 'deleted' : Number(r.blind ?? 1) > 1 ? 'blocked' : 'published',
        moderation_reason: '기존 상태 이전',
        created_at: timestamp(r.created_at),
        updated_at: timestamp(r.updated_at ?? r.created_at),
      });
    });
  for (const r of rows('community_comment_accepted')) {
    const post = out.tables.posts.find(p => p.id === mappedId('community_post', r.post_id));
    if (post) post.accepted_comment_id = mappedId('community_comment', r.comment_id);
    else issue('community_comment_accepted', r, 'ACCEPTED_POST_MISSING');
  }
  const reactionTables = [
    ['review_like', 'review', 'review_posts', 'review_id'],
    ['review_training_like', 'review', 'review_posts_training', 'review_id'],
    ['community_post_like', 'post', 'community_post', 'post_id'],
    ['community_comment_like', 'comment', 'community_comment', 'comment_id'],
    ['notice_like', 'post', 'notice', 'post_id'],
    ['notice_comment_like', 'comment', 'notice_comment', 'comment_id'],
  ];
  for (const [entity, type, target, key] of reactionTables)
    each(entity, r => {
      const user = userById.get(String(r.user_id));
      if (!user) throw new Error('REACTION_USER_MISSING');
      put('likes', {
        user_id: user,
        target_type: type,
        target_id: mappedId(target, r[key] ?? r.notice_id),
        reaction: Number(r.type) === 2 ? -1 : 1,
        created_at: timestamp(r.created_at),
      });
    });
  each('activity_log', r => {
    if (truth(r.is_del)) return;
    const user = userById.get(String(r.user_id));
    const type = rows('activity_type').find(t => String(t.id) === String(r.type_id));
    if (!user || !type) throw new Error('POINT_FOREIGN_KEY');
    const reason = String(r.reason ?? '');
    const matched = reason.match(/^(working|training|post|comment)(\d+)$/);
    const pattern: Record<number, RegExp> = { 3: /^(working|training)\d+$/, 4: /^post\d+$/, 5: /^comment\d+$/, 6: /^accepted\d+$/, 7: /^weekly\d+$/ };
    if (pattern[Number(r.type_id)] && !pattern[Number(r.type_id)].test(reason)) issue('activity_log', r, 'POINT_EVENT_MAPPING_REVIEW_REQUIRED');
    let key = `legacy:activity_log:${r.id}`;
    if (matched && [3, 4, 5].includes(Number(r.type_id)))
      key = `${['working', 'training'].includes(matched[1]) ? 'review' : matched[1]}:${mappedId(({ working: 'review_posts', training: 'review_posts_training', post: 'community_post', comment: 'community_comment' } as Record<string, string>)[matched[1]], matched[2])}`;
    else if (Number(r.type_id) === 6 && /^accepted\d+$/.test(reason)) {
      const accepted = rows('community_comment_accepted').find(x => String(x.id) === reason.slice(8));
      if (!accepted) throw new Error('ACCEPTED_POINT_MAPPING');
      key = 'accepted:' + mappedId('community_comment', accepted.comment_id);
    } else if (Number(r.type_id) === 7 && /^weekly\d+$/.test(reason)) {
      const weekly = rows('community_weekly_best').find(x => String(x.id) === reason.slice(6));
      if (!weekly) throw new Error('WEEKLY_POINT_MAPPING');
      key = 'weekly:' + mappedId('community_post', weekly.post_id);
    } else if (Number(r.type_id) === 1) key = 'signup';
    else if (Number(r.type_id) === 8) key = 'profile';
    else if (Number(r.type_id) === 2) key = 'attendance:' + String(r.created_at).slice(0, 10);
    put('points', {
      user_id: user,
      event_key: key,
      amount: Number(type.point),
      reason: String(type.type ?? reason ?? '이전 활동'),
      created_at: timestamp(r.created_at),
    });
  });
  each('subscribe', r =>
    put('subscriptions', {
      id: mappedId('subscribe', r.id),
      email: r.email,
      confirmed_at: null,
      cancelled_at: truth(r.subscribe) ? null : timestamp(r.created_at),
      created_at: timestamp(r.created_at),
    }),
  );
  each('report', r => {
    issue('report', r, 'REPORT_TARGET_MAPPING_REVIEW_REQUIRED');
  });
  // Preserve every source table in the separately encrypted source archive; never silently discard unknown fields/tables.
  const seen = new Set<string>();
  out.tables.likes = out.tables.likes.filter(r => {
    const key = `${r.user_id}:${r.target_type}:${r.target_id}`;
    if (seen.has(key)) {
      issues.push({ entity: 'likes', id: String(r.target_id), code: 'DUPLICATE_REACTION_COLLAPSED' });
      return false;
    }
    seen.add(key);
    return true;
  });
  const pointKeys = new Set<string>();
  for (const row of out.tables.points) {
    const key = `${row.user_id}:${row.event_key}`;
    if (pointKeys.has(key)) issues.push({ entity: 'points', id: String(row.event_key), code: 'DUPLICATE_POINT_RECONCILIATION_REQUIRED' });
    pointKeys.add(key);
  }
  return out;
}
async function main() {
  const args = process.argv.slice(2);
  const input = args[args.indexOf('--input') + 1],
    output = args[args.indexOf('--out') + 1];
  if (!args.includes('--input') || !args.includes('--out') || !input || !output)
    throw new Error('사용법: npm run migration:plan -- --input /보호된경로/export.json --out imports/plan.json');
  const plan = createPlan(JSON.parse(await readFile(input, 'utf8')) as Bundle);
  await mkdir(dirname(resolve(output)), { recursive: true, mode: 0o700 });
  await writeFile(output, JSON.stringify(plan, null, 2), { mode: 0o600, flag: 'wx' });
  console.log(
    JSON.stringify({
      auth: plan.auth.length,
      counts: Object.fromEntries(Object.entries(plan.tables).map(([k, v]) => [k, v.length])),
      issues: plan.issues.length,
      applyReady: plan.issues.length === 0,
    }),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch(() => {
    console.error('이관 계획 생성 실패: 입력·출력 경로, 원본 DB와 자료 형식을 확인해 주세요. 원문·개인정보는 출력하지 않습니다.');
    process.exitCode = 1;
  });
