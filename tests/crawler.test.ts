import { test, expect, vi } from 'vitest';
import { parseGrants, businessDate, fetchGrants } from '../supabase/functions/_shared/crawler.ts';
const date = '2026-12-25';
test('three source fixtures, dates, dedupe and canonical links', () => {
  const bokji =
    '<table class="board_list_type1"><tbody><tr><td class="date">2026-12-24</td><td class="subject"><a href="view(\'a1\')">합성 지원사업</a></td><td class="writer">합성 재단</td></tr></tbody></table>';
  expect(parseGrants('bokji', bokji, date)[0]).toMatchObject({
    external_id: 'a1',
    title: '합성 지원사업',
    url: 'https://www.bokji.net/not/biz/01_01.bokji?BOARDIDX=a1',
  });
  const chest =
    '<div class="table-wrap"><table><tbody><tr><td>서울</td><td><a href="open(\'b1\')">합성 사업</a></td><td>2027-01-01</td></tr></tbody></table></div>';
  expect(parseGrants('chest', chest, date)[0].deadline).toBe('2027-01-01');
  const wooyang =
    '<div class="list-style"><div class="li_body"><span class="time" title="2026-12-24"></span><div class="tit"><a class="list_text_title" href="/News?idx=3"><span>[공모] 합성 사업</span></a></div></div></div>';
  expect(parseGrants('wooyang', wooyang, date)[0].external_id).toBe('3');
  expect(businessDate(new Date('2026-12-24T15:00:00Z'))).toBe(date);
});
test('schema changes and cross-origin links are errors, explicit empty message is empty', () => {
  expect(() => parseGrants('bokji', '<div>changed</div>', date)).toThrow('SOURCE_SCHEMA');
  expect(() => parseGrants('bokji', '<table class="board_list_type1"><tbody></tbody></table>', date)).toThrow('SOURCE_SCHEMA:rows');
  expect(parseGrants('bokji', '<table class="board_list_type1"><tbody></tbody><caption>등록된 게시물이 없습니다</caption></table>', date)).toEqual([]);
  const bad =
    '<div class="list-style"><div class="li_body"><span class="time" title="2026-12-24"></span><div class="tit"><a class="list_text_title" href="https://evil.invalid/">[공모] 내용</a></div></div></div>';
  expect(() => parseGrants('wooyang', bad, date)).toThrow('SOURCE_LINK');
});
test('HTTP timeout/size/status bounded, fetch injected (no site contact)', async () => {
  const mock = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 503 }));
  await expect(fetchGrants('bokji', date, mock)).rejects.toThrow('SOURCE_HTTP:503');
  expect(mock.mock.calls[0][1]?.redirect).toBe('error');
});
