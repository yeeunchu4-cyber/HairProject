# STATE.md — 프로젝트 현재 상태

> 최종 갱신: 2026-12-04 (공유하기 개인정보 개선 SH-1~5 클라이언트 구현)
> 표기: ✅ 완료(동작 확인 근거 있음) · 🟡 구현됨(이번 세션 실행 미검증) · 🔧 개발 중 · ⬜ 미착수 · ❌ 문제

## 1. 현재 진행 단계

- 기존 추천 서비스(얼굴형·피부톤·추천·저장/공유)는 배포 운영 중.
- 교수님 피드백(가상 헤어 합성)에 대해 **Gemini 기반 1차 합성 미리보기가 이미 구현·커밋됨**
  (2026-11-09 ~ 11-10, 커밋 5개). 현재는 "단일 스타일 미리보기" 수준이며,
  피드백의 STEP 4~5(선택·비교) 요구사항 대비 부족한 부분을 보완하는 단계.
- 2026-11-10: 프로젝트 분석 및 설계 문서화 (소스코드 변경 없음).
- 2026-11-30: **P0 외부 전송 동의 기능 구현 완료** — 동의 전에는 사진이 Cloud Function/Gemini로 전송되지 않음을 브라우저 자동 테스트로 확인 (26/26 통과, 합성 응답은 가짜로 대체).
- 2026-12-04: **공유하기 개인정보 개선 SH-1~5 (클라이언트) 구현** — 로컬 자동 테스트 35/35. 점검 중 프로젝트의 **Cloud Firestore API가 비활성**임을 확인 → 링크 공유는 실제 동작한 적 없음, 저장된 공유 사진 0건. 보안 규칙은 초안만 작성(미배포).

## 2. 기존 구현 완료 기능

| 기능 | 상태 | 관련 코드 | 비고 |
|---|---|---|---|
| 이메일 로그인/가입 | 🟡 | `login()` | Firebase Auth |
| 구글 로그인 | 🟡 | `handleGoogleCredential()` | 11-09 Firebase Auth 실로그인 누락 버그 수정 커밋 |
| 사진 업로드 / 웹캠 촬영 | 🟡 | `uploadImage()`, `startCamera()`, `capturePhoto()` | 웹캠 좌우반전 보정 |
| 얼굴 랜드마크 추출 | 🟡 | MediaPipe FaceMesh | `maxNumFaces:1` |
| 얼굴형 분류 (5종) | 🟡 | `classifyDetailed()` + `gb_model.json` | README에 벤치마크 72.6% 기재(이번 세션 재측정 안 함) |
| 피부톤 웜/쿨/뉴트럴 + 4계절 | 🟡 | `detectSkinTone()`, `getSeason()` | LAB b\* 21/15 임계, ITA 28 기준 |
| 헤어 컬러 추천/비추천 + 스와치 | 🟡 | `seasonDB`, `HAIR_COLOR_SWATCHES` | |
| 헤어스타일 추천 (베스트 1 + 대안) | 🟡 | `hairDetail()`, `isItSuitable()` | 여성 Algorithm 1, 남성 관례 매칭 |
| 피해야 할 스타일 | 🟡 | `worstHairDB` | |
| 측정선 시각화 | 🟡 | `drawMeasurementOverlay()` | |
| 연예인 예시 | 🟡 | `celebrityByFaceShape` | |
| 이미지 저장 / 결과 링크 | 🟡 | `saveResultAsImage()`, `saveResultLink()` | |
| 공유하기 (안내·동의, 로그인 전용 링크, 7일 만료, 본인 삭제, 받는 사람 화면 제한) | ✅ (로컬 자동 테스트, 가짜 DB) / 운영: **링크 공유 꺼짐**(`SHARE_LINK_ENABLED=false`) → 공유하기는 바로 기기 내 이미지 공유 | `shareResult()`, `createShareLink()`, `deleteMyShare()`, `restoreSavedResultFromUrl()`, `#shareModal` | 2026-12-04. 규칙 `firestore.rules` 미배포, TTL 미설정 |
| **AI 합성 미리보기 (베스트 1개)** | 🟡 | `synthesizeHairstylePreview()` → `runHairstyleSynthesis()`, `functions/index.js` | Gemini 2.5 Flash Image. 실제 Gemini 호출은 이번 세션에서 미실행 |
| **AI 합성 외부 전송 동의 (P0)** | ✅ (로컬 자동 테스트) | `hasValidAiConsent()`, `agreeAiConsent()`, `cancelAiConsent()`, `withdrawAiConsent()`, `#aiConsentView` | 2026-11-30. 배포 사이트 실기기 확인 전 |

