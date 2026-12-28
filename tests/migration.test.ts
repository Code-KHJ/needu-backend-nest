import { test, expect } from 'vitest';
import { createPlan, mappedId, plainHtml } from '../scripts/migration';
import { encryptBackup, decryptBackup } from '../scripts/backup';
test('offline migration scopes DB, maps IDs consistently, does not trust historic verification or consent', () => {
  expect(() => createPlan({ database: 'needu', tables: {} })).toThrow('SOURCE_DATABASE');
  const plan = createPlan({
    database: 'needu_renewal',
    tables: {
      user: [{ id: 1, user_id: 'synthetic@example.invalid', nickname: '합성 회원', authority: 100, marketing_email: true }],
      corp: [{ id: 1, corp_name: '합성기관', city: '서울', gugun: '종로구' }],
    },
  });
  expect(plan.auth[0].id).toBe(mappedId('user', 1));
  expect(plan.auth[0].email_confirm).toBe(false);
  expect(plan.tables.member_private[0].marketing_email).toBe(false);
  expect(plan.tables.profiles[0].policy_accepted).toBe(false);
  expect(plan.admin_candidates).toHaveLength(1);
  expect(plan.tables.admin_members).toBeUndefined();
});
test('legacy rich text is converted without executing or keeping scripts; images flagged for mapping', () => {
  const value = plainHtml(
    '<p>합성 내용</p><script>private()</script><a href="https://example.invalid">원문</a><img src="https://objects.example.invalid/a.png">',
  );
  expect(value.text).not.toContain('private()');
  expect(value.text).toContain('https://example.invalid');
  expect(value.images).toHaveLength(1);
});
test('unknown source tables are blocked for review and remain in source archive', () => {
  const plan = createPlan({ database: 'needu_renewal', tables: { unknown_messages: [{ id: 1 }] } });
  expect(plan.issues[0].code).toBe('UNMAPPED_TABLE_PRESERVE_ENCRYPTED_ARCHIVE');
});
test('DB/file archive encryption round trips and tampering/wrong passphrase fails', () => {
  const bytes = new TextEncoder().encode('synthetic database or file archive');
  const encrypted = encryptBackup(bytes, 'synthetic-long-test-password');
  expect(decryptBackup(encrypted, 'synthetic-long-test-password')).toEqual(Buffer.from(bytes));
  expect(() => decryptBackup(encrypted, 'wrong-password-for-test')).toThrow();
  const data = JSON.parse(encrypted.toString());
  data.tag = Buffer.alloc(16).toString('base64');
  expect(() => decryptBackup(Buffer.from(JSON.stringify(data)), 'synthetic-long-test-password')).toThrow();
});
test('rehearsal tool refuses production/remote targets', async () => {
  const { assertLocal } = await import('../scripts/import-local');
  expect(() => assertLocal('postgresql://user@db.example.invalid/needu_renewal')).toThrow('LOCAL_ONLY');
  expect(() => assertLocal('https://project.supabase.co')).toThrow('LOCAL_ONLY');
  expect(assertLocal('http://127.0.0.1:54321').hostname).toBe('127.0.0.1');
});

test('historic accepted/weekly points map through their relation IDs', () => {
  const plan = createPlan({
    database: 'needu_renewal',
    tables: {
      user: [{ id: 1, user_id: 'synthetic@example.invalid', nickname: '합성 회원' }],
      activity_type: [
        { id: 6, point: 10 },
        { id: 7, point: 30 },
      ],
      activity_log: [
        { id: 1, user_id: 1, type_id: 6, reason: 'accepted9' },
        { id: 2, user_id: 1, type_id: 7, reason: 'weekly8' },
      ],
      community_comment_accepted: [{ id: 9, post_id: 7, comment_id: 3 }],
      community_weekly_best: [{ id: 8, post_id: 7 }],
    },
  });
  expect(plan.tables.points.map(x => x.event_key)).toEqual(['accepted:' + mappedId('community_comment', 3), 'weekly:' + mappedId('community_post', 7)]);
});
test('local media verifies hashes and rejects mismatches and symlink escapes', async () => {
  const { mkdtemp, writeFile, symlink, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createHash } = await import('node:crypto');
  const { verifyMedia } = await import('../scripts/media');
  const root = await mkdtemp(join(tmpdir(), 'needu-synthetic-media-'));
  const other = await mkdtemp(join(tmpdir(), 'needu-synthetic-other-'));
  try {
    const data = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4a8AAAAASUVORK5CYII=', 'base64');
    await writeFile(join(root, 'image.bin'), data);
    await writeFile(join(other, 'other.bin'), data);
    const entry = {
      key: 'image.bin',
      bytes: data.length,
      sha256: createHash('sha256').update(data).digest('hex'),
      contentType: 'image/png',
      targetBucket: 'community' as const,
      targetPath: '10000000-0000-4000-8000-000000000001/image.png',
    };
    expect(await verifyMedia(root, [entry])).toMatchObject({ objects: 1, verified: true });
    await expect(verifyMedia(root, [{ ...entry, bytes: 1 }])).rejects.toThrow('MISMATCH');
    await symlink(join(other, 'other.bin'), join(root, 'escape.bin'));
    await expect(verifyMedia(root, [{ ...entry, key: 'escape.bin' }])).rejects.toThrow('SYMLINK_ESCAPE');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(other, { recursive: true, force: true });
  }
});
test('offline media mapping requires exact source and owner; unresolved images are retained as blockers', async () => {
  const { resolveMediaReferences } = await import('../scripts/media-map');
  const source = {
    database: 'needu_renewal',
    tables: {
      user: [{ id: 1, user_id: 'synthetic@example.invalid', nickname: '합성 회원', profile_image: 'https://old.example.invalid/avatar' }],
      community_post: [{ id: 2, user_id: 1, title: '합성 글', content: '<p>합성 내용</p><img src="https://old.example.invalid/post">' }],
    },
  };
  const plan = createPlan(source);
  expect(plan.issues).toHaveLength(2);
  const owner = mappedId('user', 1);
  const mapped = resolveMediaReferences(plan, source, [
    { sourceUrl: 'https://old.example.invalid/avatar', ownerLegacyId: 1, bucket: 'avatars', path: owner + '/avatar.png' },
    { sourceUrl: 'https://old.example.invalid/post', ownerLegacyId: 1, bucket: 'community', path: owner + '/post.png' },
  ]);
  expect(mapped.issues).toHaveLength(0);
  expect(mapped.tables.posts[0].attachments).toEqual([owner + '/post.png']);
  expect(mapped.tables.profiles[0].avatar_path).toBe(owner + '/avatar.png');
  expect(() =>
    resolveMediaReferences(plan, source, [{ sourceUrl: 'https://old.example.invalid/post', ownerLegacyId: 1, bucket: 'community', path: 'other/post.png' }]),
  ).toThrow('OWNER');
});
