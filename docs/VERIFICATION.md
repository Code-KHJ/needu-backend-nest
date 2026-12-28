# 검증 기록과 출시 조건

검증일2026-12-28, Mac mini/Node22.24.0/npm10.9.9. 양쪽 `refactor/cloudflare-supabase`에서만 변경했습니다. 기존 main·AWS·원격 데이터·클라우드 설정·push·실제 이메일/SMS는 건드리지 않았습니다. 테스트 자료는 전부 합성입니다.

## 1차 대비 추가 검증

이전에는 PGlite와 mock Auth/Storage까지만 검증했습니다. 이번에는 사용자 영역의 **Supabase CLI3.8.0 native full stack**을 실행하고 6개 migration 적용, 실제 Auth/PostgREST/Storage/Edge/pg_cron/pg_net/Vault, 실제 프론트 여정을 검증했습니다. Docker/admin/계정/결제 없이 해결했습니다. [실행법과 경계](LOCAL_INTEGRATION.md)를 참고하세요.

| 명령 | 결과 | 실제 검증 범위 |
|---|---|---|
| `npm run check` | TypeScript + 7파일57테스트 통과 | RLS/소유권/평점·경력 rollback/중복 포인트/채택/전화·정지·관리자/파일/lease/검수·이관·remote simulation gates·legacy 패치 정책 |
| `npm run edge:check` | 5개 entrypoint 통과 | automation/files/auth-email/auth-sms/subscription Deno 타입 검사 |
| `npm run integration:core` | 10단계 통과 | migrations/확장, 실제 login/JWT, RPC 권한·원자성, Storage/Edge, 검수,3출처 합성 HTML/중복, actual pg_cron→pg_net→Edge,구독·재시도/수신동의,서명email Hook,정지token |
| `npm run integration:auth` | 2단계 통과 | 실제 GoTrue→SMTP/Mailpit→verify, phone change→signed Hook→합성 Tason→서버verifyOtp |
| `npm run integration:migration` | 8단계 통과 | 합성 MySQL export plan30행·누락0·불일치0,반복 import/충돌 거절,bcrypt 확인,2원본파일 반복복사/SHA,실제 pg_dump 암호화/별도DB복원/RPC·RLS·객체ACL,변경 전 목적지 파일 별도암호화/격리버킷복원 |
| FE `npm run check` | build + 보안8 통과 | production demo 제외,Markdown HTML/XSS·URL/오류 경계 |
| FE `npm run test:e2e` | demo PC5/mobile5 =10 통과 | 홈/검색/리뷰/글/댓글/검수/관리자·chat종료 |
| FE `npm run test:integration` | 실제 로컬 stack PC3/mobile3 =6 통과 | 가입/메일확인/PKCE/동의/전화/복구·새암호/로그인/리뷰/첨부·댓글/avatar/기관편집·회원검색/타인편집거절 |
| FE `npm run test:production` | PC/mobile2 통과 | production 준비화면/chat종료·외부요청0·pageerror0·넘침0 |
| FE `npm run test:pages` | 실제 local Wrangler PC/mobile2·headers/routing 통과 | CSP·nosniff·frame-ancestors·JS MIME·chat302·SPA,실제Cloudflare배포 아님 |
| 양쪽 `npm audit` | 0 vulnerabilities | 현재 active lockfile 조회시점,legacy 배포제외 |

로컬 runtime versions: PG17.12, PostgREST16.8, GoTrue2.200.0, Storage1.112.34, Edge1.83.0, Mailpit1.31.3. 브라우저는 Chromium headless desktop1280x720/iPhone13 viewport390x844이며 실제 iOS/Safari 기기가 아닙니다. 외부 공급자/공개 사이트는 합성 upstream이며 실제 외부 전송을 검증한 결과가 아닙니다. 요약 근거는 `docs/validation/phase2.json`, 비밀 포함 가능 실행 산출물은 Git 밖에만 있습니다.

## 통합 시험에서 수정한 회귀

