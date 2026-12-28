import { parseDocument } from 'htmlparser2';
import { selectAll as all, selectOne as one } from 'css-select';
import { textContent } from 'domutils';
import type { Element, AnyNode } from 'domhandler';
const selectOne = (query: string, node: AnyNode) => one<AnyNode, Element>(query, node);
const selectAll = (query: string, node: AnyNode) => all<AnyNode, Element>(query, node);
export const sources = {
  bokji: 'https://www.bokji.net/not/biz/01.bokji',
  chest: 'https://proposal.chest.or.kr/main/mainBusinessList.do',
  wooyang: 'https://www.wooyang.org/News',
} as const;
export type Source = keyof typeof sources;
export type Grant = { external_id: string; title: string; organizer: string; url: string; deadline?: string; announced_date?: string };
const text = (element: Element | null) => (element ? textContent(element).replace(/\s+/g, ' ').trim() : '');
function required(element: Element | null, label: string): Element {
  if (!element) throw new Error(`SOURCE_SCHEMA:${label}`);
  return element;
}
function link(raw: string, source: Source) {
  const url = new URL(raw, sources[source]);
  if (url.origin !== new URL(sources[source]).origin || url.protocol !== 'https:' || url.username || url.password) throw new Error('SOURCE_LINK');
  return url.href;
}
export function businessDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function previousDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('DATE');
  return new Date(Date.parse(date + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
}
export function parseGrants(source: Source, html: string, date: string): Grant[] {
  if (new TextEncoder().encode(html).length > 1048576) throw new Error('SOURCE_SIZE');
  const doc = parseDocument(html);
  const yesterday = previousDate(date);
  const result: Grant[] = [];
  const root = required(selectOne(source === 'bokji' ? '.board_list_type1' : source === 'chest' ? '.table-wrap' : '.list-style', doc), 'container');
  const rows = selectAll(source === 'bokji' ? 'tbody > tr' : source === 'chest' ? 'table > tbody > tr' : '.li_body', root);
  if (rows.length === 0 && !/등록.*없|게시.*없|조회.*없|no (data|result)/i.test(text(root))) throw new Error('SOURCE_SCHEMA:rows');
  if (rows.length > 500) throw new Error('SOURCE_ROWS');
  for (const row of rows) {
    if (source === 'bokji') {
      if (/등록.*없|게시.*없|조회.*없/.test(text(row))) continue;
      const posted = text(required(selectOne('.date', row), 'date'));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(posted)) throw new Error('SOURCE_SCHEMA:date');
      if (posted !== yesterday) continue;
      const a = required(selectOne('.subject > a', row), 'link');
      const id = a.attribs.href?.match(/['"]([^'"]+)['"]/)?.[1];
      if (!id) throw new Error('SOURCE_SCHEMA:id');
      result.push({
        external_id: id,
        title: text(required(selectOne('.subject', row), 'title')),
        organizer: text(required(selectOne('.writer', row), 'writer')),
        url: link(`/not/biz/01_01.bokji?BOARDIDX=${encodeURIComponent(id)}`, source),
        announced_date: yesterday,
      });
    } else if (source === 'chest') {
      const cells = selectAll('td', row);
      if (cells.length === 1 && /없|조회/.test(text(cells[0]))) continue;
      if (cells.length < 3) throw new Error('SOURCE_SCHEMA:cells');
      const a = required(selectOne('a', cells[1]), 'link');
      const id = a.attribs.href?.match(/['"]([^'"]+)['"]/)?.[1];
      if (!id) throw new Error('SOURCE_SCHEMA:id');
      result.push({
        external_id: id,
        title: text(cells[1]),
        organizer: `사회복지공동모금회 ${text(cells[0])}지회`,
        deadline: text(cells[2]),
        url: link(`/popup/mainBusinessDetail.do?dstbBsnsCode=${encodeURIComponent(id)}&appnDocNo=`, source),
      });
    } else {
      const time = required(selectOne('.time', row), 'time').attribs.title?.slice(0, 10);
      if (time !== yesterday) continue;
      const a = required(selectOne('.tit > .list_text_title', row), 'link');
      const title = text(a);
      if (!title.startsWith('[공모]')) continue;
      const url = link(a.attribs.href ?? '', source);
      const externalId = new URL(url).searchParams.get('idx') ?? new URL(url).pathname;
      result.push({ external_id: externalId, title, organizer: '우양재단', url, announced_date: yesterday });
    }
  }
  if (result.some(x => !x.title || !x.organizer)) throw new Error('SOURCE_SCHEMA:empty');
  return [...new Map(result.map(x => [x.external_id, x])).values()];
}
export async function fetchGrants(source: Source, date: string, fetcher: typeof fetch = fetch) {
  const response = await fetcher(sources[source], {
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
    headers: { 'User-Agent': 'NEEDU-InformationCollector/1.0 (+https://needu.site)', Accept: 'text/html' },
  });
  if (!response.ok) throw new Error(`SOURCE_HTTP:${response.status}`);
  if (Number(response.headers.get('content-length') ?? 0) > 1048576) throw new Error('SOURCE_SIZE');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('SOURCE_EMPTY');
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1048576) throw new Error('SOURCE_SIZE');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  const bytes = new Uint8Array(size);
  let pos = 0;
  for (const part of chunks) {
    bytes.set(part, pos);
    pos += part.length;
  }
  const charset = response.headers.get('content-type')?.match(/charset=([^; ]+)/i)?.[1] ?? 'utf-8';
  return parseGrants(source, new TextDecoder(charset).decode(bytes), date);
}
