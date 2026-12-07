# CHANGELOG

모든 기능 추가·수정·오류 해결을 기록한다.
형식: 날짜 / 유형(Feat·Fix·Docs·Refactor·Chore) / 변경 파일 / 변경 내용 / 변경 이유 / 테스트 결과

---

## 2026-12-07 — Fix + Docs: 공유·P1 종합 점검, 합성 응답 순서 버그 수정

- **유형**: Fix (P1), Docs
- **변경 파일**: `script.js` / 문서: `STATE.md`, `CLAUDE.md`, `CHANGELOG.md`, `docs/HAIRSTYLE_VIRTUAL_TRYON.md`(18-1·18-2), `docs/SHARE_PRIVACY_REVIEW.md`(10-8), `docs/TEST_PLAN.md`(2-3), `docs/FINAL_REPORT_NOTES.md`
- **변경 내용 (코드)**: `runHairstyleSynthesis()`에 요청 번호(`aiSynthRequestSeq`) 비교 — 최신 요청이 아닌 응답·오류는 화면에 반영하지 않음. 전송 여부·내용·동의 확인은 변경 없음.
- **변경 이유**: A 스타일 합성 중 창을 닫고 B를 고르면, 늦게 도착한 A 응답이 B 결과 화면을 덮어 고르지 않은 스타일이 표시됨 (자동 테스트로 재현).
- **변경 내용 (문서)**: 검증 수준 요약표(STATE 0장), 링크 공유 미운영 확정, 참고 사진 23장 육안 점검 결과, 캐시 설계 검토(구현 안 함), 새 발견 문제 #15~#19.
- **변경하지 않은 것**: P0 동의, 얼굴형·피부톤 분석, 추천 알고리즘, Gemini 모델, `functions/index.js`, Firebase 설정, 참고 사진 파일.
- **테스트 결과**: 종합 점검 18/18(2회), P0 26/26, 공유 SH-1~5 35/35(링크 공유를 테스트 브라우저에만 켜서 재현). 실제 Gemini·배포 사이트·실제 휴대폰 미실시.
- **커밋**: 2026-12-07 P1 변경과 함께 커밋·푸시 ("feat: add AI hairstyle preview for alternative styles"). 커밋 직전 테스트 재실행: P0 26/26, 공유 35/35, P1 12/12, 종합 18/18

## 2026-12-04 — Feat: 대안 스타일 카드에도 AI 합성 버튼

- **변경 파일**: `script.js` / 문서: `STATE.md`, `docs/TEST_PLAN.md`, `docs/HAIRSTYLE_VIRTUAL_TRYON.md`, `CHANGELOG.md`
- **변경 내용**: "다른 추천 스타일 더보기"의 대안 카드마다 [✨ AI로 이 스타일 미리 써보기] 버튼. 새 전역 `lastSynthCandidates`(베스트+대안)와 `aiSynthTarget`(고른 스타일, 동의 화면을 거쳐도 유지). `synthesizeHairstylePreview(styleIndex)` — 인자 없으면 기존처럼 베스트. `lastRecommend`는 다른 기능에서 쓰므로 그대로 둠.
- **변경 이유**: 베스트 1개만 합성 가능 → 교수님 피드백 STEP 4~5(선택·비교) 보완
- **변경하지 않은 것**: P0 동의 게이트, 공유받은 화면 차단, `functions/index.js`, 추천 알고리즘
- **테스트 결과**: 로컬 자동 테스트 12/12 (TEST_PLAN TC-25). 실제 Gemini 합성·실기기 미확인. 2026-12-07 커밋·푸시.

## 2026-12-04 — Chore: 링크 공유 끄기

- **변경 파일**: `script.js`, 문서(STATE, CLAUDE, TEST_PLAN, SHARE_PRIVACY_REVIEW)
- **변경 내용**: `SHARE_LINK_ENABLED = false` 추가. 공유하기는 안내 모달 없이 바로 기기 내 이미지 공유, `createShareLink()`도 플래그로 차단. SH-1~5 코드는 그대로 보존(켜면 바로 사용).
- **변경 이유**: Firestore를 켜지 않기로 결정 — 얼굴 사진을 서버에 보관하지 않음. 꺼진 상태에서 [링크 만들기]는 항상 실패하므로 숨김.
- **테스트 결과**: 로컬 자동 테스트 6/6 (TC-76).

## 2026-12-04 — Feat: 공유하기 개인정보 보호 개선 (SH-1~5 클라이언트)

- **유형**: Feat (개인정보 보호)
- **변경 파일**: `index.html`, `style.css`, `script.js`, `firestore.rules`(신규, 미배포), `firebase.json` /
  문서: `docs/SHARE_PRIVACY_REVIEW.md`(10장), `docs/TEST_PLAN.md`(2-2), `STATE.md`, `CLAUDE.md`, `docs/HAIRSTYLE_VIRTUAL_TRYON.md`, `docs/FINAL_REPORT_NOTES.md`
