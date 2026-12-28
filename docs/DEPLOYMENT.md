# 구성·배포 준비와 운영

이 문서는 이후 별도 승인 단계의 실행 절차입니다. 이번 작업에서 원격 프로젝트/결제/DNS/운영 설정/배포를 변경하지 않았습니다. CI는 PR/수동 검사만 하며 SSH 배포 워크플로는 `legacy/workflows/*.disabled`로 보존했습니다.

## 구성
```mermaid
flowchart LR
 U[사용자] --> P[Cloudflare Pages · React]
 P --> A[Supabase Auth]
 P --> R[PostgREST RPC · private schema/RLS]
 P --> F[Edge 파일·구독]
 R --> D[(PostgreSQL)]
 F --> S[private Storage]
 C[Supabase Cron/Vault] --> J[automation Edge]
 J --> D
 J --> O[공개 출처 3개]
 J --> M[Resend HTTP]
 A --> E[Resend SMTP 또는 서명된 Email Hook]
 A --> T[선택 SMS Hook/Tason]
```
Nest/Redis/Python 상주 서버는 필요하지 않습니다. OAuth 공급자, 메일·SMS, 원문 출처, 기존 약관/문의 외부 링크는 남습니다. Cloudflare Turnstile은 같은 Cloudflare 생태계의 남용 방지입니다.

## 로컬 격리
기존 루트 `.env`를 읽지 않습니다. FE Vite `envDir=config/local`; BE 테스트/이관 도구는 dotenv를 사용하지 않습니다. 이번에는 공식 Supabase CLI3.8.0 **native runtime**을 사용자 영역에 설치해 전체 스택을 검증했습니다. Docker/admin/계정/결제 없이 가능했으며 experimental runtime의 eager readiness 제약은 lazy start와 실제 요청 검증으로 해결했습니다. 재현 절차·격리/합성 응답·종료는 [LOCAL_INTEGRATION](LOCAL_INTEGRATION.md)을 따릅니다. API54321/DB54322/Mailpit54324, 실제 통합 프론트4175를 사용합니다. 실제 SMTP/SMS 키를 넣지 마세요. 기존 local:prepare는 소스 복사만 수행합니다.

## 이후 Supabase 구성 순서
1. 별도 테스트 프로젝트, 운영 프로젝트와 지역(서울 가능), 프로젝트 소유자/MFA/비용 한도를 결정합니다. 프로젝트 지역만으로 모든 하위처리자·로그의 국내 보관을 보장할 수 없습니다.
2. `supabase/migrations/` 001~006을 순서대로 검증 적용합니다. `005_cron`은 확장/installer만 만들며 job 설치나 네트워크 호출을 하지 않습니다. `private`는 API 노출 스키마에 추가하지 않습니다. public RPC만 노출합니다.
3. Auth Site URL/redirect allowlist를 정확한 프론트 도메인의 `/auth/callback`, `/auth/confirm`, `/auth/recovery`, `/reset/password`로 제한합니다. Preview 임의 wildcard로 운영 Auth를 공유하지 말고 별도 테스트 환경을 사용합니다. 최소 비밀번호12, 이메일 확인·보안 이메일 변경·CAPTCHA·속도 제한을 활성화합니다. Google/Kakao 앱에 Supabase callback을 등록하고 실제 동의/계정 연결/동일 이메일 충돌을 확인합니다. 사용자 metadata나 이메일만으로 기존 관리자/계정을 연결하지 않습니다.
4. 메일은 Resend의 검증된 발신 도메인에서 **커스텀 SMTP**를 우선 사용합니다. 공식 설정 smtp.resend.com:465, username resend, password API key. 이메일 확인/복구 템플릿은 PKCE callback까지 확인합니다. 선택적으로 Send Email Hook을 쓸 경우 `auth-email`의 서명 secret을 연결하고 SMTP 경로와 중복되지 않게 합니다. Hook은 HTTP API를 사용합니다. 발신 도메인 DNS/실제 발송은 이번에 하지 않았습니다.
5. SMS는 기본 disabled입니다. `auth-sms` Send SMS Hook 서명을 연결하고 `SMS_ENABLED=true`, 공급자/발신번호/요금·일일 제한을 확인하기 전에는 인증이 성공하지 않습니다. `phone_policy=required`를 유지합니다. 필수 전화 정책을 바꾸려면 제품/권한 변경으로 명시 결정해야 합니다.
6. `.env.example`의 서버용 값을 Edge secret에 수동 등록합니다. SUPABASE_SERVICE_ROLE_KEY/JOB_SECRET/Resend·SMS·검수/CAPTCHA secret은 FE·Git·로그에 넣지 않습니다. `ALLOWED_ORIGINS`는 쉼표로 구분한 정확한 origin, `SITE_URL`은 신뢰하는 프론트 origin입니다. SDK publishable/anon 키만 FE에 넣습니다.
7. Edge 5개를 배포하고 **인증 검증이 코드에 있는 이유를 확인**합니다. gateway `verify_jwt=false`지만 files는 getUser+DB member, automation은 JOB_SECRET, Auth hooks는 Standard Webhooks 서명/시간, subscription은 Origin+CAPTCHA/만료 토큰을 검증합니다. 이를 제거하면 공개 서비스 키 경로가 됩니다.
8. Storage avatars/community는 private. 최대2MB/10MB, JPEG/PNG/WebP 또는 community PDF. 공개 버킷/직접 클라이언트 INSERT 금지. Edge 업로드·메타 등록 후 RPC에 경로를 연결합니다. 24시간 미참조 자산은 cleanup에서 상태 잠금 후 정리합니다. 소유자 없는 과거 파일은 이관 매핑 정책을 먼저 확정합니다.
9. 운영자 SQL 역할에서 필요한 관리자 UUID만 `private.admin_members`에 등록합니다. UI나 JWT metadata로 승격하지 않습니다. JWT 일반회원/비회원/타인/정지/관리자로 보안 테스트를 다시 수행합니다.
10. Vault에 `needu_automation_url=https://<project-ref>.supabase.co/functions/v1/automation`, `needu_job_secret`를 등록한 뒤 **운영자가 직접** `select private.install_cron();`을 실행해야 예약 작업이 생깁니다. URL/키 값은 문서나 커밋에 넣지 않습니다.

