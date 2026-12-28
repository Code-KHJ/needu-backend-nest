# 3차 무료 staging 사전 확인 및 재개 지점

**후속 변경:** 사용자가 GitHub 신규브랜치 push와 API토큰/Secrets 방식 전환을 승인했습니다. 현재 우선 절차는 [GITHUB_STAGING](GITHUB_STAGING.md)이며 아래 잠금/CLI로그인 기록은 당시의 이력입니다.

2026-12-28. 사용자는 기존 Cloudflare/Supabase 계정으로 **새 무료 staging 프로젝트** 생성·구성·합성 시험을 승인했습니다. 기존 운영자원 변경/삭제, 실제 회원자료/파일 이관, 운영 DNS/OAuth/AWS, 유료 전환/카드등록, GitHub push는 금지입니다.

## 실제 확인 결과

- 맥미니 attach와 터미널 연결은 성공했습니다. 양쪽 `refactor/cloudflare-supabase` 작업트리는 시작 시 깨끗했습니다.
- 기존 CLI 인증 확인은 원본 `.env`를 읽지 않는 새 임시 cwd와 필요한 항목만 전달한 환경에서 수행했습니다. Supabase `projects list --output json`: exit1, `Access token not provided`. Cloudflare Wrangler4.177.0 `whoami`: `You are not authenticated`.
- CUA 기존 브라우저/앱 확인 결과: **Mac is locked and automatic unlock could not unlock it**. Mac의 수동 잠금 해제가 필요합니다. 비밀번호·토큰을 채팅으로 요청하거나 탐색·출력하지 않았고 잠금을 우회하지 않았습니다.
- 계정/조직/무료슬롯/현재요금제/동의화면을 확인할 수 없어 **클라우드 프로젝트 생성0, 원격설정변경0, 배포0**입니다. 테스트 URL은 없습니다. 로그인되지 않은 CLI가 제안한 임시 preview account도 생성하지 않았습니다.
- 이 단계의 공개URL PC/모바일·CORS·RLS/Auth·Storage/Edge/Cron 시험은 미실행입니다. 2차 로컬 통과 기록으로 대체하지 않습니다.

## 공식 문서로 확인한 조건

