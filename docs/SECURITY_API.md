# 보안 경계와 API 계약

## 경계
`public.read(text,jsonb)`와 `public.command(text,jsonb)`만 브라우저 업무 API입니다. 사용자 UUID는 auth.uid()에서 읽고 client author/role/score/point 값은 신뢰하지 않습니다. private schema 미노출+RLS, 읽기 본인/관리자, 직접 쓰기 권한 없음, SECURITY DEFINER의 빈 search_path와 고정 SQL/JSON 인자를 사용합니다. service_* RPC는 service_role만 실행합니다. service key는 Edge와 별도 운영자에게만 있습니다.

리뷰는 기관/요약/평점만 공개하고 상세 장단점은 기여 회원/본인/관리자만 봅니다. 작성자 ID·경력·연락처는 리뷰 응답에서 숨깁니다. 게시글의 공개 작성자 닉네임/프로필은 유지합니다. 삭제·비공개/검수 자료는 본인/관리자만 조회하고 댓글은 공개 부모글 상태와 함께 검증합니다. 프로필 정책 동의/인증/계정 active/필수 전화 상태를 서버에서 확인합니다. 관리자 표는 user_metadata로 갱신할 수 없습니다.

## RPC 목록
- read: institutions/institution/reviews/posts/post/comments/me/activity/public_profile/public_comments/legacy/settings/admin/grants
- command: profile/attendance/save_review/save_post/save_comment/delete/like/accept/report/notification_read/request_deletion/request_institution/admin_member/admin_institution/admin_moderate/admin_report/admin_feature/admin_retry_job
- service: job claim/complete, publish_grants, outbox claim/finish, moderation_apply, subscription request/confirm, asset register/orphan/forget, cleanup

DTO는 FE `src/types.ts`, 실제 검증은 SQL 제약/command와 Edge의 입력 제한을 따릅니다. core SQL은 생성 후 변경 시 운영 DB에 덮어쓰지 않고 새 migration을 추가해야 합니다. `legacy` REST API와 경로·응답이 달라 구 프론트를 새 DB에 바로 연결하지 않습니다.

## 원자성/남용
작성/평점 재계산/경력/포인트는 DB transaction입니다. request UUID와 receipt로 응답 유실 재시도 생성 중복을 막습니다. 추천/채택/반응은 고유키와 행 잠금으로 중복/타인 수정을 방지합니다. command 입력64KB/회원분당30회, upload 일100개100MB·등록 자산 총800MiB 제한/버킷별 크기·magic 검사, HTTP 제한과 timeout이 있습니다. 분산 남용/IP별 quota는 플랫폼 CAPTCHA/Auth 제한을 함께 구성해야 합니다. 공개 읽기 DoS의 완전 방어/유료 초과 방지는 보장하지 않습니다.

## 검수
기본 rules는 연락처/위협/일부 욕설/과다 링크를 **pending**, script/javascript 형식은 blocked, 기본 규칙 통과는 published와 근거를 반환합니다. ML 동등성을 주장하지 않습니다. `moderation=external`은 먼저 pending/outbox로 보내고 allow/block만 상태를 바꾸며 timeout/잘못된 응답은 판단불가로 대기·관리자 노출합니다. 늦은 응답은 updated_at 버전 일치 시에만 반영합니다. 개인정보로 대기한 글을 외부 모델에 자동 전송하지 않습니다. 외부 provider는 사용자가 승인한 개인정보 처리·계약 확인 후 설정합니다. 관리자 승인/보류는 사유/audit를 기록합니다. Perspective 의존은 새 런타임에서 제거했습니다.

## 브라우저/파일/통신
본문 Markdown은 raw HTML을 실행하지 않고 URL을 HTTPS/내부 경로로 제한합니다. 원격 이미지를 본문에서 자동 로드하지 않고 private signed attachment로 제공합니다. Pages CSP/프레임 금지/nosniff/참조 정책을 포함합니다. OAuth PKCE, 정확한 복귀 경로, CAPTCHA, 보안 이메일 변경을 사용합니다. localStorage 기반 Supabase 세션은 SPA의 표준 방식이며 XSS 발생 시 노출 위험은 남으므로 HTML 실행 차단/의존성 검사/CSP를 유지합니다. MFA 관리자 정책과 사고 시 세션 폐기 절차는 운영 설정에서 확인해야 합니다.

로그는 공급자 secret/OTP/본문·메일·전화·원시 SQL 오류를 출력하지 않습니다. Hook은 서명/시간 검증, OTP는 Supabase verifyOtp만 사용하며 클라이언트로 반환하지 않습니다. Resend HTTP는 outbox ID를 idempotency key로 사용하나 공급자 보장 기간을 넘는 중복은 별도 운영 점검이 필요합니다. outbox 성공 시 payload를 비우고 성공30일/작업90일/receipt30일 보관 정리를 제공합니다. 개인정보 보관 기간은 실제 약관과 법적 검토에 맞춰 확정해야 합니다.

## 실제 통합에서 보강한 경계

`read activity`는 본인만 포인트100/알림50 단위로 페이지를 읽습니다. admin은 member_q와 각 목록별 페이지를 받으며 회원검색은 관리역할 확인 후 고정SQL 인자로 처리합니다. 관리자 타인글 수정은 원소유자파일 유지 여부를 검증하고 지급포인트는 원작성자에만 귀속합니다. public avatar는 active+policy_accepted를 요구하고 리뷰 기여회원도 verified/policy/phone 정책을 충족해야 합니다.

실제 GoTrue phone_change 서명 Hook의 `sms.phone`/`user.new_phone`을 사용하며 기존 `user.phone`만 보고 잘못된번호로 전송하지 않습니다. 서명/시간/서버 verifyOtp와 공급자 disabled fail-closed는 유지합니다. 테스트 전송은 전부 loopback fixture입니다.

이관은 계획allowlist/원본SHA/본인소유/동의재확인·목적지/DB와파일 복원proof를 요구하며 대상행의 불일치는 덮어쓰지 않습니다. bulk import의 과거알림 억제는 postgres/supabase_admin 직접세션의 transaction import_mode에만 한정하고 browser/JWT가 활성화할 수 없습니다. 원격은 simulation만 제공하며 백업proof가 사용자승인을 대체하지 않습니다.
