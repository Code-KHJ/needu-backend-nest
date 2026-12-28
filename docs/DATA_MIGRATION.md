# 이관·백업·복원·롤백

## 범위와 현재 한계
실제 DB·S3·회원·비밀번호·비밀을 읽지 않았습니다. 사용자 제공 운영 대상은 `needu_renewal`9.3MB, 과거 `needu`5.5MB, 테스트 `needu_renewal_test`7.8MB입니다. 도구는 운영 이름 외 입력을 거부합니다. 스키마는 `legacy/src/entity/*.entity.ts` 기준이므로 실제 DDL, DB timezone/collation, orphan/soft-delete, 업로드 공개 범위와 OAuth identities는 이식 전 소유자가 별도로 확인해야 합니다.

**이번 스크립트는 오프라인 계획과 loopback 리허설 도구입니다. 원격 production import를 지원하거나 실행하지 않습니다.** 실제 원격 이식기는 아래 대조를 통과한 뒤 별도 검토/승인하여 준비해야 합니다. 미해결 issues를 지워서 강행하지 않습니다.

## 안전한 순서
1. 운영 쓰기 중지/정적 점검 안내 시간과 담당자를 정하고 AWS를 그대로 유지합니다. 변경 전 DB dump와 S3 파일·메타를 **별도 암호화**하고 복원을 리허설합니다. 검증되지 않은 백업을 이유로 AWS를 지우지 않습니다.
2. 승인된 DB 관리 절차로 MySQL 스키마+데이터 dump와 read-only JSON export를 확보합니다. exporter는 이번에 운영에 연결하지 않았으며 각 테이블을 정확한 이름의 row 배열로 변환해야 합니다. 형식: `{ "database":"needu_renewal", "tables": { "user": [...], "corp": [...] } }`. 보관 장소는 작업 트리 밖, 권한700/600, 출력 로그에는 개인정보를 남기지 않습니다. 원본26테이블 이상과 알 수 없는 테이블도 archive에 모두 보존합니다.
3. `migration:plan`으로 오프라인 매핑과 issues를 생성합니다. ID는 UUIDv5(namespace 고정), 기관 bigint 유지, date-only와 timestamp를 구분하고 timezone 없는 시각은 KST 가정입니다. 운영 timezone 증거로 가정 검증이 필요합니다. 비밀번호는 bcrypt 형식만 허용합니다. 합성 bcrypt의 Auth admin password_hash import와 실제 로그인은 로컬에서 통과했으나 운영 해시 종류/인코딩은 별도 확인해야 합니다. 평문 비밀번호 복구/임의 초기화는 하지 않습니다.
4. Auth email_confirm=false, 전화 재인증, 약관/마케팅 재동의, admin 자동 부여0. 기존 Google/Kakao 공급자 ID와 이메일 충돌은 명시적인 본인확인/연결 절차를 설계한 뒤 처리합니다. 같은 이메일이라는 이유로 임의 병합하지 않습니다. 해시 호환이 안 되면 소유자 승인된 비밀번호 복구를 사용합니다.
5. HTML은 스크립트/iframe/style를 제거한 텍스트와 HTTPS 링크로 변환합니다. 기존 이미지·프로필 URL은 issue로 보류하며 파일 manifest와 새 소유자 경로에 연결합니다. 글자 수/필수 경력/미확인 FK·중복 닉네임·신고 target 타입 차이 등도 리허설에서 해결해야 합니다. 신고는 타입 값의 실제 분류가 미확인이어서 현재 모든 행을 보류합니다. 원문은 별도 암호화 archive에 보존하며 자동 폐기하지 않습니다.
6. activity_type 실제 point와 activity_log 합계, accepted/weekly 관계, 작성·삭제 시 지급 회수를 대조합니다. 중복 반응은 하나로 정규화하되 issue로 검토합니다. 중복 포인트 key는 자동 합산/폐기하지 않고 중단합니다. 구독은 자동 confirmed 처리하지 않습니다.
7. 격리된 native 또는 Docker 로컬 Supabase에서 dry run → 제한된 --apply → 재실행 멱등성 → 대조를 수행합니다. Auth 생성과 SQL transaction은 분리라 SQL 실패 시 Auth만 남을 수 있습니다. 운영 자동 롤백으로 오인하지 마세요. 로컬 리셋/같은 ID 재시도로 복구하고 결과를 확인합니다. 무조건 ON CONFLICT 건너뛰기로 대조를 대신하지 않습니다.