- [Supabase billing](https://supabase.com/docs/guides/platform/billing-on-supabase): Free2프로젝트는 Owner/Administrator로 참여한 **모든 조직 합산**, paused프로젝트는 제외입니다. 기존프로젝트를 pause/삭제해서 슬롯을 만들지 않습니다. 유료조직에서 새프로젝트를 만들면 비용이 날 수 있어 org plan을 먼저 확인해야 합니다.
- [Supabase pricing](https://supabase.com/pricing): Free DB500MB·파일1GB·일반전송5GB와cached5GB 별도·MAU5만·비활동1주후휴면. 실제계정 잔여량은 미확인입니다. Cron으로 휴면방지/무료운영을 보장하지 않습니다.
- [Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/): 사전build 폴더를 Wrangler 또는dashboard로 업로드할 수 있고 GitHub push가 필요하지 않습니다. Direct Upload프로젝트를 나중에Git integration으로 전환할 수 없으므로 staging을 별도로 생성합니다. Workers Static Assets 권고가 있어도 이번 확정 Pages설계를 임의변경하지 않습니다.
- [Pages Preview protection](https://developers.cloudflare.com/pages/configuration/preview-deployments/): preview는 기본공개이고 Access설정은 preview주소만 보호하며 기본 `<project>.pages.dev`/custom domain은 그대로입니다. 보호되지 않은 기본URL에 실제app artifact를 먼저 배포하지 않습니다.
- [Cloudflare Zero Trust Free](https://www.cloudflare.com/plans/zero-trust-services/):50사용자/$0요금표를 확인했습니다. 계정의기존활성화·카드/약관요구 여부는 미확인입니다. 카드/유료/새약관동의가 필요한 경우 중단합니다.
- [Send Email Hook](https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook)은 built-in메일발송을 대체할 수 있습니다. 기본SMTP를 그대로 둔 채 signup UI만 숨기는 것은 외부발송차단이 아닙니다.

## 잠금 해제·정상 로그인 후 순서

1. 기존 업무용브라우저의 Cloudflare/Supabase 로그인·조직·권한을 확인합니다. 로그인/MFA/관리자승인·새credential입력이 필요하면 해당서비스의 단계만 인계하며 키/암호를 채팅/Git에 넣지 않습니다. 터미널전역이나root .env에서 키를 찾지 않습니다.
2. 실제Free조직·합산슬롯·기존요금과무료약관을 확인하고 기존자원은 그대로 둡니다. 신규이름 후보는 `needu-staging`이며 중복이면 날짜suffix를 붙입니다. 프로젝트가 이미 생성된 중단 상황이라면 이름/ref로 존재를 확인한 뒤 이어가며 중복생성하지 않습니다. 이 사전확인 시점에는 생성0입니다.
3. **공개하기 전** staging 전용가입차단·초대된합성계정만접근·비회원write거절을 서버에서 검증합니다. 실제 `.invalid` 합성계정 생성은 발송없는 admin create 절차만 사용하고 실제회원은 넣지 않습니다. 기본 phone_required는 유지하며 합성계정fixture의 검증상태와실OTP시험을 명확히 구분합니다.
4. Auth built-inSMTP를 사용할 수 없게 안전한 no-send Hook/차단을 먼저 설정·음성시험합니다. OAuth/실메일·SMS·뉴스레터·외부검수/실사이트crawl은 미설정·차단 상태로 명시합니다. 가입차단만으로 비밀번호복구/이메일변경·구독·알림의 외부발송이 차단되지 않습니다. 비밀/OTP를console·공개DB에 저장하지 않습니다. 외부Hook·알림·실사이트Cron을 켜지 않습니다.
5. 새 Supabase만 식별하는ref/환경gate를 둔 적용절차로6migration/RLS/privateStorage/Edge를 구성합니다. 합성크롤러/예약시험은 staging전용fixture 응답과로그를 쓰고 실제출처/provider에 보내지 않습니다. Cron은 목적지/작업범위를 확인하고 제한된시험 후 정상상태를기록합니다.
6. 새 Pages빈프로젝트에 preview Access를 가능하면무료로설정하고 **preview와기본URL 모두의 비인가차단**을 확인합니다. 기본URL은서비스미공개 안내만 두거나별도로보호합니다. Access구성에카드/새약관이필수면중단하고, 서버에서합성초대계정만허용하는대안이충분한지검토합니다. URL난독화·noindex만으로접근제한이라고표시하지않습니다. 회원가입/발송UI도staging상태를알리되서버차단을대체하지않습니다.
7. GitHub push없이 Direct Upload합니다. 공개값은anon/publishable URL/key뿐,서버/Access키·OTP·DB비밀번호는private설정만사용합니다. origin/CORS/CSP/redirect는정확한새origin만허용하고 wildcard운영설정을바꾸지않습니다.
8. 공개staging사용자진입점의 PC/모바일,미인증/타인/정지/관리자,signup거절/외부발송0,리뷰·글·첨부·댓글/검수·기관수정,Auth콜드스타트/CORS/직접URL/헤더,합성Cron을검증합니다. 기존loopback전용테스트의guard를제거해임의원격을허용하지않고 새stagingref가드가있는별도driver를준비합니다.
9. 생성된project이름/ref·URL·Free계정화면확인·잔여quota·접근보호범위·시험실패/미검증·중단/재개지점을비밀없이기록합니다. 실제로그인provider·메일/SMS·운영스키마/이관·보존/탈퇴·오프사이트복원·휴면복구는운영출시조건으로남깁니다.

## 컴퓨터 재연결 정보

환경 ID: `ccarenv_b64_Y2NhcmVudl82YWMzNDMxNGU3ZTg4MTkxYTFlNDk4MGI4N2YxNjgzYQ`.
재개시 같은 환경에 strict_match=true로 attach하고 Mac잠금/로그인과 양쪽Git상태부터 확인합니다. 대기중인원격쓰기작업은 없고 재개지점은 **기존브라우저로그인 및 무료조직/슬롯확인**입니다. 상위담당자 알림tool은404(Action not found)를 반환하여 이문서/최종보고로인계합니다.
