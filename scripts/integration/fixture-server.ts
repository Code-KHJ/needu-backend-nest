/** Synthetic upstream services only. Listens on loopback; never forwards requests. */
import { createServer } from 'node:http';
import { businessDate, previousDate } from '../../supabase/functions/_shared/crawler';
const events: any[] = [];
const failures = new Map<string, number>();
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1:4199');
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 100000) throw Error('SIZE');
    }
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/health') {
      res.end('{"ok":true}');
      return;
    }
    if (url.pathname === '/events') {
      res.end(JSON.stringify(events));
      return;
    }
    if (url.pathname === '/reset') {
      events.length = 0;
      failures.clear();
      res.end('{}');
      return;
    }
    if (url.pathname === '/fail') {
      const input = JSON.parse(raw);
      failures.set(input.host, input.count);
      res.end('{}');
      return;
    }
    if (url.pathname !== '/upstream') {
      res.writeHead(404);
      res.end('{}');
      return;
    }
    const source = new URL(url.searchParams.get('url') ?? '');
    let body: any;
    try {
      body = JSON.parse(raw);
    } catch {
      body = raw;
    }
    events.push({ host: source.hostname, path: source.pathname, method: req.method, body });
    const remain = failures.get(source.hostname) ?? 0;
    if (remain > 0) {
      failures.set(source.hostname, remain - 1);
      res.writeHead(503);
      res.end('{"error":"synthetic outage"}');
      return;
    }
    const date = previousDate(businessDate());
    if (source.hostname === 'www.bokji.net') {
      res.setHeader('Content-Type', 'text/html');
      res.end(
        `<table class="board_list_type1"><tbody><tr><td class="date">${date}</td><td class="subject"><a href="view('synthetic-bokji')">합성 복지넷 공모</a></td><td class="writer">합성 재단</td></tr></tbody></table>`,
      );
    } else if (source.hostname === 'proposal.chest.or.kr') {
      res.setHeader('Content-Type', 'text/html');
      res.end(
        `<div class="table-wrap"><table><tbody><tr><td>서울</td><td><a href="open('synthetic-chest')">합성 모금회 사업</a></td><td>2027-12-31</td></tr></tbody></table></div>`,
      );
    } else if (source.hostname === 'www.wooyang.org') {
      res.setHeader('Content-Type', 'text/html');
      res.end(
        `<div class="list-style"><div class="li_body"><span class="time" title="${date}"></span><div class="tit"><a class="list_text_title" href="/News?idx=synthetic-wooyang">[공모] 합성 우양 사업</a></div></div></div>`,
      );
    } else if (source.hostname === 'api.resend.com') res.end('{"id":"synthetic-email-accepted"}');
    else if (source.hostname === 'api.tason.com') res.end('{"MEM CNT":1}');
    else if (source.hostname === 'challenges.cloudflare.com') res.end('{"success":true}');
    else if (source.hostname === 'moderation.example.invalid') res.end('{"status":"allow","reason":"합성 공급자 허용"}');
    else {
      res.writeHead(403);
      res.end('{"error":"UNEXPECTED_UPSTREAM"}');
    }
  } catch {
    res.writeHead(400);
    res.end('{"error":"FIXTURE_REQUEST"}');
  }
});
server.listen(4199, '127.0.0.1', () => console.log('Synthetic fixture server listening on loopback:4199; forwarding disabled.'));