```sh
npm run migration:plan -- --input /보호된경로/export.json --out /보호된경로/plan.json
npm run migration:rehearse -- --input /보호된경로/plan.json
# --apply는 LOCAL_DATABASE_URL/LOCAL_SUPABASE_URL/LOCAL_SUPABASE_SERVICE_KEY의 loopback만 허용
npm run migration:rehearse -- --input /보호된경로/plan.json --apply --confirm-target http://127.0.0.1:54321 --backup-proof /보호된경로/proof.json
npm run migration:verify -- --input /보호된경로/plan.json
```

## 파일·메타 이관
현재 알려진 최신 객체109개/46.1MB는 사용자 제공 집계입니다. 버전/삭제 마커·누락·비공개 범위는 미확인입니다. 승인된 파일 export에 object key/version, content-type/cache-control/content-disposition, 크기, 독립 SHA256, 원본 owner/참조 URL을 함께 기록합니다. S3 ETag를 SHA256으로 간주하지 않습니다. 필요하지 않은 오래된 버전도 먼저 보존 정책을 결정합니다.

manifest 배열 각 행은 `key, bytes, sha256, contentType, targetBucket(avatars|community), targetPath(UUID/파일명)`입니다. 기존 공개 URL은 새 소유자와 private bucket 경로로 바꾸고 DB avatar_path/attachments에 반영합니다. 인증 없는 글의 공개 첨부는 **published post 참조가 있을 때만** Storage 정책이 허용합니다. 10MB 초과/HTML/SVG/소유자 미확인 파일은 임의 공개하지 말고 예외 계획을 확정합니다. 메타데이터 중 contentType 외 복원은 별도 확인 항목입니다. 로컬 등록 도구에도 일100개100MB·총800MiB 보호 한도가 적용되므로 대량 이관 예외는 운영자 승인된 별도 절차가 필요합니다.

```sh
npm run media:verify -- --root /보호된경로/objects --manifest /보호된경로/manifest.json
npm run media:rehearse -- --root /보호된경로/objects --manifest /보호된경로/manifest.json
# local --apply: 기존 대상 checksum 대조 후 건너뛰기, overwrite 금지
npm run media:rehearse -- --root /보호된경로/objects --manifest /보호된경로/manifest.json --apply
```

## 대조·복원 합격 기준
테이블별 원본/신규/보류/삭제보존 수가 모두 설명되고 orphan0, unique충돌0, 검수 상태·작성자·글/댓글/채택·경력 FK 일치, 사용자별 포인트 합계 차이0, 기관/종류별 평점 재계산 차이0이어야 합니다. 대표 한국어/emoji/줄바꿈·중복메일·날짜·zero date·decimal·bcrypt 로그인/복구·OAuth 연결을 확인합니다. 파일은109라는 기대 집계와 승인된 최종 export의 실제 manifest 각각을 대조하고 전 객체 개수/합계 bytes/SHA256/참조와 비공개 접근 차이를 확인합니다. 어느 하나라도 실패하면 cutover를 보류합니다.