> 🟡 표시는 "코드와 커밋 메시지로 구현이 확인되었으나 이번 세션에서 직접 실행해 보지는 않음"을 뜻한다.
> 배포 사이트에서 다시 확인하면 ✅로 바꾼다.

## 3. 개발 중인 기능

- 가상 헤어스타일 체험 고도화 (아래 7번 표)

## 4. 미구현 기능

- 합성 대상 스타일 선택 (현재 베스트 1개만 합성 가능, 대안 카드엔 버튼 없음)
- 원본 vs 합성 비교 화면, 여러 스타일 결과 비교 갤러리
- 합성 결과 저장/다운로드, 결과 캐시 (닫으면 사라짐, 재요청 시 API 재호출)
- 추천 헤어 **컬러**의 합성 반영 (현재 스타일 이름·설명만 전달)
- 입력 사진 품질 검사 (얼굴 크기, 기울기, 여러 명, 가림)
- 합성 결과의 얼굴 보존 자동 검증

## 5. 현재 발견된 문제

| # | 문제 | 위치 | 심각도 |
|---|---|---|---|
| 1 | ~~AI 합성 시 고지·동의 단계 없음~~ → **2026-11-30 해결** (P0) | `synthesizeHairstylePreview()` | 해결 |
| 2 | `images/default.jpg`가 없음 — 카드 이미지 `onerror` 대체 이미지가 깨짐 | `script.js` 카드 템플릿 | 낮음 |
| 3 | 사진 속 얼굴이 여러 명이어도 1명만 조용히 선택됨 (`maxNumFaces:1`) | FaceMesh 설정 | 중간 |
| 4 | 업로드 파일 형식·크기 검증 없음 (`accept="image/*"`만 존재) | `uploadImage()` | 낮음 |
| 5 | 미추적 이미지 6개(`bobhaircut`, `curlyhair`, `longlayeredbob`, `perm`, `voluminoushair`, `womanlonghair`)가 코드에서 참조되지 않음 | `images/` | 정보 |
| 6 | `tone_image.py` 빈 파일 | 루트 | 정보 |
| 7 | `functions/index.js` 주석의 "무료 할당량 하루 500장"은 공식 가격표와 불일치 — 2026-11-30 확인 시 `gemini-2.5-flash-image`는 **무료 등급 "Not available"(유료 전용)**. 실제 프로젝트 결제 등급은 확인 필요 | `functions/index.js` | 중간 |
| 9 | `gemini-2.5-flash-image` 서비스 종료 예정 **2027-03-15**(공식 deprecations 페이지, "가장 이른 날짜"), 권장 대체 `gemini-3.1-flash-lite-image` — 대체 모델 검토 필요 (임의 변경 안 함) | `functions/index.js` | 중간 |
| 10 | ~~"공유하기"가 고지 없이 얼굴 썸네일(긴 변 480px JPEG, 6~34KB 측정)을 Firestore `sharedResults`에 저장. 보관기간·삭제 수단 없음, 로그인 불필요, 8초 타임아웃 후에도 업로드가 계속될 수 있음, 받는 사람이 공유자 사진을 재공유·AI 합성 가능. 보안 규칙·TTL은 콘솔 확인 필요 → [docs/SHARE_PRIVACY_REVIEW.md](docs/SHARE_PRIVACY_REVIEW.md) ~~ → **2026-12-04 클라이언트 개선 구현**. Firestore 비활성이라 실제 업로드는 일어나지 않았음(저장 0건) | `shareResult()`, `restoreSavedResultFromUrl()` | 해결(코드). 규칙·TTL 배포 대기 |
| 12 | Cloud Firestore API 비활성 → **켜지 않기로 결정(2026-12-04)**, 링크 공유 버튼 숨김. 나중에 켜려면 SHARE_PRIVACY_REVIEW 10-5 순서 | Firebase 프로젝트 | 결정됨 |
| 13 | 받는 사람 화면에서도 "이미지로 저장"·"결과 링크 저장"은 가능 — 공유자 사진이 받는 사람 기기에 7일 이후에도 남을 수 있음(스크린샷과 같은 한계, 서버 전송은 아님) | `saveResultAsImage()`, `saveResultLink()` | 낮음 |
| 11 | 동의 기록은 브라우저 localStorage에만 있음 — 서버 측 동의 증빙 없음, 기기를 바꾸면 다시 동의 | `agreeAiConsent()` | 낮음 (설계상 한계) |
| 8 | 과거 오버레이 리소스 `layeredcut_overlay.png`는 알파 채널 없는 RGB이며 워터마크("ARDOR")가 보임 — 재사용 부적합 | `images/` | 정보 |

## 6. 교수님 피드백 반영 현황

