import { businessDate, fetchGrants, type Source, sources } from '../_shared/crawler.ts';
import { sendEmail, siteUrl, moderate, type Environment } from '../_shared/adapters.ts';
import { checkJob, clients, jsonBody, response, failure } from '../_shared/http.ts';
export async function handler(request: Request, env: Environment) {
  try {
    if (request.method !== 'POST') return response({ error: 'METHOD' }, 405);
    checkJob(request, env);
    const body = await jsonBody(request);
    const { service } = clients(env);
    const date = typeof body.date === 'string' ? body.date : businessDate();
    const rpc = async (name: string, args: Record<string, unknown> = {}) => {
      const { data, error } = await service.rpc(name, args);
      if (error) throw new Error('DATABASE_OPERATION');
      return data;
    };
    switch (body.action) {
      case 'crawl': {
        if (typeof body.source !== 'string' || !(body.source in sources)) return response({ error: 'SOURCE' }, 400);
        const source = body.source as Source;
        const job = await rpc('service_job_claim', { p_source: source, p_date: date });
        if (!job) return response({ skipped: true });
        try {
          const records = await fetchGrants(source, date);
          await rpc('service_job_complete', { p_id: job.id, p_lease: job.lease_token, p_records: records, p_error: null });
          return response({ count: records.length });
        } catch (error) {
          const code = error instanceof Error && error.message.startsWith('SOURCE_') ? error.message : 'SOURCE_UNAVAILABLE';
          await rpc('service_job_complete', { p_id: job.id, p_lease: job.lease_token, p_records: [], p_error: code });
          return response({ error: code }, 502);
        }
      }
      case 'publish':
        return response(await rpc('service_publish_grants', { p_date: date }));
      case 'cleanup': {
        const files = (await rpc('service_orphan_assets')) as Array<{ bucket: string; path: string }>;
        for (const file of files) {
          const { error } = await service.storage.from(file.bucket).remove([file.path]);
          if (!error) await rpc('service_forget_asset', { p_bucket: file.bucket, p_path: file.path });
        }
        await rpc('service_cleanup');
        return response({ ok: true });
      }
      case 'notify': {
        const items = (await rpc('service_outbox_claim')) as Array<{
          id: string;
          kind: string;
          email: string | null;
          payload: Record<string, string>;
          email_opt_in: boolean;
          lease_token: string;
        }>;
        for (const item of items) {
          try {
            if (item.kind === 'moderation') {
              const decision = await moderate(env, item.payload.text);
              if (decision.status === 'unknown') throw new Error('MODERATION_UNKNOWN');
              await rpc('service_moderation_apply', {
                p_type: item.payload.type,
                p_id: item.payload.id,
                p_allow: decision.status === 'allow',
                p_reason: decision.reason,
                p_version: item.payload.version,
              });
            } else if (item.kind === 'subscription') {
              await sendEmail(env, {
                to: item.payload.email,
                subject: 'NEEDU레터 구독을 확인해 주세요',
                text: `아래 주소에서 구독을 확인해 주세요. 24시간 동안 유효합니다.\n${item.payload.url}`,
                key: item.id,
              });
            } else if (item.kind === 'comment' && item.email_opt_in && item.email) {
              await sendEmail(env, {
                to: item.email,
                subject: 'NEEDU에 새 댓글이 도착했습니다',
                text: `작성한 게시글에 새 댓글이 달렸습니다.\n${siteUrl(env)}/community/${item.payload.post_id}\n알림 수신 설정은 마이페이지에서 변경할 수 있습니다.`,
                key: item.id,
              });
            }
            await rpc('service_outbox_finish', { p_id: item.id, p_lease: item.lease_token, p_error: null });
          } catch (error) {
            const code =
              error instanceof Error && /^(EMAIL_HTTP:\d+|MODERATION_UNKNOWN|NOT_CONFIGURED:[A-Z_]+)$/.test(error.message) ? error.message : 'DELIVERY_FAILED';
            await rpc('service_outbox_finish', { p_id: item.id, p_lease: item.lease_token, p_error: code });
          }
        }
        return response({ processed: items.length });
      }
      default:
        return response({ error: 'ACTION' }, 400);
    }
  } catch (error) {
    return failure(error);
  }
}
if (typeof Deno !== 'undefined') Deno.serve(request => handler(request, Deno.env));
