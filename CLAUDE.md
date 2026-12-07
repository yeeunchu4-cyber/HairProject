# CLAUDE.md — HairTone-AI (화면 표기명: Hair Style Finder)

대학교 졸업작품. 사용자의 얼굴 사진으로 **얼굴형 · 피부톤(퍼스널 컬러)** 을 분석해 어울리는
헤어스타일·헤어 컬러를 추천하고, 교수님 피드백에 따라 **추천 스타일을 사용자 사진에 합성해
미리 보는 가상 헤어 체험** 기능으로 확장하는 중이다.

작업 시작 전 반드시 [STATE.md](STATE.md) 와 관련 `docs/` 문서를 먼저 읽는다.

---

## 1. 기술 스택 (2026-11-10 코드 기준 확인)

| 영역 | 사용 기술 | 위치 |
|---|---|---|
| 프론트엔드 | 순수 HTML/CSS/JS, 빌드 도구 없음 | `index.html`, `style.css`, `script.js` (약 3,450줄) |
| 얼굴 랜드마크 | MediaPipe Face Mesh (CDN, 468+정제 랜드마크, `maxNumFaces:1`) | `script.js` 626~662행 |
| 얼굴형 분류 | Gradient Boosting (150 stage, 5클래스, 특징 10개) → `gb_model.json`을 브라우저에서 직접 추론 | `classifyDetailed()` |
| 피부톤 | 랜드마크 5점 패치 샘플링 → CIELAB b\* 로 웜/쿨/뉴트럴, ITA로 명도 → 4계절 | `detectSkinTone()`, `getSeason()` |
| 추천 | Pasupa, Sunhem & Loo(2019) Algorithm 1 (여성) / 그루밍 관례 매칭 (남성) | `isItSuitable()`, `hairDetail()` |
| 인증·DB | Firebase Auth(이메일·구글), Firestore(공유 링크) | `script.js` 상단 |
| AI 합성 | Firebase Cloud Functions(Node 22) → Google Gemini `gemini-2.5-flash-image` | `functions/index.js`, `synthesizeHairstylePreview()` |
| 저장/공유 | html2canvas, localStorage, Firestore | `saveResultAsImage()` 등 |
| 배포 | GitHub Pages(정적, `.nojekyll`) + Firebase Functions(`us-central1`) | |
| Python | OpenCV + MediaPipe 0.10.9 프로토타입 (서비스에 연결 안 됨) | `face.py`, `face_image.py`, `skin.py`, `tone.py` |

## 2. 폴더 구조

```
HairProject/
├─ index.html / style.css / script.js   웹 서비스 본체 (전부 브라우저에서 동작)
├─ gb_model.json                         얼굴형 GB 모델 (mean/scale/trees)
├─ images/                               헤어스타일·연예인·얼굴형 실루엣 이미지
├─ functions/                            Firebase Cloud Functions (AI 합성 프록시, 유일한 서버 코드)
├─ firebase.json / .firebaserc           Functions 배포 설정 (project: hairstylefinder)
├─ face*.py, skin.py, tone.py            초기 Python 프로토타입 (tone_image.py는 빈 파일)
├─ face1~11.jpg                          테스트용 얼굴 사진
├─ hair_overlay_result.jpg, images/layeredcut_overlay.png   과거 오버레이 시도 잔존물
├─ venv/                                 Python 가상환경 (탐색·수정 금지)
├─ docs/                                 설계·명세·테스트·보고서 문서
└─ CLAUDE.md / STATE.md / README.md / CHANGELOG.md
```

## 3. 아키텍처 요약

- **분석·추천은 100% 클라이언트**: 사진 → FaceMesh → 랜드마크 정렬(roll 보정) → 특징 10개 → GB 추론 →
  피부톤 → Algorithm 1 → 카드 렌더링. 서버로 사진이 가지 않는다.
