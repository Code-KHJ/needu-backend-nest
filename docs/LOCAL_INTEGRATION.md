# 실제 로컬 Supabase 통합 리허설

2026-12-28 Mac mini(macOS26.5.1/Apple Silicon,16GiB)에서 검증했습니다. Docker가 없어도 [공식 native runtime](https://supabase.com/docs/guides/local-development/docker-and-native-runtimes)을 사용할 수 있었습니다. Supabase CLI3.8.0을 공식 release SHA256으로 확인해 사용자 영역에 설치했습니다. 관리자 권한·계정 등록·약관 동의·유료 결제·시스템 설정 변경은 없었습니다. 이 runtime은 **experimental**이며 cloud 환경과 동일하다고 보장하지 않습니다.

## 재현 순서

Node22.24.0과 npm10.9.9를 사용합니다. 필요하면 `PATH="$HOME/.local/share/dev-runtime/bin:$HOME/.local/bin:$PATH"`를 설정합니다. 새 로컬 stack/합성 자료만 허용하며 기존 `.env`나 실제 provider 키는 넣지 않습니다.

```sh
npm ci
npm run local:install-cli
npm run integration:prepare
npm run integration:configure
# 별도 터미널: loopback 전용 합성 upstream, 실제 외부로 전달하지 않음
npm run integration:fixtures
# 원래 터미널
npm run integration:start
npm run integration:status
npm run check
npm run edge:check
npm run integration:core
npm run integration:auth
npm run integration:migration
# 옆 frontend 저장소에서
npm run check
npm run test:e2e
npm run test:integration
npm run test:production
npm run test:pages
# 종료: backend에서
npm run integration:stop
# fixture 터미널도 Ctrl-C
```

`prepare`는 migration/Edge/config의 allowlist만 새 임시 폴더로 복사합니다. linked project 또는 합성 marker 없는 폴더는 거절하며, 이전 stack이 실행 중이면 새 prepare를 거절합니다. 수정된 소스로 처음부터 재검증하려면 기존 stack을 먼저 stop하고 prepare/configure/start를 반복합니다. 임시 DB를 버리는 행동은 그 marker가 있는 합성 stack에만 한정합니다. 배포 대상 `supabase/`에는 fixture interceptor를 넣지 않습니다.

상태·합성 키·브라우저 fixture·백업/리허설 산출물은 `~/.local/share/needu-integration/` 아래 권한700/600으로 보관하며 Git에 넣지 않습니다. `status.json`/`browser-fixture.json` 전체를 출력하거나 공유하지 마세요. CLI 자체 cache와 state도 별도 SUPABASE_HOME에 둡니다. HOME은 변경하지 않고 telemetry/update notifier를 끕니다. 초기 native binaries 다운로드는 약1.7GB였으며 인터넷/여유 디스크가 필요합니다. stack stop은 합성 자료 보존이며, 임시 폴더의 수동 정리는 필요 자료를 확인한 후 수행합니다.

## 실제 실행 / 모의 응답 경계

| 실제 서비스/경로 | 시험 내용 |
|---|---|
| PostgreSQL17.12 + migrations6 + PostgREST16.8 | 실제 role/RLS/RPC·원자성/소유권·정지/관리자·확장 설치 |
| GoTrue2.200.0 + Mailpit1.31.3 | 가입·SMTP 메일 확인·PKCE·복구·암호 변경·phone_change 서버 verifyOtp |
| Storage1.112.34 + Edge1.83.0 | 업로드·서명URL·버킷 정책·avatar 동의·서명된 Auth Hook |
| pg_cron/pg_net/Vault | background tick → 실제 HTTP → Edge 응답, 설치6job·종료시 unschedule |
| Playwright Chromium PC/모바일 | 실제 로컬 Supabase와 로그인/가입/확인/전화/리뷰/글/첨부/댓글/관리자 |
| Wrangler Pages dev | production artifact, CSP/nosniff/프레임 정책, chat302/SPA, PC/모바일 |

Resend/Tason/Turnstile/외부 검수/크롤러3사이트 응답은 loopback4199 fixture입니다. 함수의 외부 요청은 allowlist fixture로 대체하고 다른 외부 목적지는 거절합니다. 브라우저 외부 요청도 차단합니다. 실제 이메일/SMS0, 외부 사이트 크롤링0, 운영 자료 접근0입니다. Mailpit은 로컬 수신함일 뿐 외부 발송이 아닙니다. OAuth 공급자 동의는 모의로도 성공 처리하지 않으며 미검증입니다.

Cron migration의 production HTTPS/project 검사에 loopback 예외를 추가하지 않았습니다. 테스트는 **합성 DB 안에서만** invoke_automation을 고정 loopback으로 교체하며 운영 migration은 그대로 검증합니다. 새 net response ID 이후의200응답을 확인하여 이전 성공을 재사용하지 않습니다.

## 확인한 로컬 문제와 해결

- `start --eager`는 functions가401을 정상 반환해도 native CLI readiness timeout이 있었습니다. `start --runtime native` 기본 lazy mode로 전환해 실제 요청으로 서비스를 깨운 후 전체 경로가 통과했습니다. sleeping 표시는 native lazy 상태이며 HTTP 기능 검증과 구분합니다.
- CLI3 config의 local_smtp 및 auth email/sms.enabled로 갱신했습니다. 전화 change Hook은 user.phone이 비어 있고 sms.phone/user.new_phone을 쓰므로 실제 signed Hook으로 수정·검증했습니다.
- 복원 대상의 기본 public schema와 dump schema가 충돌하지 않게 **새 합성 복원 DB에서만** 기본 public을 제거했습니다. 관리 역할 default ACL은 플랫폼 membership 없이는 복원 불가하여 TOC에서 제외하고 일반 객체 ACL/RPC/RLS를 실제 복원·검증했습니다. 관리 역할/default ACL·extension·Vault/환경 설정은 별도 플랫폼 프로비저닝 조건입니다.
- Pages wrapper는 dist와 wrangler.toml만 임시 폴더에 복사하고 XDG cache/config를 분리합니다. 기존 `~/.wrangler`가 있으면 읽지 않고 중단합니다. 로그인·deploy 명령은 없습니다.

## 이 결과로 증명하지 않는 것

Cloudflare CDN/실제 Supabase cloud·Free 휴면/부하·실메일/SMS/OAuth·실사이트 HTML·운영 스키마/개인정보 정책·승인된 운영 백업 복원은 별도 출시 조건입니다. 로컬 합성 MySQL row JSON은 실제 MySQL 서버의 SQL dump 복원이 아닙니다. 데이터 리허설 및 운영 gates는 [DATA_MIGRATION](DATA_MIGRATION.md), 결과는 [VERIFICATION](VERIFICATION.md)을 따릅니다.
