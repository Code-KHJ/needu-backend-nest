# NEEDU · Supabase backend

Cloudflare Pages + Supabase 전환을 위한 **로컬 기능 브랜치 구현**입니다. 운영 적용·데이터 이관 완료본이 아닙니다. 기존 main/AWS는 변경하지 않았습니다.

- DB/Auth/Storage/RLS/RPC/Edge/Cron: `supabase/`
- 이전 NestJS·MySQL/TypeORM·Redis·Python: `legacy/` (비교용 보존, 새 런타임에서 사용하지 않음)
- 순수 TypeScript 크롤러 3개, Resend 메일, 선택적 Tason SMS: `supabase/functions/`
- 오프라인 이관/암호화 백업/파일 대조·로컬 리허설: `scripts/`
- 합성 데이터 PostgreSQL 권한·업무/Edge 진입점 테스트: `tests/`

## 로컬 검증
Node 22.12 이상을 사용합니다. 기존 루트 `.env`를 읽는 도구를 실행하지 마세요.

```sh
npm ci
npm run check
npm run edge:check
npm audit
npm run local:prepare
```

local:prepare 명령은 환경 파일 없이 임시 작업 폴더에 Supabase 소스만 복사하고 실행할 명령을 출력합니다. Docker/Supabase CLI를 자동 설치하거나 서버를 실행하지 않습니다. 테스트는 PGlite PostgreSQL과 합성 Auth/Storage 스키마, 주입된 HTTP 응답을 사용하며 실제 메일·SMS·외부 크롤링을 실행하지 않습니다.

실제 native Supabase full stack 및 합성 인증·이관·프론트 연결 검증은 [LOCAL_INTEGRATION](docs/LOCAL_INTEGRATION.md)의 명령을 사용합니다. 관리자권한/Docker/계정 없이 사용자영역 CLI3.8.0으로 통과했으며 실제 provider·운영자료·원격프로젝트는 사용하지 않았습니다.

## 문서
- [기능·제품 변경](docs/PRODUCT_MAPPING.md)
- [구성·배포 준비 및 운영](docs/DEPLOYMENT.md)
- [데이터·파일 이관과 백업·복원·롤백](docs/DATA_MIGRATION.md)
- [보안·API 계약](docs/SECURITY_API.md)
- [검증 결과·남은 출시 조건](docs/VERIFICATION.md)
- [최초 기능 인벤토리](docs/IMPLEMENTATION.md)

`.env.example`에는 서버용 자리표시자만 있습니다. 서비스 키·OTP·회원 자료·백업은 Git에 넣지 않습니다. 원격 실행·push·배포는 이 브랜치에 자동화하지 않았습니다.

GitHub 신규브랜치 CI/CD와 Cloudflare Git연동 전환은 [GITHUB_STAGING](docs/GITHUB_STAGING.md)에 정리했습니다. 새 staging ref/enable/프로젝트범위 Secrets 없이는 배포하지 않고, 첫배포는 초대allowlist가 빈 잠금상태입니다. 원격push·CI실행 여부는최신작업보고를따릅니다.
