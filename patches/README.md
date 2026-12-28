# 기존 AWS Perspective 종료 대응 검토용 패치

[공식 Perspective 안내](https://www.perspectiveapi.com/)를2026-12-28 확인했습니다. API는2026-12-31까지 제공 예정입니다. 기존 `legacy/src/community/community.service.ts`는 검사 오류에서 true를 반환하므로 운영배포본이 같다면 공급자 장애/종료 시 필터링을 조용히 허용할 수 있습니다. 새 Supabase 런타임은 Perspective에 의존하지 않습니다.

`legacy-perspective-review.patch`는 **별도 검토용이며 main/legacy/AWS에 적용하지 않았습니다.** 원본 Nest 소스 상대경로 `src/community/community.service.ts`와 새 helper를 대상으로 합니다. 임시 원본 복사본에서 `git apply --check`와 실제 apply만 확인했습니다. 이관 브랜치 전체를 AWS로 배포하면 안 됩니다.

## 정책과 효과

- allow/block/review 세 상태. 위험HTML은 차단, 연락처/위협/일부욕설/과다링크는 판단불가/확인필요로 취급합니다.
- 기본 `perspective` 모드: 유효한0~1 TOXICITY만 판정. timeout5초/잘못된응답/장애는 review이고 조용히 true를 반환하지 않습니다. 키·본문·원시provider 오류를 로그에 남기지 않습니다.
- 기존 저장 스키마에 검수queue가 확인되지 않았으므로 review는503으로 **저장하지 않았다고 명시**합니다. 관리자가 승인한 것처럼 가장하지 않습니다. 실제 pending queue 저장/재검수는 별도 스키마와 운영자 처리 설계가 필요합니다.
- 종료 후 서비스 전체가 계속 막히는 상황을 피하려면 운영자가 한국어 검수규칙·오탐/누락과 처리능력을 검토한 뒤 `NEEDU_MODERATION_MODE=local-rules`를 명시 승인할 수 있습니다. 그때 기본규칙 통과 글은 허용하며 위험/판단불가 글은 차단/확인필요입니다. 이 규칙은 ML과 동등하지 않습니다. 이번 작업에서 설정하거나 승인한 것이 아닙니다.

## 적용 전 최소 확인

1. 실제 AWS 배포 commit/서비스 코드/예외 처리 경로를 운영 소유자가 확인합니다. 이번에 운영접속하지 않았습니다.
2. **격리된 기존 Nest checkout**에서 패치 적용, 의존성/전체 build·controller e2e를 실행합니다. 이번 테스트는 helper3개와 patch syntax/apply이며 전체 legacy Nest 빌드는 하지 않았습니다.
3. 허용/차단/장애/timeout/잘못된score/서버 오류에서 저장0, 기존글 보존, 한국어 안내·프론트 초안보존을 확인합니다. 구 프론트가503에서 초안을 잃으면 먼저 보완해야 합니다.
4. 운영정책 담당자가 outage 대응/대기 접수방식·전화/개인정보·규칙모드·운영자검수 SLA를 승인합니다. API 종료 전에 별도 배포/환경변경 승인과 rollback commit을 준비합니다.
5. 기존 provider 호출을 유지하는 동안 제3자 본문전송/처리자 정책도 확인합니다. 실제 provider에 이번 시험자료를 보내지 않았습니다.

`legacy-moderation-policy.ts`는 독립 순수함수 시험용이며 패치 안 helper와 같은 내용입니다. `npm test -- tests/legacy-patch.test.ts`로 허용/차단/판단불가·오류 동작을 확인할 수 있습니다. 패치의503 방식은 **단기 안전가드**이고 출시판 새 Supabase의 영속pending/outbox/관리자검수 구현을 대체하지 않습니다.
