# Hair Style Finder (HairTone-AI)

얼굴형·피부톤 분석 기반 개인 맞춤형 헤어스타일 추천 웹 서비스입니다.
사진 한 장으로 얼굴형을 분석하고, 어울리는 헤어스타일과 헤어 컬러를
추천하며, 추천된 스타일을 내 사진에 AI로 합성해 미리 볼 수 있습니다.

## 프로젝트 목적

미용실에 가기 전에 "나에게 어울리는 스타일"을 근거와 함께 알려주고,
그 스타일이 실제 내 얼굴에 적용되면 어떤 모습인지 미리 확인할 수 있게 하는 것.

## 주요 기능

- **얼굴형 분석**: MediaPipe FaceMesh로 얼굴 랜드마크를 추출하고,
  Gradient Boosting 분류기로 5가지 얼굴형(Oval / Round / Square /
  Heart / Long)을 판별합니다.
- **피부톤 분석**: 이마·양 볼의 피부 영역만 샘플링해 CIELAB 기준으로
  웜/쿨/뉴트럴을 판별하고, ITA 명도로 퍼스널컬러 4계절을 구분합니다.
- **베스트 스타일 추천**: 얼굴형·성별·원하는 머리 길이/스타일에 맞는
  헤어스타일을 베스트 1개 + 대안 목록으로 추천합니다.
- **추천 근거 표시**: 각 추천에는 학술 문헌(Pasupa, Sunhem & Loo,
  2019, *Expert Systems With Applications*) Algorithm 1에 근거한 조건과
  조건 일치도가 함께 표시됩니다.
- **헤어 컬러 추천**: 퍼스널컬러에 맞는 추천/비추천 컬러를 색상 스와치와 함께 안내합니다.
- **워스트 스타일 안내**: 피하는 것이 좋은 스타일과, 그 근거의
  신뢰도(학술 근거 확인됨 / 근거 약함)를 함께 안내합니다.
- **연예인 예시**: 같은 얼굴형의 연예인 예시를 보여줍니다.
- **AI 합성 미리보기 (신규)**: 베스트 추천 스타일을 내 사진에 합성해 보여줍니다 (아래 참고).
- **결과 저장·공유**: 요약 카드 이미지 저장, 공유 링크, 결과 링크 저장.
- **로그인/회원가입**: Firebase Authentication 기반 (이메일 / 구글).

## 서비스 흐름

**기존 흐름**
1. 로그인 → 2. 사진 업로드/촬영 → 3. 얼굴형·피부톤 분석 → 4. 추천 스타일·컬러 확인(참고 이미지)

**개선된 최종 흐름 (교수님 피드백 반영 목표)**
1. 얼굴 사진 업로드 + 얼굴 품질 확인
2. 얼굴형 · 퍼스널컬러 분석
3. 맞춤형 헤어스타일 · 컬러 추천 (이유 · 적합도 · 이미지)
4. 추천 스타일 중 하나를 골라 내 사진에 가상 합성
5. 원본 vs 합성, 여러 스타일 결과 비교

현재 1차 구현은 4단계 중 "베스트 1개 합성"까지이며, 진행 상황은 [STATE.md](STATE.md) 참고.

## 신규: 가상 헤어스타일 체험 (AI 합성 미리보기)

- 베스트 추천 카드의 **"✨ AI로 이 스타일 미리 써보기"** 버튼으로 실행 (로그인 필요).
- 사용자 사진(긴 변 1024px JPEG로 축소한 사본)과 해당 스타일 참고 사진을
  Firebase Cloud Function으로 보내고, Function이 Google Gemini
  (`gemini-2.5-flash-image`) 이미지 편집 기능으로 합성 결과를 받아 돌려줍니다.
- **이 기능을 사용하면 얼굴 사진이 Google의 외부 AI 서비스로 전송됩니다.**
  나머지 분석·추천 기능은 모두 브라우저 안에서만 처리됩니다.
- 설계 및 고도화 계획: [docs/HAIRSTYLE_VIRTUAL_TRYON.md](docs/HAIRSTYLE_VIRTUAL_TRYON.md)

