# 기술 아키텍처

> 2026-11-10 `script.js`, `functions/index.js`, `index.html` 직접 확인 기준.
> "예상 구조"로 표시된 부분은 아직 구현되지 않은 설계안이다.

## 1. 전체 구조

```
┌──────────────────────────── 브라우저 (GitHub Pages, 정적) ────────────────────────────┐
│ index.html / style.css / script.js                                                   │
│                                                                                      │
│  [입력] uploadImage / capturePhoto ──► canvas#canvas ──► currentImage (PNG dataURL)  │
│                                   └──► MediaPipe FaceMesh ──► faceLandmarks (정규화)  │
│                                                                                      │
│  [분석] runRecommendation()                                                          │
│     getAlignedLandmarks ─► 특징 10개 ─► classifyDetailed (gb_model.json) ─► 얼굴형     │
│     detectSkinTone ─► LAB b*, ITA ─► 웜/쿨/뉴트럴 + getSeason ─► 컬러 추천             │
│     hairDetail ─► isItSuitable(Algorithm 1) / 관례 매칭 ─► lastRecommend[0] + 대안     │
│                                                                                      │
│  [합성] synthesizeHairstylePreview()                                                 │
│     resizeImageForSynthesis(1024px JPEG) + fetchImageAsBase64(style.image)           │
│     + Firebase ID 토큰 ──HTTPS POST──┐                                               │
│                                       │                                               │
│  [저장/공유] html2canvas(#shareCard), localStorage, Firestore                         │
└───────────────────────────────────────┼───────────────────────────────────────────────┘
                                        ▼
               Firebase Cloud Function `synthesizeHairstyle` (us-central1, Node 22)
                 verifyIdToken → 크기 검사(8MB) → 프롬프트 구성 → Gemini 호출
                                        ▼
                    Google Gemini API `gemini-2.5-flash-image` (외부 서비스)
```

## 2. 얼굴형 분석 구조

1. **랜드마크**: MediaPipe FaceMesh (`refineLandmarks:true`, `maxNumFaces:1`, 신뢰도 0.5).
2. **좌표 보정**: `toPixelLandmarks()`(정규화→픽셀, 비정사각 이미지 왜곡 방지) →
   `alignLandmarks()`(눈 바깥점 33·263 기준 roll 회전 보정).
3. **특징 10개**: 세로/가로(lw: 10–152 / 234–454), 턱/광대(jc), 이마/턱(fj), 이마/광대(fc), 턱 각도(ja),
   관자놀이/광대(twCw), 턱 테이퍼(chinTaper), 아래턱 각짐(jawSquareness), 폭 균일성(widthUniformity), 턱끝 각도(chinAngle).
4. **분류**: `gb_model.json` (클래스 Heart/Long/Oval/Round/Square, 150 stage, lr 0.1) — 표준화 후
   트리 합산 → softmax → 확률 정렬. 1위 = 얼굴형, 확률 = "확신도".
5. **설명**: `getAnalysisReason()` 쉬운 문장 + 측정값, `drawMeasurementOverlay()` 측정선 시각화.

## 3. 피부톤 분석 구조

- 샘플점: 랜드마크 151(이마 중앙), 108·337(좌우 이마), 50·280(좌우 볼), 반경 = 이미지 폭의 1%(최소 3px).
- RGB 평균 → HSV(로그용), CIELAB(D65) 변환.
- 웜/쿨: LAB **b\* > 21 웜, < 15 쿨, 사이 뉴트럴**.
- 명도: ITA = atan((L−50)/b) → **ITA ≥ 28 이면 봄/여름, 미만이면 가을/겨울** (뉴트럴은 계절 없음).
- 결과로 `seasonDB` 또는 `skinToneDB`의 추천/비추천 컬러 목록 선택.

## 4. 헤어스타일 추천 구조