## Cron과 복구
시간은 UTC 스케줄, 업무일은 Asia/Seoul입니다. 세 출처 각각 KST08:00~23:45 15분 간격으로 claim하며 성공한 날은 다시 HTTP 수집하지 않습니다. 재시도 최대5회, 지수 지연, 3분 lease/token으로 이전 worker 완료를 거부합니다. 공모 게시 KST09~23 매시, 알림 10분, 정리 KST00:30. 일일 공모 글은 source_key로 중복 방지하고 지연 출처를 표시합니다. job_runs의 누락/실패 및 outbox 실패는 관리자에서 확인합니다.

원문별 이용약관/robots·수집 허용과 실제 HTML을 먼저 확인한 뒤 켭니다. 지금 테스트는 합성 HTML뿐입니다. 대기/실패를 성공0건으로 취급하지 않습니다. JS 렌더링이 필수로 바뀌거나 접근 차단이 있으면 해당 출처를 대기/수동 입력으로 운영하고 API/공개 피드 협의를 우선합니다. 별도 브라우저 서버를 임의 추가하지 않습니다. 실패 원인 해결 후 관리자 재시도 또는 인증된 automation에 날짜/출처를 명시합니다(과거14일 제한). 알림 처리는 최대10건/회·5회이며 장애 원인이 해소되면 운영자 재대기 절차가 필요합니다.

매일 관리자 작업/검수/발송 실패 확인, 주1회 Free 사용량·휴면·백업 성공 확인을 운영 책임으로 배정합니다. 현재 외부 상시 모니터링 서비스를 추가하지 않았고 앱이 휴면이면 내부 Cron도 탐지/통지를 보장할 수 없습니다. Free 프로젝트 복원은 대시보드에서 운영자 수행 → Auth/Storage/검색 smoke → 누락 날짜 재처리 순서입니다. 가용성이 중요하면 Pro로 전환합니다.

## 한도와 비용 근거 (최초2026-12-25, 주요한도2026-12-28 재확인)
- [Supabase 요금](https://supabase.com/pricing): Free DB500MB, Storage1GB, 일반egress5GB와 cache5GB 각각, MAU5만, 2개 active project, 1주 비활동 휴면. DB/파일 크기는 현재 사용자 제공9.3MB/46.1MB로 시작 가능 범위지만 인덱스·Auth·로그·전송량은 별도입니다. AWS6.665GB는 프론트 포함 가능해 직접 비교하지 않습니다. Cron으로 휴면 방지를 보장하지 않습니다.
- [Edge 제한](https://supabase.com/docs/guides/functions/limits): Free wall150초/CPU2초/메모리256MB, 메일25/587포트 제한. HTTP Resend를 사용하고 크롤러 응답1MB/500행·10초 제한. cold start와 실제3출처 실행시간은 실측 필요합니다.
- [Pages 한도](https://developers.cloudflare.com/pages/platform/limits/): Free 월500build/2만파일/파일25MiB. 이번 프론트는 정적 페이지이며 Pages Functions는 쓰지 않습니다. Functions를 추가하면 Workers quota가 적용됩니다. [Vercel Hobby](https://vercel.com/docs/plans/hobby)는 개인 비상업 제한이 있어 이번 선택에 포함하지 않았습니다.
- [Resend 요금](https://resend.com/pricing): Free 일100발송 제한. 가입/복구/댓글 알림이 같은 공급자 quota를 소비합니다. 월 한도와 초과 정책은 도입 시 대시보드/최신 요금으로 재확인합니다. SMS는 별도 비용이며 무료 운영을 보장할 수 없습니다.
- 무료로 가용성/자동 백업까지 보장하지 않습니다. 같은 두 플랫폼을 유지하는 최소 비용 대안은 Pages Free + Supabase Pro 월$25부터(프로젝트/추가사용·세금·발송/SMS별도), 정기 백업/비휴면 혜택을 검토합니다. 업그레이드·결제는 이번 범위 밖입니다.

## 기존 운영 긴급 항목
[Perspective 공식 종료](https://www.perspectiveapi.com/)는 2026-12-31까지입니다. `legacy/src/community/community.service.ts`의 오류 시 true 반환은 운영 버전이 같다면 필터링 실패를 허용할 수 있습니다. 이 브랜치를 AWS에 바로 배포하지 말고 기존 운영의 배포 버전/환경 확인 → 기본 차단/개인정보 규칙+판단불가 처리 hotfix → 장애 시험을 별도 승인 작업으로 먼저 처리해야 합니다. main/AWS에는 이번에 수정하지 않았습니다.

검토용 기존 Nest 단기패치는 [patches/README](../patches/README.md)에 있습니다. 기존 스키마에 검수queue가 확인되지 않아 review는503/저장안함이며, local-rules로 전환할지는 운영정책 승인 사항입니다. 새 Supabase의 영속 검수대기와 구분해야 합니다.
