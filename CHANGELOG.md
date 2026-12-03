# CHANGELOG

모든 기능 추가·수정·오류 해결을 기록한다.
형식: 날짜 / 유형(Feat·Fix·Docs·Refactor·Chore) / 변경 파일 / 변경 내용 / 변경 이유 / 테스트 결과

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