- **변경 내용**
  - SH-1 공유 안내 모달 `#shareModal`: [동의하고 링크 만들기] / [서버에 올리지 않고 이미지로 공유] / [취소]. 공유할 때마다 확인, AI 합성 동의와 분리.
  - SH-2 `add()` → `doc()`+`set()`. 타임아웃·권한 거부·업로드 중 닫기 시 같은 ID로 `delete()`.
  - SH-3 받는 사람 화면(`isViewingSharedResult`): 안내 배너, 재공유 차단, AI 합성 버튼 숨김·함수 차단. 내 사진 업로드/촬영/다시 하기 시 해제.
  - SH-4 `expiresAt`(7일) 저장, 복원 시 만료·만료일 없는 문서는 사진 미표시.
  - SH-5 링크 공유 로그인 전용, `ownerUid`·`noticeVersion` 저장, 본인 삭제 버튼(공유 직후, 본인 링크 열람 시).
  - `firestore.rules` 초안(get만·list 금지·create 검증·update 금지·소유자 delete) + `firebase.json` 등록. **배포하지 않음.**
- **변경 이유**: 공유하기가 고지 없이 얼굴 썸네일을 서버에 저장하도록 되어 있었고 보관 기간·삭제 수단이 없었음 (사용자 결정: 7일, 로그인 전용).
- **변경하지 않은 것**: 얼굴형·피부톤 분석, 추천 알고리즘, P0 동의 화면·기록, 로그인, `functions/index.js`, Firebase 콘솔 설정, 데이터.
- **발견**: Google API 읽기 전용 조회 결과 프로젝트의 Cloud Firestore API가 **비활성**, 규칙 배포 이력 없음 → 기존 공유 문서 0건, 링크 공유는 실제 동작한 적 없음.
- **테스트 결과**: Edge headless 자동 테스트 **35/35 통과** (Firestore 요청 전부 차단, 성공 경로는 가짜 DB 객체). P0 회귀 통과.
  보안 규칙(TC-71)·실제 Firestore(TC-75)·실기기는 미실시. 상세: `docs/TEST_PLAN.md` 2-2.

## 2026-12-04 — Docs: 공유하기 개인정보 점검

- **유형**: Docs
- **변경 파일**: `docs/SHARE_PRIVACY_REVIEW.md`(신규), `STATE.md`, `CLAUDE.md`, `docs/HAIRSTYLE_VIRTUAL_TRYON.md`, `docs/TEST_PLAN.md`, `CHANGELOG.md`
- **변경 내용**: 공유하기 사진 전송 경로 추적(`shareResult` → Firestore `sharedResults`), 업로드 썸네일 크기 실측,
  문제점 S1~S7, 분리된 공유 동의·만료·삭제·보안 규칙 개선안 SH-1~5, 테스트 계획 TC-60~72.
- **변경 이유**: P0 작업 중 발견한 두 번째 외부 사진 전송 경로(고지 없음) 점검
- **테스트 결과**: 소스코드 변경 없음. 썸네일 크기는 로컬 브라우저에서 기존 `buildThumbnailDataUrl()`로 측정(Firestore 요청 차단, 업로드 0건).

## 2026-12-04 — Chore: P0 커밋·푸시

- 3edb1c0 (코드: index.html, script.js, style.css), d7e942b (문서) → `origin/main` 푸시, GitHub Pages 배포 대상.
- 배포 사이트에서의 동작 확인은 아직 하지 않음.

---

## 2026-11-30 — Feat: AI 합성 외부 전송 동의 기능 (P0)

- **유형**: Feat (개인정보 보호)
- **변경 파일**: `index.html`, `style.css`, `script.js` / 문서: `STATE.md`, `CHANGELOG.md`, `CLAUDE.md`,
  `docs/HAIRSTYLE_VIRTUAL_TRYON.md`, `docs/TEST_PLAN.md`, `docs/FINAL_REPORT_NOTES.md`
- **변경 내용**
  - `#aiPreviewModal` 안에 동의 안내 화면 `#aiConsentView` 추가 (제목 "AI 헤어스타일 가상 체험 안내",
    Gemini 전송 사실, 선택 동의 표시, [취소] / [동의하고 합성하기]). 기존 결과 화면은 `#aiResultView`로 감싸고 "사진 전송 동의 철회" 링크 추가.
  - `synthesizeHairstylePreview()`(버튼 진입점, 이름 유지)에 동의 게이트 추가. 실제 전송 코드는 새 함수
    `runHairstyleSynthesis()`로 옮기고 내부에서 동의를 한 번 더 확인 (전송 로직 자체는 변경 없음).
  - 동의 기록: localStorage `hsf_aiConsent_<Firebase uid>` = `{item, version, agreed, agreedAt}`.
    이미지·이메일 저장 안 함. `AI_CONSENT_VERSION`("2026-11-30-v1")이 다르면 재동의.
  - 세션 상태 `aiConsentState`: none / agreed / cancelled. ✕로 닫기도 취소로 처리.
  - 모바일(≤480px) 모달 여백·버튼 줄바꿈 보정.