- **AI 합성만 서버 경유**: 사용자 사진(1024px JPEG로 축소) + 스타일 참고 사진 + 프롬프트를
  Firebase ID 토큰과 함께 Cloud Function으로 POST → Function이 Gemini 호출 → base64 이미지 반환.
  **이때 사용자 얼굴 사진이 Google 외부 서비스로 전송된다.**
  전송은 반드시 동의 게이트(`hasValidAiConsent()`, uid별·안내문 버전별 localStorage 기록)를 통과한
  `runHairstyleSynthesis()`에서만 일어난다. 안내문을 바꾸면 `AI_CONSENT_VERSION`을 올린다.
- 전역 상태: `currentImage`(dataURL), `faceLandmarks`, `gender`, `lastRecommend`(베스트 1개 — 공유 카드 등 기존 의미 유지).
  AI 합성용: `lastSynthCandidates`(베스트+대안), `aiSynthTarget`(고른 스타일), `aiSynthRequestSeq`(늦게 온 응답 무시).
  공유용: `SHARE_LINK_ENABLED`(현재 false), `isViewingSharedResult`(공유받은 화면 → 재공유·AI 합성 차단).
- `hairDB`의 `image`는 카드 표시뿐 아니라 **Gemini에 참고 사진으로 전송**된다. 사진을 추가·교체할 때 스타일 일치, 워터마크·실존 인물(저작권·초상권)을 확인한다.

자세한 내용: [docs/TECHNICAL_ARCHITECTURE.md](docs/TECHNICAL_ARCHITECTURE.md),
가상 체험 설계: [docs/HAIRSTYLE_VIRTUAL_TRYON.md](docs/HAIRSTYLE_VIRTUAL_TRYON.md).

## 4. 코드 수정 규칙

1. 기존 소스코드와 기능을 최대한 보존한다. 요청하지 않은 기능은 제거하지 않는다.
2. 대규모 리팩터링(파일 분리, 프레임워크 도입, 모듈화 등)을 임의로 하지 않는다.
3. 수정 전 관련 함수와 호출 관계를 확인한다. 특히 `script.js`의 함수들은 HTML `onclick`
   문자열과 카드 템플릿에서 **전역 이름으로 호출**되므로 이름 변경 시 전부 확인한다.
4. 새 라이브러리 설치, CDN 추가, 기술 스택 변경, 외부 API 추가·교체는 **사전 승인**을 받는다.
5. 사용자 원본 사진을 새로운 외부 서비스로 전송하는 변경은 **사전 동의 없이 도입하지 않는다.**
   외부 전송 경로마다 동의를 **따로** 받는다 (AI 합성 동의가 공유하기 업로드를 대신하지 않음).
   현재 사진이 외부로 나가는 경로: AI 합성(→Gemini, 계정별 동의 기록), 공유하기 링크(→Firestore, 공유할 때마다 안내·동의, 로그인 전용, 7일 만료).
   공유받은 결과 화면(`isViewingSharedResult`)에서는 재공유·AI 합성을 막는다 — 공유자 사진을 받는 사람이 대신 보내지 않도록.
   Firestore는 프로젝트에서 **비활성**이고 링크 공유는 끄기로 결정(`SHARE_LINK_ENABLED=false`, 2026-12-04) → 현재 공유하기는 서버 전송 없음.
   다시 켜는 것(DB 생성·규칙 배포·TTL·플래그 변경)은 승인 사항.
   경로 목록은 [docs/SHARE_PRIVACY_REVIEW.md](docs/SHARE_PRIVACY_REVIEW.md) 1장을 기준으로 유지한다.
6. 기존 얼굴 분석·추천 결과(`lastRecommend`, 추천 컬러, 얼굴형)와 합성 기능의 연결을 항상 고려한다.
7. `currentImage` 원본은 분석·저장·공유에 같이 쓰이므로 합성용 변환은 사본으로만 한다.
8. 주석은 기존 스타일대로 한국어로 "왜 이렇게 했는지"를 적는다.
9. 기존 코드 스타일(2칸 들여쓰기, 줄바꿈 많은 대입 형태)을 따른다.