## 암호화된 두 백업과 복구
[Supabase 백업 문서](https://supabase.com/docs/guides/platform/backups)에 따라 DB 백업은 Storage 객체 본문을 포함하지 않습니다. Free에서는 별도 DB export/파일 보관과 복원이 필요합니다. 아래 도구는 **이미 승인해 확보한 파일**만 처리합니다. 운영 DB dump/S3 수집을 자동 수행하지 않습니다.

```sh
# NEEDU_BACKUP_PASSPHRASE는 비밀 저장소/대화형 셸에서 주입; 명령 인자/커밋/로그에 쓰지 않음
npm run backup -- encrypt --input /보호된경로/db.dump --out /별도보관/db.enc
npm run backup -- encrypt --input /보호된경로/objects.tar --out /별도보관/objects.enc
npm run backup -- decrypt --input /별도보관/db.enc --out /격리복원/db.dump
npm run backup -- decrypt --input /별도보관/objects.enc --out /격리복원/objects.tar
```

AES-256-GCM 인증/무작위 salt·IV/scrypt, 출력600/기존 파일 덮어쓰기 금지. 비밀번호16자 이상, 키와 archive 분리 보관. 원본 DB dump 형식에 맞춰 격리 MySQL에 복원 → plan → 격리 Supabase 리허설, 객체 archive는 격리 경로 해제 후 manifest 재검증을 수행합니다. tar는 신뢰하는 자체 archive만 사용하고 경로 탈출을 점검합니다. 암호화 성공만으로 복원 검증 완료가 아닙니다. 백업 보관 기간/삭제 담당/오프사이트 암호화 사본, 목표 RPO24시간/RTO4시간(제안값)을 사용자와 확정해야 합니다. 자동 오프사이트 백업 스케줄은 별도 보관 장소 결정 전 미구현입니다.

## 전환과 롤백
1. 최종 쓰기 중지 후 새 export·파일 manifest·대조, 새 Supabase 상태 스냅샷·암호화 백업을 남깁니다.
2. Cloudflare Pages의 승인된 빌드를 승격하고 Auth callbacks/공개 검색/회원 쓰기/권한/메일·SMS/공모 작업 smoke를 수행합니다. AWS를 즉시 종료하지 않습니다.
3. 새 시스템 **쓰기 개방 전** 오류면 Pages의 보관된 이전 artifact와 기존 origin으로 되돌리고 AWS 쓰기를 재개합니다. 신·구 이중 쓰기는 하지 않습니다.
4. 새 시스템 쓰기 개방 **후** 롤백은 새 게시글·회원·파일을 먼저 암호화 export하고 재조정해야 합니다. Postgres→MySQL 역이관기는 이번에 구현하지 않았으므로 AWS 단순 전환만 하면 새 자료가 유실됩니다. 긴급 시 새 쓰기를 중지하고 안내/복구 또는 승인된 수동 재조정을 진행합니다.
5. Cloudflare 배포 보관은 무제한이 아니므로 승인한 dist artifact/커밋과 설정 버전을 별도 보존합니다. DB destructive down migration은 제공하지 않고 전진 복구/검증된 별도 복원으로 처리합니다.

## 추가 구현·검증한 안전장치

`npm run integration:migration`은 **운영접속 없이** 합성 MySQL row JSON2회원·기관·리뷰/경력·글/댓글·채택/추천·포인트·구독을 계획30행으로 변환하고 실제 로컬 Auth/Postgres/Storage에 적용합니다. 실제 MySQL SQL dump 실행은 아니며 승인된 원본 수집기는 제공하지 않습니다. UUID 매핑·date/timestamp·원본 SHA·참조/포인트를 대조하고 두 번 적용해 일치30/누락0/불일치0을 확인했습니다. 의도적으로 바뀐 대상행/누락파일은 중단하며 overwrite하지 않습니다.

`media:map`은 source/plan/mapping JSON을 받아 exact sourceURL+legacy owner→private bucket/path를 **오프라인으로만** 매핑합니다. 알 수 없는 소유자·다른회원경로·중복매핑은 거절하고 해결한 URL issue만 제거합니다. comment 이미지·author 미확인·신고target은 자동삭제/자의적익명화하지 않고 출시 차단 issue로 남깁니다. HTML 원문·댓글 이미지 원본은 암호화 archive에 보존합니다.

```sh
npm run media:map -- --source /보호된경로/export.json --input /보호된경로/plan.json --mapping /보호된경로/mapping.json --out /보호된경로/mapped-plan.json
```

mapping 배열: `{sourceUrl,ownerLegacyId,bucket:"avatars"|"community",path:"<mapped UUID>/파일명"}`. 계정/본문/첨부 소유자 대조 후에만 해제합니다. 기존10개초과 갤러리는 보존한 경로의 subset 편집만 허용하며 새 업로드 제한은 유지합니다. imported profile은 policy_accepted=false로 유지하여 약관 재동의 전 avatar 공개를 막습니다. 가져온 댓글의 **과거 알림/검수outbox를 생성하지 않는** transaction guard를 추가했습니다. source table 이름/컬럼/PK allowlist, role/email확인/마케팅동의 import 금지, profile/Auth 일대일 검사를 적용합니다.

### 쓰기 전 백업 증거

local --apply는 명시 목적지확인과 DB/파일 **분리된** 암호화 archive의 SHA·복원완료·24시간이내 시각·environment/local destination·source checksum·plan SHA가 일치한 proof를 요구합니다. 필요한 예시는 `scripts/integration/migration.ts`의 proof 생성부를 참고하세요. 이 gate는 운영자 실수 방지이며 승인/실복원 증거를 독립 인증하는 장치가 아닙니다. Auth API와 DB transaction은 원자적이지 않습니다. 동일ID·이메일의 미확인Auth만 남는 경우를 점검하고 재실행하며 기존 verified 상태를 임의 부여하지 않습니다.

원격 계획검토용 `migration:simulate -- --input ... --target ... --backup-proof ... --validation ...`은 명시 `simulate:true,allowRemote:true`, environment staging/production, project ref 일치, schemaVersion6·unresolved0 검증보고서와 proof를 검사합니다. **networkRequests0/writesPerformed0, --apply 거절**이며 production 검증완료를 주장하지 않습니다. 실제 원격 transport는 이번 승인범위 밖으로 제공하지 않았습니다. 차후 구현은 같은 gates와 승인된 export·대상 preflight/관리역할/별도backup·쓰기전대조를 유지해야 합니다.

### 실제 복원 리허설 범위

- 실제 pg_dump(public RPC/객체ACL + private/auth/storage) → AES-GCM → 복호화 SHA 일치 → 새 합성 DB 복원 → private 테이블별 개수/본인 RLS/read RPC/anon service금지·service_role허용을 확인했습니다.
- 관리 role/default ACL·extension·Vault/secret/프로젝트 설정은 dump만으로 복원되지 않습니다. 관리역할 membership 제약 때문에 **DEFAULT ACL TOC만 제외**, 실제 객체 ACL은 복원했습니다. 운영복구는 공식 플랫폼 프로비저닝/역할권한과 새 프로젝트Auth/API 연결 확인을 추가해야 합니다. 이 시험은 전체 Supabase cloud disaster recovery 완료가 아닙니다.
- 변경 전 **목적지 Storage 전체 합성 객체**를 읽기 전용 snapshot해 별도 암호화하고 임시 private restore bucket에 복원 후 SHA를 모두 비교했습니다. 원본2PNG도 별도 파일archive 복원/manifest검증 후 실제 avatar/community에 두 번 복사하고 SHA·공개권한을 대조했습니다. 복원 bucket만 제거했으며 원본자료를 삭제하지 않았습니다.
- 리허설 file archive는 제한100MB의 JSON/base64 형식입니다. 대규모 production용 streaming exporter가 아닙니다. 알려진46.1MB도 실제 버전/메타·네트워크 실패/재시도/중단재개는 승인된 export로 재검증해야 합니다. contentType 외 메타/오프사이트 스케줄·키보관·RPO/RTO는 여전히 소유자확정 사항입니다.

탈퇴·보존 기간/법정 보존·본인확인/익명화 정책은 임의 가정하지 않습니다. 정책·담당자·실행기 검증 전 account_requests의 수동접수만으로 자동탈퇴 완료를 안내하거나 운영전환하지 않습니다.
