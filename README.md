# 교회 통합 관리자 (최상위 관리자 1차)

설계: ai-devteam `docs/agent-handoffs/row160-addendum-admin-portal-design-20261213.md` (플랫폼 콘솔 부분만 1차 구현)

- 화면: 교회(목록·등록·운영 시작/비활성·앱 설정) · 사용 현황(앱별·교회별, 5 미만 가림) · 처리함(승인 요청·문의) · 작업 기록(추가 전용)
- 예시 화면(가짜 데이터, 저장 안 됨): `index.html?demo`
- 로그인: 구글(Firebase Auth, 매일 성경 앱과 같은 프로젝트). 허용은 `firestore.rules.platform` 의 최상위 관리자 UID 한 명
- 교회 간 격리: 이 화면은 교회 목록·집계·접수·기록만 읽는다. 성도·질문·개인 기록 항목은 저장 자체를 막는다(`policy.js containsPrivateField`)
- 무료 한도: 정적 사이트(GitHub Pages) + Firestore 소량 문서. 신규 유료 없음
- 시험: `node --test tests/*.test.mjs` · 로컬: `python3 -m http.server 8000`

## 켜기 위해 주인이 할 일 (한 번)
`firestore.rules.platform` 내용을 매일 성경 앱 `firestore.rules` 의 `documents` 블록 안에 붙이고 Firebase 콘솔 → Firestore → 규칙에서 게시. 그 전에는 로그인 후 "불러오지 못했습니다"가 나오고 예시 화면만 동작한다.

## 롤백
Pages 끄기 또는 저장소 비공개. 규칙 추가분은 다른 컬렉션(`platform*`)만 건드리므로 지우면 원상복구. 데이터 삭제 기능 없음.
