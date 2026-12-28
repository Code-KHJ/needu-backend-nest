# 검증 기록과 출시 조건

검증일 2026-12-25, Mac mini, Node22.24.0/npm10.9.9/Python3.12.16. 사용자 영역 런타임 PATH를 사용했습니다. 기존 Apple python3 실행기는 개발 도구 설치 안내를 출력했으므로 사용하지 않고 이미 설치된 사용자 Python으로 재실행했습니다. 추가 시스템 설치는 수행하지 않았습니다.

## 실행하여 통과한 항목
| 명령/경로 | 결과 | 증거의 범위 |
|---|---|---|
| `npm run check` | TypeScript + Vitest 5파일43테스트 통과 | PGlite 실제 PostgreSQL, 합성 auth.users/auth.uid/storage와 role/RLS. API 권한·작성자·비공개 리뷰·평점·경력 rollback·중복 포인트·채택 회수·전화 정책·SQL형 검색·관리자·파일 정책·작업 lease·outbox lease·검수 stale 결과 |
| `npm run edge:check` | Deno 5함수 entrypoint 타입 검사 통과 | automation/files/auth-email/auth-sms/subscription, npm import map 포함 |
| `tests/edge.test.ts` | HTTP handler 서명/인증 경계 통과 | 합성 webhook 서명/시간, mocked fetch, OTP 비반환/disabled SMS/인증 없는 파일·작업 거절. 실제 provider 연결 아님 |
| `tests/crawler.test.ts` | 3출처 합성 HTML·변경 구조/링크/size/HTTP 오류 통과 | 원문 사이트 접속0, 동적 사이트 여부 재확인 필요 |
| `tests/migration.test.ts` | ID/검증·동의 비신뢰·포인트 관계·암호화/위변조 오류·loopback 제한·파일 hash/symlink 검사 통과 | 합성 자료만 사용, 실제 export/import/복원은 미실행 |
| `005_cron` test | SQL 함수 로드·설치 전0개/설정 없으면 거절/반복설치6개 통과 | cron/net/vault를 SQL stub으로 제공, extension 설치·pg_net HTTP·실제 scheduler는 미검증 |
| `npm audit`, `npm audit --omit=dev` | 0 vulnerabilities | 현재 active lockfile/조회 시점. legacy 의존성은 배포 대상 제외, 취약점 소멸 보장 아님 |
| `npm run local:prepare` | 환경 파일 없이 임시 Supabase 소스 폴더 생성 | 서비스 시작/리소스 생성 안 함 |
| legacy Python AST parse | 파일1개 구문 통과 | import/실행/네트워크/Redis 없음 |
| frontend 검사 | build/보안8/E2E10/production PC·mobile2 통과 | 프론트 저장소 docs/VERIFICATION.md 참조 |
| Git diff whitespace | 통과 | main 원본 HEAD 보존, 로컬 브랜치에서만 작업 |

## 검증하지 않은 항목 / 출시 차단 조건
- Docker/psql/Supabase CLI 부재로 full local Supabase(Auth GoTrue/PostgREST/Storage gateway/pg_cron/pg_net/Vault)를 실행하지 않았습니다. PGlite의 stub 검증은 실제 서비스 통합을 대체하지 않습니다.
- Supabase/Cloudflare 프로젝트·배포·환경 키·Auth/OAuth/SMTP/SMS/Turnstile 실연결, 실제 Chrome/Safari/iOS/Android 기기, production HTTP 헤더/CORS/cold start·부하·휴면 복원 미검증.
- 운영 배포 버전·실제 MySQL DDL/FK/collation/timezone/회원 공급자 identities·bcrypt 로그인 호환·파일 소유/공개 범위/원본 신고 target 값 미확인. 이관 원격 apply 도구는 제공하지 않음. 백업 원본 수집/격리 복원·합계 대조도 실제 자료로 미실행.
- SMS 공급자/발신번호·본인인증 정책 확정과 실테스트 전 기본 phone required를 해제하지 않습니다. 이메일/SMS·본인확인·동의 없는 권한 완화 없음.
- 크롤러 사이트 정책·robots·현재 HTML/pagination·출처 누락 정확도 검증 전 Cron을 켜지 않습니다. JS 전용 또는 허용 안 되는 출처는 수동 공모 입력/대기 상태로 운영해야 합니다.
- 한국어 검수 규칙의 정확도/운영자 처리량·검수 대기 SLA, 회원탈퇴 요청 처리/익명화·보존 기간·처리 기한, 포인트 기본 수치 전환 고지와 마케팅 재동의를 확정해야 합니다. 자동 개인정보 삭제 실행기와 오프사이트 백업 스케줄·역이관기는 미구현입니다.
- 관리자 화면의 회원은 최근100명, 신고 최근100건, 작업30건/발송실패50건, 내 포인트100건/알림50건을 표시합니다. 전체 관리자 회원 검색/대량 처리·모든 활동 이력 페이지·개인정보 열람/삭제 실행 도구는 다음 단계 개선 항목이며 DB 자료를 삭제하지 않습니다. 기관 수정은 admin_institution RPC가 지원하나 현재 관리 화면은 추가/요청 처리 중심입니다.

## 다음 실행 순서와 통과 기준
1. Docker 기반 격리 stack에서 migrations/Auth/RPC/Storage/Edge/Cron을 실제 연결하고 같은 권한 시나리오 통과. 비회원/타인/정지/관리자 전체 매트릭스와 CAPTCHA/OTP rate 제한 확인.
2. 승인된 오프라인 운영 export로 모든 issues 해결, 개수·관계·포인트·평점·파일 SHA256 대조, 비밀번호·OAuth 재연결 및 암호화 백업 격리 복원 통과. 사용자 자료는 Git/테스트 fixture로 쓰지 않음.
3. 별도 Preview+테스트 Supabase에서 메일/전화/파일·콜드스타트·3출처·장애/재시도·Free 사용량 관찰. 실제 발송/리소스 변경은 별도 승인 후.
4. 개인정보/전화/검수/탈퇴·백업 책임과 비용 예산 결정, 운영 체크리스트 통과 뒤 쓰기 중지→최종 대조→승격→smoke. 새 쓰기 개방 후 롤백은 재조정 절차를 반드시 적용.

구현 커밋: `39bb322` (이후 문서 커밋 별도). FE 동반 구현: `439ae2e`. 양쪽 브랜치 `refactor/cloudflare-supabase`. 원본 main: backend `416434f11468a14ddf0cb6c111165bef839cc9d8`, frontend `c61ca8fa1711614be2f374b8eab7bb89e8959e57`.

**긴급 운영 문제:** Perspective는 2026-12-31 종료 예정이며 기존 오류 시 true 반환은 운영 버전 확인 후 별도 hotfix가 필요합니다. 새 브랜치에서 제거한 것만으로 현재 AWS 문제가 해결되지 않습니다.