## 기술 스택

- Frontend: 순수 HTML / CSS / JavaScript (빌드 도구 없음)
- 얼굴 인식: [MediaPipe Face Mesh](https://developers.google.com/mediapipe)
- 얼굴형 분류: Gradient Boosting (`gb_model.json`으로 내보낸 모델을
  브라우저에서 직접 추론)
- 인증·DB: Firebase Authentication, Firestore (공유 링크)
- AI 합성: Firebase Cloud Functions (Node 22) + Google Gemini API (`@google/genai`)
- 저장/공유: html2canvas
- 배포: GitHub Pages (프론트), Firebase Functions (합성 API)
- Python 프로토타입: OpenCV + MediaPipe (웹캠 기반 실시간 분석 실험)

## 실행 방법

이 프로젝트는 별도 빌드 과정이 없는 정적 사이트입니다. 다만
`gb_model.json`을 `fetch`로 불러오기 때문에 `file://`로 직접 열면
CORS 문제로 동작하지 않습니다. 로컬 서버로 실행하세요.

```bash
python -m http.server 8000
```

이후 브라우저에서 `http://localhost:8000/index.html` 접속.

AI 합성 기능은 배포된 Cloud Function(`synthesizeHairstyle`)을 호출하며,
`localhost`와 사설망(`192.168.x.x`) 출처가 CORS 허용되어 있습니다.
Function을 직접 배포하려면 Firebase CLI와 `GEMINI_API_KEY` 시크릿 설정이 필요합니다
(키는 저장소에 포함하지 않습니다).

```bash
cd functions && npm install
firebase functions:secrets:set GEMINI_API_KEY
firebase deploy --only functions
```

## 프로젝트 구조

```
index.html          메인 페이지 (마크업)
style.css            스타일
script.js             핵심 로직 (얼굴 분석, 얼굴형 분류, 헤어 추천, AI 합성 호출, UI 렌더링)
gb_model.json        얼굴형 분류 Gradient Boosting 모델 (mean/scale/trees)
images/               헤어스타일·연예인·얼굴형 실루엣 이미지 에셋
functions/            Firebase Cloud Functions — Gemini 합성 프록시 (index.js)
docs/                 설계·명세·테스트·보고서 문서

face.py, face_image.py   OpenCV/MediaPipe 기반 얼굴형 분류 프로토타입 (웹캠/이미지)
skin.py, tone.py          피부 영역 추출·피부톤 분석 프로토타입 (웹캠)
```

`face.py`/`face_image.py`의 얼굴형 분류 로직은 초기 프로토타입으로,
실제 서비스(`script.js`)는 이후 별도로 학습한 Gradient Boosting
모델(`gb_model.json`)을 사용합니다.

## 얼굴형 분류기 검증

`gb_model.json`은 학계 공개 벤치마크 데이터셋인
[dsmlr/faceshape](https://github.com/dsmlr/faceshape) (Pasupa,
Sunhem & Loo, 2019 논문에 실제 사용된 500장 규모 데이터셋)로 out-of-domain
검증했을 때 72.6%의 정확도를 기록했습니다. 이는 해당 논문이 같은
데이터셋으로 직접 학습·평가해 보고한 최고 성능(70.33%, 수작업 특징 +
VGG-face + MKL 융합)과 동등하거나 약간 높은 수준입니다.

## 향후 개발 방향

- 추천된 여러 스타일 중 원하는 것을 골라 합성
- 원본 / 합성 결과 비교 화면과 스타일별 결과 갤러리
- 합성 전 외부 전송 동의 안내
- 합성 결과의 얼굴 보존 여부 자동 검증
- 입력 사진 품질 검사 (얼굴 크기 · 기울기 · 여러 명)

## 문서

- 개발 지침: [CLAUDE.md](CLAUDE.md) · 현재 상태: [STATE.md](STATE.md) · 변경 이력: [CHANGELOG.md](CHANGELOG.md)
- [docs/](docs/) — 개요, 아키텍처, 기능 명세, UI, 가상 체험 설계, 합성 평가, 테스트 계획, 최종보고서 노트
