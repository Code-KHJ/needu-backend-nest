# GitHub Actions + Cloudflare Git 연동 staging

**현재 지정값과 다음단계는 [STAGING_NEXT_STEPS](STAGING_NEXT_STEPS.md)를 우선합니다.** ref `bohcetkttusskhbtcbuy`, origin `https://needu-staging.pages.dev`를 반영했고 Environment/Variables를 확인했습니다. enable은false이며 소유권·Free plan은미검증입니다.

2026-12-29 검증(승인2026-12-28). 기존 main/AWS를 보존하고 **새 `refactor/cloudflare-supabase` 브랜치만 같은 origin에 일반 push**하는 승인에 맞춘 절차입니다. PR merge/force push/기존 ref·remote URL 변경은 하지 않습니다. 이전 Direct Upload 계획 대신 사용자가 Pages Git 연결을 수행합니다. 원격 프로젝트 생성·Secrets/Variables 등록·Cloudflare 연결은 이 코드 변경만으로 완료되지 않습니다.

## 지금 코드가 하는 일

- `.github/workflows/staging.yml`: backend의 정확한 저장소/브랜치 push에서 CI64테스트·Edge5개·tracked history의 알려진 비밀 패턴을 검사합니다. 배포는 기본 비활성입니다. main/다른브랜치/fork에서는 배포하지 않습니다. 기존 `check.yml`은 PR/수동 검사뿐이고 AWS 배포는 활성 workflows에 없습니다. `legacy/workflows/*.disabled`는 실행되지 않습니다.
- Repository variable `NEEDU_STAGING_ENABLED=true`일 때만 `needu-staging` environment 배포 job을 검토합니다. Secret이 없으면 배포script는 네트워크/CLI 없이 skip합니다. 단, enable을 켜고 실제 Secrets도 제공했다면 나머지 gate의 오류는 실패로 표시합니다.
- `deployment/staging-target.json`의 사용자지정 ref와 origin은 Repository Variables와 정확히 일치해야 합니다. 현재 지정값을 반영했지만 metadata/요금/소유권 검증과 Secrets 확인은 별도입니다. 프로젝트 이름은 정확히 `needu-staging`, mode는 `synthetic-only`입니다. 운영 ref를 넣지 않습니다.
- 실제 metadata의 ref/name/healthy와 Auth 가입차단·전화/OAuth/익명signin 비활성·정확한 Pages origin/redirect를 **쓰기 전에** 확인합니다. full 배포는 자기프로젝트 no-send Email Hook이필수이고, 최초bootstrap은 Email provider OFF일때그stub하나만만들고 DB변경없이종료합니다. API응답에는 비밀이 있을 수 있어 출력하지 않습니다. scoped token의 prefix만으로 실제 scope를 증명할 수 없으므로 Dashboard에서 프로젝트범위를 확인해야 합니다.
- 새 임시 artifact에만7번째 staging overlay를 추가합니다. `private.staging_members`의 **명시적으로 초대한 `@example.invalid` 합성계정**만 RPC/회원쓰기/파일조회가 가능하고 allowlist는 처음에 비어 있습니다. 실제계정·공개회원가입·seed/import를 생성하지 않습니다. `phone_policy=required`는 유지합니다.
- artifact에서 메일/SMS/구독/automation Edge는503 비활성 응답입니다. files는 기존 인증·소유권·제한을 유지하고 fetch를 해당 staging Supabase origin으로만 제한하며 redirect는 거절합니다. 실사이트·Resend·SMS·검수 전송은 차단합니다. Cron 설치·Vault키·provider credentials 등록·이관은 하지 않습니다. **이것은 초대 테스트 준비용 잠긴 배포이며 완전한 크롤러/메일 시험 환경이 아닙니다.**
- Supabase CLI3.8.0의 `db push --remote=<정확ref> --skip-vault`, 명시된5개 함수 `deploy --remote=<정확ref> --use-api`만 실행합니다. reset/prune/delete/자동프로젝트생성/운영config push가 없습니다. 작업폴더의 실제 `.env`는 복사/로드하지 않습니다. CLI secret/raw응답을 로그/아티팩트로 올리지 않습니다.

## 사용자 설정 순서

### 0. GitHub push와 실제 CI 확인 완료

사용자의 `gh auth login`/`setup-git` 완료 후 `Code-KHJ` 인증을 토큰출력없이 확인했습니다. 승인된 두 origin에 `refactor/cloudflare-supabase`만 일반 push했고 원본커밋 그대로 새원격branch를 생성했습니다. main/remoteURL/기존branch는 그대로입니다. 최초 원격HEAD는 backend `bb8b20b`, frontend `ae75a97`이며 이후 이 상태를 바로잡는 문서커밋만 추가합니다. 앞선 인증실패 기록은 과거이력입니다. 재로그인하거나 토큰을 채팅에 보낼 필요가 없습니다.

