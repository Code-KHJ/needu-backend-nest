# 현재 스테이징 상태: 무발송 Hook 함수 등록 완료

지정된 신규 프로젝트 `bohcetkttusskhbtcbuy`에서 `auth-email` 함수 하나만 배포했습니다. [Actions 52572118341](https://github.com/Code-KHJ/needu-backend-nest/actions/runs/52572118341)의 check/deploy가 통과했으며 공개 GET은 `503 STAGING_DISABLED`입니다. 요청본문·OTP를 처리하거나 발송하지 않습니다. 배포 직후 Repository Variable `NEEDU_STAGING_ENABLED=false` 복구를 다시 읽어 확인했습니다.

- metadata/ref/name=`needu-staging`/ACTIVE_HEALTHY와 가입·전화·익명·외부OAuth 차단, origin 일치는 사전 GET 검증했습니다. Free 플랜/잔여 슬롯은 사용자 확인에 의존하며 결제 API로 검증하지 않았습니다.
- 이번 실행은 **DB migration, 다른 함수, 회원, seed, Storage, Cron 변경 없음**입니다. DB 암호의 실접속도 아직 검증하지 않았습니다.
- workflow의 `--auth-bootstrap-only` 상한은 원격 Auth가 바뀌어도 전체 DB 배포로 자동 전환하지 못하게 합니다. 후속 DB 배포 전 이 상한 변경과 합성 회원 권한 검증을 별도 검토합니다.
- 현재 남은 순서: Authentication → Auth Hooks → Send Email에서 아래 함수 URI 연결/활성화 → Email provider ON (Allow new users OFF 유지) → 읽기전용 preflight 재실행 → 잠긴 DB/Storage/Edge 배포 및 합성 계정 검증 → invited UI 검증. 현재 토큰 Auth config 권한은 읽기전용입니다. Mac 잠김으로 로그인된 Dashboard UI 작업이 차단되어 Hook 연결은 수행하지 않았습니다. 토큰 권한을 넓히거나 비밀값을 채팅으로 받을 필요는 없습니다.
- Hook URI: `https://bohcetkttusskhbtcbuy.supabase.co/functions/v1/auth-email`. 서명 secret을 UI에서 요구하면 staging Dashboard에만 입력하고 Git/대화에 남기지 않습니다. 현재 stub은 항상503이며 실제메일 성공검증이 아닙니다.
- Pages `closed` 상태는 유지합니다. `/preview` 합성 읽기전용 화면은 Auth/API/입력폼/저장 없이 별도 제공할 수 있습니다. 이 화면은 DB/Auth/이관 성공을 의미하지 않습니다.

이하 최초 준비 기록은 당시 상태이며 위 최신 결과를 우선합니다.

---

# 지정된 staging: 다음 수동 설정과 확인 순서

사용자 지정 Supabase ref는 `bohcetkttusskhbtcbuy`, Pages origin은 `https://needu-staging.pages.dev`입니다. `deployment/staging-target.json`과 GitHub Repository Variables에 반영했습니다. **ref 전달만으로 소유권·실제 프로젝트 이름·Free 요금제/잔여슬롯을 확인한 것은 아닙니다.** Supabase 자격증명을 읽거나 실제 DB/Auth에 연결하지 않았습니다. metadata 검증은 나중에 scoped token을 제공받은 guarded job에서 수행합니다. 프로젝트 이름은 현재 코드상 `needu-staging`과 정확히 일치해야 합니다.

## 완료된 항목

- GitHub `needu-staging` Environment 존재를 GET으로 확인했습니다. 최초 create 요청은412를 반환했고 이후 존재가 확인되어 PUT을 반복하거나 보호 규칙을 수정하지 않았습니다. 환경 생성의 인과관계는 단정하지 않습니다.
- 아래4개 Repository Variable을 **신규 생성**하고 다시 읽어 일치를 확인했습니다. 기존충돌값은 없었고 Secrets는 읽거나 변경하지 않았습니다.

| Variable | 현재 값 |
|---|---|
| `NEEDU_STAGING_ENABLED` | **`false`** |
| `SUPABASE_STAGING_PROJECT_REF` | `bohcetkttusskhbtcbuy` |
| `NEEDU_STAGING_ORIGIN` | `https://needu-staging.pages.dev` |
| `NEEDU_STAGING_ACK` | `SYNTHETIC_ONLY_NO_EXTERNAL_SEND` |

- 공개Pages HTTP200/CSP/nosniff를 확인했습니다. PC/모바일 각각 `/`, `/signup`, `/subscribe`, `/chat`가 모두 **NEEDU 테스트 환경 준비 중**이며 입력폼0·외부요청0·변경요청0·pageerror0입니다. 읽기전용 확인이었으며 가입/실메일/SMS 요청은 하지 않았습니다. 실제Cloudflare build commit·계정quota는 미확인입니다.

## 1. GitHub Environment Secrets 두 개만 직접 등록

[Backend Environments](https://github.com/Code-KHJ/needu-backend-nest/settings/environments) → `needu-staging` → Environment secrets → Add environment secret.

| Secret | 입력할 내용 |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | Supabase에서 **이 ref 하나만** 선택한 scoped PAT. GitHub 로그인토큰·anon/service_role 키가 아님 |
| `SUPABASE_DB_PASSWORD` | 이 신규프로젝트를 만들 때 정한 DB 비밀번호. 운영 MySQL 암호가 아님 |

값은 Dashboard에만 넣고 채팅/Git/명령인자로 전달하지 않습니다. DB암호를 모르면 기존프로젝트암호를 대입하거나 임의재설정하지 않습니다. 등록 후에도 enable은 **false 유지**합니다.

## 2. Supabase PAT scope와 프로젝트 확인

[Supabase Account → Access Tokens](https://supabase.com/dashboard/account/tokens)에서 scoped token을 생성할 때 Resource scope를 이 프로젝트 하나로 제한합니다. Legacy/account-full-access는 사용하지 않습니다. [공식권한표](https://supabase.com/docs/guides/platform/personal-access-tokens)를 기준으로 이 workflow의 최소 권한은 다음과 같습니다.

| 권한 | 수준/용도 |
|---|---|
| Project settings | Read only: 지정프로젝트 metadata/ref/name/health 확인 |
| Auth config | Read only: signup/provider/Hook/origin 안전설정 확인 |
| Edge Functions | Read and write: 지정된 무발송 함수와 files 배포 |
| Connection pooling | Read only: DB password 연결 metadata |

CLI3.8의 ref/default branch 해석에서 요구하는 경우에만 **동일 프로젝트 범위 내** Production branches Read only와 Projects(account-wide) Read only를 추가합니다. 공식CLIhelp는 이 권한들을 조건부로 표시하므로 실제 token 권한 검증 전 모두 필요하다고 단정하지 않습니다. account-wide라는 permission 이름과 Resource scope는 별개이며 프로젝트 선택은 계속 이 ref 하나여야 합니다. API key secrets/Auth signing keys/조직·결제·다른project 권한은 추가하지 않습니다.

이번 코드에서는 `supabase link`를 제거하고 `--remote=<정확ref>`를 직접 전달합니다. gateway JWT off는 원래함수config와 일치하도록 명시하며 files는 자체 getUser/RPC/RLS 검증을 유지합니다. 따라서 link를 위해 API key secrets를 넓게 읽을 필요가 없습니다. DB password로 실행하는 DDL은 PAT 권한으로 제한되지 않으므로 정확한ref/name/origin guard와 확인이 함께 필요합니다. 원격권한/CLI실행은 아직 미시험입니다.

Dashboard의 신규프로젝트 Overview/Settings에서 ref·실제이름·소유조직과 Free plan/슬롯을 직접 확인합니다. 다른프로젝트나유료프로젝트로보이면중단합니다. 코드가요금·카드·조직설정을변경하지는않습니다.

## 3. 신규 Supabase Auth를 먼저 잠금

[프로젝트 Authentication](https://supabase.com/dashboard/project/bohcetkttusskhbtcbuy/auth/providers) → Sign In / Providers에서 **Allow new users to sign up OFF**, Anonymous OFF, Phone 및Google/Kakao등 외부OAuth OFF로 둡니다. 아직 Hook이없으면 **Email provider도 OFF**로 두어 기본SMTP의복구/변경메일경로가열리지않게합니다. 기존운영OAuth/SMTP는변경하지않습니다. UI명칭이변경됐으면같은설정의설명과프로젝트ref를확인하고진행합니다.

[Authentication → URL Configuration](https://supabase.com/dashboard/project/bohcetkttusskhbtcbuy/auth/url-configuration):

- Site URL: `https://needu-staging.pages.dev`
- Redirect allowlist: 위origin의 `/auth/callback`, `/auth/confirm`, `/auth/recovery`, `/reset/password`만 정확히 등록. wildcard/운영도메인/다른Pages주소 제외.

이때 signup/Phone/Email OFF, Pages closed를 유지하고 실제가입·비밀번호복구·발송으로시험하지않습니다. 앱 DB의 `phone_policy=required`도 유지합니다.

## 4. Email Hook 최초 배포의 순환 의존성 해소

이전에는 'Hook이 이미 있어야 deploy 가능'하면서 'deploy가 Hook함수를 생성'하여 최초UI선택에서막힐수있었습니다. 코드에서 아래두단계로분리했습니다. **현재 enable=false이므로 어느단계도실행하지않았습니다.** Secrets/metadata/안전설정을확인하고별도배포승인을받기전에는켜지않습니다.

1. 향후 허용된 guarded job에서 Hook이OFF이고 Email provider도OFF이면 `auth-email` **503 무발송stub 하나만** 배포한뒤 종료합니다. link/DB migration/다른함수/계정/seed/Cron 변경은 없습니다. signup/OAuth/phone가열려있거나다른Hook목적지가있으면bootstrap도거절합니다.
2. 함수가생긴다음 [Authentication → Auth Hooks](https://supabase.com/dashboard/project/bohcetkttusskhbtcbuy/auth/hooks) → Send Email Hook을 **같은프로젝트**의 `auth-email`에연결·활성화합니다. URI는 `https://bohcetkttusskhbtcbuy.supabase.co/functions/v1/auth-email`입니다. UI에서HTTP방식/서명secret을요구하면새staging에만등록하고secret은채팅/Git에넣지않습니다. 현재stub은요청본문/OTP를처리하거나반환하지않으며항상503입니다. Resend키나SMTP는설정하지않습니다.
3. Hook이같은URI로활성화된것을확인한뒤 Email provider를ON으로되돌릴수있습니다. **Allow new users to sign up는계속OFF**입니다. 이후guarded실행만전체migration/privateStorage/잠긴함수배포로진행합니다. Hook의상태/URI가불명확하면멈춥니다.

[Send Email Hook](https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook)은built-in메일발송을대체합니다. stub의503은발송/인증성공이아니며실제OTP/메일흐름통과로표시하지않습니다. 계정작성/전화검증을가장하거나권한정책을완화하지않습니다. 이2단계는순수함수/가짜transport/명령계획테스트로검증했고실제Supabase UI/Hook연동은아직미검증입니다.

## 5. 잠긴 DB 준비 이후에도 공개 개방은 보류

새Edge의 `SITE_URL`, `ALLOWED_ORIGINS`는 이Pages origin만 사용합니다. 자동제공되는같은프로젝트키외운영키/메일/SMS키를넣지않습니다. 실제크롤러/검수공급자·메일·SMS·구독·Cron은비활성입니다. Full배포후에도초대allowlist는비어있고 `@example.invalid` 합성계정만명시적으로등록할수있습니다. 실제가입/실자료이관은하지않습니다.

Pages는 `VITE_STAGING_MODE=closed`를유지합니다. Supabase공개값을넣을때도 URL은`https://bohcetkttusskhbtcbuy.supabase.co`,anon/publishable만사용합니다. RLS/소유권/CORS/파일/초대계정·실패동작을별도검증한뒤에만invited개방여부를결정합니다. 무료가용성·휴면복구·운영탈퇴/보존정책·실제이관/오프사이트복원은별도출시조건입니다.

## Secrets 등록 후 읽기전용 사전점검

Secrets 이름·등록시각만 확인하며 값은 CLI/대화로 꺼내지 않습니다. enable=false일 때 추가한 `preflight` job은 scoped PAT만 주입받아 지정project metadata와Auth config를 **GET만** 수행합니다. DB password는 주입하지 않고 DB연결/배포/설정변경/발송도 없습니다. 원본Auth응답은로그에남기지않고검증boolean과고정blocker code만출력합니다. 잘못된프로젝트/401·403은중단하고, Auth 미설정은 `phaseWhenSeparatelyEnabled=blocked`로보고합니다. 보고서생성성공이배포허가를뜻하지않습니다. Free plan·token의모든다른scope·DBpassword실접속은이읽기점검으로검증하지않습니다.