- **변경 이유**: 합성 버튼을 누르는 즉시 얼굴 사진이 아무 안내 없이 Google Gemini로 전송되고 있었음.
- **변경하지 않은 것**: 얼굴형·피부톤 분석, 추천 알고리즘, `functions/index.js`, 사용 모델, 로그인 로직.
- **테스트 결과**: Edge headless + DevTools 프로토콜 자동 테스트 **26/26 통과**. Cloud Function 요청은 브라우저에서
  가로채 가짜 응답으로 대체해, 동의 전·취소·타 계정·구버전 동의·직접 함수 호출 시 POST 0건, 동의 시 정확히 1건임을 확인.
  실제 Gemini 호출과 배포 사이트·실기기 확인은 미실시. 상세: `docs/TEST_PLAN.md` 4장.

---

## 2026-11-10 — Docs: 프로젝트 분석 및 개발 문서 체계 구축

- **유형**: Docs
- **변경 파일**: `CLAUDE.md`(신규), `STATE.md`(신규), `CHANGELOG.md`(신규), `README.md`(갱신),
  `docs/PROJECT_OVERVIEW.md`, `docs/TECHNICAL_ARCHITECTURE.md`, `docs/FEATURE_SPECIFICATION.md`,
  `docs/UI_DESIGN.md`, `docs/HAIRSTYLE_VIRTUAL_TRYON.md`, `docs/IMAGE_COMPOSITING_EVALUATION.md`,
  `docs/TEST_PLAN.md`, `docs/FINAL_REPORT_NOTES.md` (모두 신규)
- **변경 내용**: 기존 코드·git 이력 분석 결과, 교수님 피드백(가상 헤어 합성) 반영 설계, 합성 방식 A/B/C 비교,
  테스트·평가 계획 문서화. README는 기존 내용을 보존하고 AI 합성 기능·서비스 흐름·문서 링크를 추가.
- **변경 이유**: 교수님 피드백 반영을 위한 체계적인 개발 환경 구축
- **테스트 결과**: 해당 없음 (소스코드 변경 없음)

---

## 이전 이력 (git log 기준 요약, 테스트 결과는 커밋 당시 기록 없음)

| 날짜 | 커밋 | 유형 | 내용 |
|---|---|---|---|
| 2026-11-10 | 9cc6ac2 | Fix | AI 합성: 참고 사진 속 모델 얼굴이 결과에 그대로 나오던 문제 — 프롬프트에서 인물/참고 사진 역할 분리 (`functions/index.js`) |
| 2026-11-10 | 4c872a7 | Fix | AI 합성: 큰 사진 용량 오류(1024px JPEG 축소 `resizeImageForSynthesis`)와 변화가 애매한 문제 |
| 2026-11-10 | 1d557e4 | Feat | AI 합성에 hairDB 실제 스타일 참고 사진 함께 전달 |
| 2026-11-09 | 8b40dfc | Fix | 구글 로그인이 Firebase Auth에 실로그인하지 않아 합성 API 토큰 발급 실패 |
| 2026-11-09 | 203cab0 | Feat | AI 헤어스타일 합성 미리보기 (Gemini + Firebase Functions) |
| 2026-11-09 | 8bb2bf4 | Feat | 피해야 할 스타일 카드에 이미지 추가 |
| 2026-11-09 | 13df449 | Feat | 대안 추천 순위·이유, 색상 스와치, 촬영 UX |
| 2026-11-08 | b3d0b75 | Feat | 추천 결과 베스트 1개 + 더보기 |
| 2026-11-06 | 489a1f3 | Fix | GitHub Pages Jekyll 빌드 실패 → `.nojekyll` |
| 2026-10-15 | 888590a 외 | Feat | 논문 Algorithm 1 기반 추천 필터링, 성별별 스타일 선택지 |
| 2026-10-07 | f61b342 외 | Feat | 이미지 저장, 결과 링크, 공유 링크(Firestore), hairDB 확장 |
| 2026-10-01 | 36e4cc8 외 | Fix | 카메라 촬영 사진 측정선 어긋남 수정 |
| 2026-09-30 | 3b19b1e 외 | Feat | 퍼스널컬러 4계절, 얼굴형 측정 시각화 |
| 2026-09-23 | f5dcc5d | Chore | 최초 커밋 |