## 5. UI 디자인 수정 원칙

- 기존 색상·카드·탭(추천 헤어 / 분석 상세 / 연예인) 구조를 유지하고 새 UI는 그 안에 추가한다.
- 모바일(폰 촬영) 사용이 주 시나리오다. 새 화면은 좁은 폭에서 먼저 확인한다.
- 사용자 대상 문구는 쉬운 말로 쓴다 (과거 "숫자만 나열하면 이해 안 됨" 피드백 반영 이력 있음).
- 저장/공유 캡처는 `#shareCard` 템플릿을 쓴다. 결과 카드 전체를 캡처하지 않는다.

## 6. 오류 수정 원칙

- 재현 → 원인 확인 → 최소 수정 → 재검증 순서. 원인을 모르면 추측으로 고치지 않는다.
- 수정 위치에 "무엇이 문제였고 왜 이렇게 고쳤는지" 주석을 남긴다 (기존 관례).
- 다른 기능(저장/공유, 결과 링크 복원, 카메라)에 대한 영향을 확인한다.

## 7. 테스트 및 검증 원칙

- 로컬 실행: `python -m http.server 8000` → `http://localhost:8000` (`file://`은 `gb_model.json` fetch 실패).
- AI 합성은 배포된 Cloud Function을 호출한다. CORS 허용: GitHub Pages 도메인, `localhost`, `192.168.x.x`.
- **실제로 실행해 확인한 것만 "완료"로 표시**한다. 미검증은 "구현됨(미검증)"으로 적는다.
- 검증 수준을 구분해 적는다: 코드 구현 / 로컬 자동 테스트(요청 가로채기·가짜 응답) / 실제 Gemini / 배포 사이트 / 실제 휴대폰. (STATE.md 0장 표)
- 실제 Gemini 호출은 과금된다 — 사용자 승인 없이 테스트하지 않는다. 자동 테스트는 Function 요청을 가로채 가짜 응답을 준다.
- 측정하지 않은 수치(정확도, 처리 시간, 유사도)를 문서에 쓰지 않는다.
- 테스트 결과는 [docs/TEST_PLAN.md](docs/TEST_PLAN.md) 의 "실제 결과" 칸에 기록한다.

## 8. 보안·민감정보

- API 키(Gemini 등)는 Firebase Secret(`GEMINI_API_KEY`)으로만 관리한다. 문서·코드·커밋에 쓰지 않는다.
- Firebase 웹 설정값은 공개 전제 값이지만 문서에 다시 옮겨 적지 않는다.
- 테스트용 실제 얼굴 사진(`face*.jpg`, 사용자 사진)은 보고서·외부 공유 전 동의 여부를 확인한다.

## 9. 문서 업데이트 원칙

작업 완료 후 반드시:
1. [STATE.md](STATE.md) — 기능 상태표, 발견된 오류, 다음 작업 갱신
2. [CHANGELOG.md](CHANGELOG.md) — 날짜 / 유형 / 변경 파일 / 내용 / 이유 / 테스트 결과
3. 관련 `docs/` 문서 갱신 (설계가 바뀌면 HAIRSTYLE_VIRTUAL_TRYON.md, 품질 측정 시 IMAGE_COMPOSITING_EVALUATION.md)
4. [docs/FINAL_REPORT_NOTES.md](docs/FINAL_REPORT_NOTES.md) — 문제·해결 과정·근거를 보고서용으로 축적

## 10. 작업 절차

- **시작 전**: CLAUDE.md → STATE.md → 관련 docs → 대상 코드 → 기존 기능 충돌 확인
- **진행 중**: 요청 범위 우선, 필요한 파일만 수정, 영향 범위 확인, 발견한 문제 기록, 중요한 기술 변경은 승인
- **완료 후**: 변경 파일 확인 → 기능 테스트 → 결과 기록 → STATE/CHANGELOG/docs/보고서 노트 갱신