[Backend 실제 CI](https://github.com/Code-KHJ/needu-backend-nest/actions/runs/52556010115)는 check 성공·deploy **skipped**, [Frontend 실제 CI](https://github.com/Code-KHJ/needu-frontend-react/actions/runs/52555972070)는 build/보안/PC·모바일 E2E/production smoke 성공입니다. 근거는 `docs/validation/github-push-success.json`에 있습니다. 최종remoteHEAD와 문서커밋 후 CI는 작업보고를 따릅니다. 클라우드 프로젝트/무료슬롯/실사용 경로 검증은 아직 완료되지 않았습니다.

이제 Cloudflare Git 선택목록에서 새브랜치를 연결할 수 있습니다. GitHub 인증은 Supabase용 Environment Secrets와 별개이며, 아래의 정확한 새project ref·enable·Secrets 없이는 배포하지 않습니다. GitHub PAT/CLI토큰을 Supabase Secret으로 잘못 등록하지 않습니다.

### 1. 새 Supabase Free 프로젝트

기존 Dashboard에서 **Free 조직·실제 잔여슬롯**을 확인하고 새 `needu-staging` 프로젝트를 만듭니다. Free2개는 Owner/Administrator인 모든 조직 합산이며 기존프로젝트를 pause/delete해서 슬롯을 만들지 않습니다. 유료조직·카드등록/약관동의가 필요하면 진행을 멈춥니다. 요금/슬롯은 아직 실제계정에서 확인하지 않았습니다.

### 2. Cloudflare Pages를 먼저 closed로 연결

프론트 저장소의 `docs/GITHUB_STAGING.md` 순서대로 새 Pages Git 프로젝트를 만듭니다. **Production branch `refactor/cloudflare-supabase`, preview builds 비활성(다른 branch/main 제외)**, Node22·`npm run build`·`dist`입니다. 처음부터 `VITE_STAGING_MODE=closed`를 넣어 공개주소에는 입력폼 없는 준비 안내만 표시합니다. 이때 Supabase 공개키를 아직 넣지 않아도 됩니다. 기본 `.pages.dev` origin을 확보합니다. 신규프로젝트 외 DNS/도메인은 바꾸지 않습니다.

### 3. 새 Supabase의 Auth만 안전 설정

아래는 새 staging 프로젝트에만 사용자가 적용합니다. 기존 운영 OAuth나 Auth를 수정하지 않습니다.

- 신규가입/anonymous signin/전화 공급자/Google·Kakao 등 OAuth를 비활성화합니다. 이메일+비밀번호 signin만 사용합니다.
- Site URL을 정확한 새 `https://<project>.pages.dev` origin으로, redirect는 그 origin의 필요한 경로만 지정합니다. wildcard/운영주소를 넣지 않습니다.
- 최초 Hook 연결은 STAGING_NEXT_STEPS의순서대로 Email provider OFF → 향후승인된무발송stub만bootstrap → Hook연결 → Email provider ON으로나눕니다. 현재enable=false이므로bootstrap도실행하지않았습니다. built-in SMTP를 그대로 두고 UI만 숨기면 복구메일 발송을 막지 못합니다. 실발송 요청으로 확인하지 않습니다. 실제 Resend/SMS credentials는 설정하지 않습니다.
- 함수 `files`용 환경값은 `SITE_URL`, `ALLOWED_ORIGINS`에 새 Pages origin만 넣습니다. 새 Edge의 자동 제공 Supabase 키 외 운영키/실메일키는 넣지 않습니다.

### 4. GitHub backend Secrets와 Variables

저장소 **Settings → Environments → `needu-staging`**에 아래 Secrets를 직접 넣습니다. 토큰/암호를 채팅·코드·명령인자에 쓰지 않습니다. 환경 protection을 사용하면 branch를 `refactor/cloudflare-supabase`로 제한합니다. 기존 환경을 수정하지 않습니다.

| Environment Secret | 값 |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | **새 staging 프로젝트 하나만** 대상으로 발급한 scoped PAT. account-wide Legacy token 금지 |
| `SUPABASE_DB_PASSWORD` | 위 staging DB의 비밀번호. 운영 MySQL/Supabase 암호 아님 |

[공식 PAT 문서](https://supabase.com/docs/guides/platform/personal-access-tokens)에 따라 scope를 project 하나로 제한합니다. Project settings/Auth config 읽기, 정확ref의 pooler metadata/기본branch 읽기 및 Edge Functions 쓰기 등 **CLI3.8.0이 요구하는 최소 권한**만 부여합니다. DB password 기반 DDL은 PAT의 DB권한 제한과 별개이므로 ref·name·environment 가드가 함께 필요합니다. API key secrets/조직·결제/다른project 권한을 무조건 추가하지 말고403이 난 필요 항목만 공식권한표/CLIhelp로 확인합니다. 프로젝트 scope가 없는 토큰으로 우회하지 않습니다.

Repository **Settings → Secrets and variables → Actions → Variables**:

| Repository Variable | 값 |
|---|---|
| `NEEDU_STAGING_ENABLED` | 처음 `false`. 아래 준비를 완료한 뒤에만 `true` |
| `SUPABASE_STAGING_PROJECT_REF` | 정확한 새20자리 ref. 커밋된 staging-target.json과 동일 |
| `NEEDU_STAGING_ORIGIN` | 정확한 Pages HTTPS origin, 경로/쿼리 없음 |
| `NEEDU_STAGING_ACK` | `SYNTHETIC_ONLY_NO_EXTERNAL_SEND` |

enable은 job 진입 전 평가하므로 **Repository variable**로 설정해야 합니다. Secrets는 `needu-staging` Environment에만 둡니다. ref는 공개 식별자라 검토 커밋/variable에 넣어도 되지만 Secret값은 절대 커밋하지 않습니다.

### 5. 대상 ref 검토 후 배포

정확한 신규ref가 확인되면 `deployment/staging-target.json`만 채워 커밋하고 같은 새브랜치에 일반 push합니다. Enable/Secrets를 준비하지 않은 push는 검사만 수행합니다. Enable=true 이후 push는 check 성공 후 잠긴 staging artifact를 배포할 수 있습니다. 현재는 사용자ref가반영되고 enable=false로설정되어 실제배포하지않습니다.

GitHub의 새 `workflow_dispatch` 파일은 default branch에 없으면 Run workflow 버튼/dispatch가 아직 등록되지 않을 수 있습니다. 이를 위해 main에 merge하지 않습니다. **브랜치 push CI를 사용**하고 이후 사용자가 정확한설정을 완료한 뒤 같은브랜치의 검토된 변경 push로 배포를 시작합니다. main/AWS용 Actions·Secret을 건드리지 않습니다.

### 6. 초대 테스트 개방은 별도 확인 후

DB/RLS/Storage/Edge·가입거절·기본URL/preview 보호와 CORS를 검증한 뒤에만 `VITE_STAGING_MODE=invited`로 바꿉니다. 합성계정은 새프로젝트에서만 admin create-user의 **발송없는** 절차로 생성하고 UUID를 `private.staging_members`에 명시 등록해야 합니다. 이 스크립트는 자동으로 계정을 만들거나 전화검증을 가장하지 않습니다. 비밀번호는 비밀저장소로 전달하며 공개README/채팅/fixture에 올리지 않습니다.

필수전화 정책 때문에 실제 전화검증 없이 글쓰기 시험은 막힐 수 있습니다. 로컬 fixture 검증과 cloud 실OTP는 구분하며 정책을 완화하지 않습니다. 메일/SMS/구독/실사이트Cron은 현재503이 정상입니다. 본 작업의 원격 Secrets/프로젝트/실웹시험은 미실행이며 운영출시는 기존 검증문서의 정책·원본이관·백업복구 조건까지 해소해야 합니다.

## 검증과 push 점검

로컬: `npm run check`(64), `npm run edge:check`(5), `NEEDU_STAGING_ENABLED=false npx tsx scripts/staging/deploy.ts`(네트워크0 skip), `npx tsx scripts/check-push-secrets.ts`를 확인했습니다. PGlite에서 생성된 overlay를 실제적용하고 비회원/비초대/실메일계정거절·초대합성계정허용·전화정책유지를 검사했습니다. 이 결과는 GitHub 실제CI/원격DDL 성공을 뜻하지 않습니다.

`check-push-secrets`는 HEAD와 origin/main 이후 각commit의 tracked blob만 검사하고 환경파일/알려진개인키·AWS/GitHub토큰·JWT/Bearer literal을 차단합니다. 실제 root .env·keychain/SSH비밀을 탐색하지 않으며 모든비밀을 탐지한다는 보장은 없습니다. 이미공개된main의 과거기록을 rewrite하지 않습니다.

초기 CLI HTTPS push dry-run은 인증 전 실패했으나, 사용자 인증 후 일반 push와 실제CI 성공을 확인했습니다. 최신remoteHEAD/CI상태는 최종보고를 기준으로 합니다. 기존 GitHub 앱의읽기/파일API권한이 로컬 Git전송 자격증명을 제공하는 것은 아닙니다. 원본 로컬커밋을 다른 API커밋으로 대체·재작성하여 push했다고 주장하지 않습니다.

구현커밋: backend `8dbb832`, frontend `9833891`. Actions3개는 공식checksum검증된 actionlint v1.7.12로오류0이었습니다. SSH도 공식GitHub host key를임시파일로검증한뒤시험했으나 publickey인증거절이며 기존SSH설정은변경하지않았습니다. Secrets와달리최초Gitpush인증은별도필요합니다. 재개시원격branch존재/HEAD를먼저확인한뒤일반push하고CI결과를확인합니다. 7번째overlay는첫staging bootstrap용이며첫성공이후에는기존migration을수정하지말고버전이증가하는새migration과staging가드를함께검증해야합니다.
