import { test, expect } from 'vitest';
import { legacyModeration } from '../patches/legacy-moderation-policy';
test('legacy review patch never turns missing or malformed provider result into approval', () => {
  for (const score of [undefined, null, '0.1', NaN, Infinity, -1, 2])
    expect(legacyModeration('동료와 경험을 나눕니다.', 'perspective', score).decision).toBe('review');
  expect(legacyModeration('동료와 경험을 나눕니다.', 'unknown').decision).toBe('review');
});
test('explicitly approved local rules keep benign submissions available without pretending ML parity', () => {
  expect(legacyModeration('동료와 경험을 나눕니다.', 'local-rules').decision).toBe('allow');
  expect(legacyModeration('전화 010-1234-5678', 'local-rules').decision).toBe('review');
  expect(legacyModeration('<script>alert(1)</script>', 'local-rules').decision).toBe('block');
});
test('valid legacy provider decisions retain the existing threshold', () => {
  expect(legacyModeration('안전한 합성 이야기', 'perspective', 0.2).decision).toBe('allow');
  expect(legacyModeration('합성 이야기', 'perspective', 0.8).decision).toBe('block');
});