- `hairDB`: 23개 항목(여성 12, 남성 11). 속성 `type`(short/medium/long), `style`, `bang`, `layered`, `image`, `reason`, `point`, `tags`.
- **여성**: 논문 Algorithm 1 `isItSuitable()` → Recommend / Not-Recommend / Inconclusive.
  Recommend 중 사용자 선택(길이·스타일)과 맞는 것 우선, `recommendStrength()`(OR 조건 충족 비율)
  → `matchPercent()` 순 정렬. 없으면 Not-Recommend 제외 후 매칭률 상위 4개(fallback).
- **남성**: Algorithm 1 미적용(논문이 여성 기준). `primaryFaceShape` 관례 매칭(`hairDetailByConvention`).
- 출력: `{ list:[베스트1], alternatives:[...], mode }` → `lastRecommend = list`.

## 5. 가상 헤어 합성 모듈

### 5-1. 현재 구조 (구현됨)

| 단계 | 위치 | 데이터 |
|---|---|---|
| 1. 트리거 | 베스트 카드 버튼 → `synthesizeHairstylePreview()` | `lastRecommend[0]` |
| 2. 전처리 | `resizeImageForSynthesis(currentImage, 1024)` | JPEG q0.85 base64 |
| 3. 참고 이미지 | `fetchImageAsBase64(style.image)` (실패 시 텍스트만) | base64 |
| 4. 요청 | `POST synthesizeHairstyle` + `Authorization: Bearer <idToken>` | `{imageBase64, mimeType, styleName, styleDescription, styleImageBase64, styleImageMimeType}` |
| 5. 서버 검증 | `verifyIdToken`, POST만, 크기 ≤ 8MB×1.4, styleName 필수 | 401/400/405 |
| 6. 생성 | Gemini `generateContent` (사용자 사진 → 역할 지시 → 참고 사진 → 무시 지시 → 최종 지시), `responseModalities:[IMAGE]` | |
| 7. 응답 | `{imageBase64, mimeType}` / 이미지 없으면 502, 예외 500 | |
| 8. 표시 | `#aiPreviewModal` 안 `<img>` | 저장·캐시 없음 |

### 5-2. 예상 구조 (고도화안, 미구현 — 승인 후 진행)

```
추천 카드(베스트+대안) ─[합성 버튼]─► 동의 확인(최초 1회)
      │
      ▼
 tryOnCache[styleName] 있으면 재사용 ─ 없으면 기존 Cloud Function 호출 (+ 선택: 추천 컬러 전달)
      │
      ▼
 결과 검증: 결과 이미지를 FaceMesh에 다시 통과 → 얼굴 검출 여부, 원본과 랜드마크 비율 차이 계산
      │
      ▼
 비교 뷰: [원본 | 합성] 슬라이더 / 스타일별 썸네일 갤러리 / 결과 저장
```

- 서버(Cloud Function) 인터페이스는 하위호환 유지: 선택 필드(`hairColor` 등)만 추가.
- 검증은 이미 로드된 FaceMesh 재사용 → **신규 라이브러리 없음**. 단, 전역 `faceMesh.onResults`가
  `faceLandmarks`를 덮어쓰므로 결과 검증 시 원본 랜드마크를 보존하는 처리가 필요 (주의점).

## 6. 모듈 간 데이터 전달

| From → To | 데이터 | 형태 |
|---|---|---|
| 입력 → 분석 | `currentImage`, `#canvas` 픽셀, `faceLandmarks` | 전역 변수 |
| 분석 → 추천 | `shape`, `gender`, 선택 길이·스타일 | 함수 인자 |
| 추천 → UI | `{list, alternatives, mode}` | 카드 HTML 문자열 |
| 추천 → 합성 | `lastRecommend[0]` (`name`, `point`, `image`) | 전역 변수 |
| 브라우저 → Function | JSON(base64 이미지) + ID 토큰 | HTTPS |
| Function → Gemini | 이미지 2장 + 텍스트 parts | `@google/genai` |
| 분석 → 공유 | `#shareCard`, Firestore 문서 | DOM / DB |