| 피드백 단계 | 상태 | 비고 |
|---|---|---|
| STEP 1 사진 업로드 + 얼굴 확인 | 🟡 부분 | 업로드·인식 여부만 확인, 위치/크기/각도 검사 없음 |
| STEP 2 얼굴형·퍼스널컬러 분석 | 🟡 | 기존 기능 |
| STEP 3 맞춤 추천 (이유·적합도·이미지·컬러) | 🟡 | 조건 일치도 %, 이유, 컬러 스와치 있음 |
| STEP 4 가상 합성 | 🟡 부분 | 베스트 1개만, 컬러 미반영. 외부 전송 동의 ✅(11-30) |
| STEP 5 비교 | ⬜ | 원본/합성 비교, 다중 스타일 비교 없음 |

## 7. 신규 기능 개발 단계

| 신규 기능 | 현재 상태 | 비고 |
|---|---|---|
| 가상 헤어스타일 체험 | 🟡 1차 구현 (Gemini) | 교수님 피드백. 고도화 설계 완료 |
| 헤어 이미지 정렬 | 해당 없음 (생성형 방식) | 방식 C는 모델이 직접 생성하므로 별도 정렬 단계 없음. 과거 오버레이 방식은 폐기 상태 |
| 머리 영역 분할 | ⬜ 미착수 | 로컬 헤어 컬러 체험·결과 검증용으로 검토 필요 (MediaPipe Hair Segmenter 후보) |
| 얼굴 및 헤어 합성 | 🟡 1차 구현 | 모델 얼굴 혼입 문제 프롬프트로 수정(9cc6ac2) — 재발 여부 측정 필요 |
| 합성 결과 비교 | ⬜ 미착수 | |

## 8. 합성 기술 선정 현황

- **선정(이미 적용됨)**: 방식 C — Gemini 이미지 편집 API, Cloud Function 프록시
- **보강 제안(승인 대기)**: 방식 B의 요소를 "검증·후처리" 용도로 결합
  (결과 이미지 FaceMesh 재검출로 얼굴 유지 확인, 선택적으로 헤어 세그멘테이션)
- **폐기**: 방식 A 단독 오버레이 (과거 실패, 리소스 부적합)
- 근거: [docs/HAIRSTYLE_VIRTUAL_TRYON.md](docs/HAIRSTYLE_VIRTUAL_TRYON.md)

## 9. 앞으로 진행할 작업 (우선순위)

1. ~~외부 전송 동의/고지 UI~~ ✅ 2026-11-30
2. 공유하기: ~~SH-1~5 클라이언트~~ ✅ 2026-12-04, 링크 공유는 끄기로 결정(`SHARE_LINK_ENABLED=false`). 다시 켤 때만 DB 생성·규칙 배포·TTL·TC-71/75 ([SHARE_PRIVACY_REVIEW.md](docs/SHARE_PRIVACY_REVIEW.md) 10-5)
3. 대안 스타일 카드에도 합성 버튼 → 스타일 선택 가능하게
4. 원본/합성 비교 뷰 + 스타일별 결과 캐시 + 결과 저장
5. 합성 결과 얼굴 보존 검증 (FaceMesh 재검출 + 랜드마크 비율 비교) → 평가 문서 수치 축적
6. 입력 사진 품질 검사 (얼굴 크기·기울기·다수 얼굴)
7. (선택) 추천 헤어 컬러 반영 — 프롬프트 전달 또는 로컬 세그멘테이션 염색 (승인 필요)

## 10. 최근 변경 이력

- 2026-12-04 링크 공유 끔 (`SHARE_LINK_ENABLED=false`, 공유하기 → 바로 이미지 공유)
- 2026-12-04 공유하기 개인정보 개선 SH-1~5 클라이언트 구현 + firestore.rules 초안 (index.html, style.css, script.js, firestore.rules, firebase.json)
- 2026-12-04 공유하기 개인정보 점검 문서화 (코드 변경 없음)
- 2026-12-04 P0 동의 기능·문서 체계 커밋·푸시 (3edb1c0, d7e942b) → GitHub Pages 반영
- 2026-11-30 P0 AI 합성 외부 전송 동의 기능 (index.html, style.css, script.js)
- 2026-11-10 프로젝트 분석 및 문서 체계 구축 (CLAUDE/STATE/CHANGELOG/docs) — 코드 변경 없음
- 2026-11-10 AI 합성: 참고 사진 모델 얼굴 혼입 수정, 큰 사진 용량 오류 수정, 참고 사진 전달
- 2026-11-09 구글 로그인 Firebase Auth 연동 수정, AI 합성 미리보기 추가
- 상세: [CHANGELOG.md](CHANGELOG.md)
