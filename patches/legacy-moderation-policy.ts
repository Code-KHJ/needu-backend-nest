/** Review-only helper for the old Nest application. Not imported by the new runtime. */
export type LegacyDecision = { decision: 'allow' | 'block' | 'review'; reason: string };
export function legacyModeration(text: string, mode: string, score?: unknown): LegacyDecision {
  if (/<script[\s>]|javascript:/i.test(text)) return { decision: 'block', reason: '실행 가능한 형식은 등록할 수 없습니다' };
  if (
    /[0-9]{3}[- ]?[0-9]{3,4}[- ]?[0-9]{4}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|죽여버|살해하겠|씨발|개새끼|병신/.test(text) ||
    (text.match(/https?:\/\//g)?.length ?? 0) > 5
  )
    return { decision: 'review', reason: '개인정보·위협·스팸 가능성으로 확인이 필요합니다' };
  if (mode === 'local-rules') return { decision: 'allow', reason: '승인된 기본 규칙 확인 완료; ML 검수 아님' };
  if (mode === 'perspective' && typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 1)
    return score > 0.35 ? { decision: 'block', reason: '검수 기준 초과' } : { decision: 'allow', reason: '외부 검수 기준 통과' };
  return { decision: 'review', reason: '검수 결과를 확인하지 못했습니다' };
}