- 실제 phone_change Hook의 sms.phone/new_phone 및 GoTrue 전화번호 정규화, frontend 로그인 동시 refresh race와 필수전화 안내.
- bootstrap 닉네임의 대소문자 충돌을 전체UUID base32로 제거. 리뷰 기여권한에 인증/약관/전화/active 상태 추가, 미동의 avatar 공개 차단.
- 관리자 타인 글 편집의 첨부 소유권/기존파일 유지·원작성자 포인트·legacy갤러리 보존. 타인 편집 URL은 화면에서도 명확히 거절.
- 관리자 회원검색/각목록페이지/기관검색·수정, 본인 포인트·알림 전체 페이지. 기존 최근N건 한계 완화.
- import의 정확한 PK/행 대조·충돌 중단·미검증Auth 유지·historical 댓글 알림0. 원격은 실행 없는 simulation만 제공.
- Markdown lazy 분리로 초기JS501.96KB→339.92KB(gzip104.45KB), 별도Markdown163.21KB. avatar/페이지 UX 유지.

## 실패·제약을 해결하거나 구분한 사항

Native eager readiness timeout은 lazy start 후 실제 경로 시험으로 해소했습니다. pg_restore의 기존public/관리역할 default ACL 권한문제는 새 격리DB의 public 제거 및 managed default ACL만 제외하여 해결했습니다. **객체 ACL·RLS·RPC는 복원 후 실제 role로 통과**, 관리역할/기본ACL·extensions·Vault·환경은 별도 플랫폼 구성 필요입니다. 다른 데이터/서비스를 지우거나 권한을 완화하지 않았습니다.

## 아직 출시를 막는 조건

1. 승인된 운영 스키마/export·OAuth identity/이메일 충돌·파일소유·신고target·timezone 검증과 모든 migration issues 해결. 실제 MySQL SQL dump 복원/운영109파일 대조·오프사이트 복원·역이관은 미검증입니다. 원격 apply transport는 고의로 제공하지 않습니다.
2. 별도 cloud 테스트 프로젝트/도메인·Auth/OAuth·Resend 검증발신자·SMS 공급자/발신번호/비용·Turnstile·관리자 MFA 설정 후 실연결 승인 시험. 필수전화 정책은 유지합니다. local 성공을 cloud 배포 가능 판정으로 바꾸지 않습니다.
3. 크롤러 실3출처 정책/robots/HTML/pagination·누락정확도, 실제 Edge CPU/timeout/부하·Free quota/휴면복구. 공개사이트에도 이번에 요청하지 않았습니다.
4. 회원탈퇴 본인확인·보존/익명화기준·처리기한과 담당자 확정 및 실행절차 검증. 자동 개인정보 삭제기는 미구현이며 요청접수만으로 자동탈퇴 완료를 표시하지 않습니다. 검수 SLA/한국어 오탐·누락·포인트고지/재동의·백업RPO/RTO/오프사이트 장소·담당도 확정해야 합니다.
5. 실제PC/Safari/iOS/Android·screen reader/접근성 audit, cloud CDN/CORS/cold start와 승인된 Preview 검증.

현재는 **로컬 통합·이관 리허설 완료, 운영 배포 보류**입니다. 다음 단계는 정책·원본 대조를 승인받아 별도 cloud staging을 구성하는 작업입니다. 비가역 변경 없이 가능한 이번 로컬 검증은 완료했습니다.

원본 main: backend `416434f11468a14ddf0cb6c111165bef839cc9d8`, frontend `c61ca8fa1711614be2f374b8eab7bb89e8959e57` 보존.

**기존 운영 긴급 항목:** Perspective는2026-12-31 종료 예정입니다. 기존 catch의 true 반환은 새 브랜치로 해결되지 않습니다. `patches/README.md`의 검토용패치는 기존배포버전/검수정책 확인·별도승인 후 적용해야 하며 이번에 legacy/main/AWS에 적용하지 않았습니다.

2차 코드 커밋: backend `6d82692`(Auth/권한/업무), `2b9f5c5`(실통합/이관), `6d66215`(미적용 Perspective패치); frontend `b80c04b`(인증/UX), `48af4bc`(실통합/Pages). 문서/evidence 커밋은 별도이며 git log로 확인합니다. 검증 서버와 fixture는 종료했습니다.
