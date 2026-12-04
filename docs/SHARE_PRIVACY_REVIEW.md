# 공유하기 기능 개인정보 점검 및 개선안

> 작성 2026-12-04. 1~9장은 커밋 d7e942b 기준 점검 결과(당시 코드 수정 없음).
> **같은 날 결정·구현 결과는 10장** — 1~9장의 "현재 상태" 서술은 개선 전 기준이다.
> 확인 근거: [코드] 코드 직접 확인 · [측정] 로컬 브라우저 측정(업로드 차단 상태) · [조회] Firebase CLI 계정으로 Google API 읽기 전용 조회 · [확인 필요] 저장소 밖 정보

## 1. 사진이 외부로 나가는 경로 전체 (2026-12-04 기준)

| 기능 | 버튼 | 사진이 가는 곳 | 고지·동의 |
|---|---|---|---|
| AI 합성 | ✨ AI로 이 스타일 미리 써보기 | Cloud Function → Google Gemini | ✅ P0 동의 (2026-11-30) |
| **공유하기** | 🔗 공유하기 | **Firestore `sharedResults` 컬렉션** | ❌ 없음 |
| 공유하기 실패 시 대체 | (자동) | 서버 전송 없음. 기기에서 PNG 생성 → OS 공유창/다운로드 | 사용자가 공유 대상 앱을 직접 선택 |
| 이미지로 저장 | 📥 이미지로 저장 | 서버 전송 없음 (기기에 다운로드) | 해당 없음 |
| 결과 링크 저장 | 🔖 결과 링크 저장 | 서버 전송 없음 (이 브라우저 localStorage) | 해당 없음 |

## 2. 공유하기 실제 전송 경로 [코드]

```
[🔗 공유하기] onclick="shareResult()"            index.html 결과 액션
  └ shareResult()                                 script.js 3136행
      ├ 분석 여부만 확인 (로그인 확인 없음)
      ├ buildThumbnailDataUrl(currentImage)        3293행 — 긴 변 480px, JPEG 품질 0.75
      ├ db.collection("sharedResults").add({      ★ 사진이 외부로 나가는 지점
      │     image: <JPEG data URL 문자열>,
      │     gender, hairLength, style,
      │     createdAt: serverTimestamp() })
      ├ Promise.race(add, 8초 타임아웃)
      │     ├ 성공 → ?shared=<문서ID>#analyze 링크 → navigator.share 또는 클립보드
      │     └ 실패/타임아웃 → shareResultAsImageFallback() (로컬 이미지 공유)
      └ (받는 사람) restoreSavedResultFromUrl()    3404행
            db.collection("sharedResults").doc(id).get() → 사진을 currentImage로 넣고 분석 자동 실행
```

## 3. 업로드 데이터 [코드][측정]

| 항목 | 내용 |
|---|---|
| 저장 위치 | **Firestore** 문서 필드 (Firebase Storage 아님). 사진은 base64 data URL **문자열**로 문서 안에 들어감 |
| 사진 종류 | 원본이 아닌 **축소 썸네일** — 긴 변 최대 480px, JPEG q0.75. 얼굴은 충분히 식별 가능한 해상도 |
| 함께 저장 | 성별, 선택한 머리 길이·스타일, 서버 생성 시각. **소유자(uid)·이메일 없음**, 분석 결과(얼굴형 등)도 저장 안 함 |
| 크기 측정 | face1(173×216) 6KB · face2(340×358) 20KB · face4(2041×3003) 34KB · face8(3024×4032) 32KB · face9 34KB · face11 34KB (필드 문자열 길이 기준, 로컬 측정, 업로드 없음) |
| 보관 기간 | 코드에 만료·삭제 로직 **없음**. Firestore TTL 정책 설정 여부는 **확인 필요**(콘솔) — 설정이 없다면 무기한 보관 |
| 삭제 기능 | **없음** (사용자도 앱도 지울 수 없음). 문서에 소유자 정보가 없어 본인 확인 수단도 없음 |
| 로그인 필요 여부 | 코드상 **필요 없음** — `#analyze` 주소로 들어오면 로그인 없이 분석·공유 가능. 실제 쓰기 허용 여부는 Firestore 보안 규칙에 달림 |
| 보안 규칙 | 저장소에 `firestore.rules` 없음 → 콘솔에서 관리 중. 내용 **확인 필요** |
| 사전 안내 | **없음** — 버튼을 누르는 즉시 업로드 |

## 4. 개인정보 보호상 문제점

| # | 문제 | 근거 | 심각도 |
|---|---|---|---|
| S1 | 업로드 전 고지·동의 없음 | [코드] | 높음 |
| S2 | 보관 기간·삭제 수단 없음 — 한번 공유한 얼굴 사진을 본인이 지울 수 없음 | [코드] | 높음 |
| S3 | **타임아웃 후에도 업로드가 계속될 수 있음** — 8초가 지나면 이미지 공유로 넘어가지만 `add()` 요청은 취소되지 않음. Firestore SDK는 쓰기를 재시도하므로 탭이 열려 있는 동안 나중에 업로드될 수 있고, 사용자는 링크를 받지 못해 존재를 모르는 문서가 남음 | [코드] SDK 동작 기반 추론, 실측 안 함 | 중간 |
| S4 | 보안 규칙이 `list`(컬렉션 전체 조회)를 허용하면 누구나 모든 공유 사진을 내려받을 수 있음. 문서 ID만으로 읽기 가능한 구조라 최소한 `get`은 공개 | [확인 필요] 콘솔 규칙 | 규칙에 따라 높음 |
| S5 | 받는 사람 화면에서 공유자의 사진이 `currentImage`가 됨 → 받는 사람이 다시 **공유하기**(재업로드)나 **AI 합성**(받는 사람의 동의로 공유자 얼굴이 Gemini에 전송)을 누를 수 있음 | [코드] | 중간 |
| S6 | 로그인 없이도 업로드 가능 → 악용(대량 업로드) 방지 수단은 규칙에만 의존 | [코드] + [확인 필요] | 중간 |
| S7 | (참고) "결과 링크 저장"은 사진 썸네일을 계정 구분 없이 localStorage에 최대 5개 보관 — 공용 PC에서 다음 사용자가 볼 수 있음. 외부 전송은 아님 | [코드] | 낮음 |

## 5. 권장 개선안

### 5-1. 동의 분리 원칙
- AI 합성 동의(`hsf_aiConsent_<uid>`, 항목 `gemini-face-photo-transfer`)와 **완전히 별개**로 둔다. 한쪽 동의가 다른 쪽을 대신하지 않는다.
- 공유는 매번 새 공개 링크를 만드는 행위이므로 **기억된 동의를 재사용하지 않고 공유할 때마다 확인**하는 방식을 권장 (AI 합성처럼 한 번 동의하면 끝나는 구조가 아님).
- 기록이 필요하면 별도 키·항목(`firestore-share-thumbnail`)·별도 버전 상수(`SHARE_CONSENT_VERSION`)를 쓴다.

### 5-2. 권장 확인 화면 (기존 `.ai-preview-modal` 스타일 재사용, 별도 모달 `#shareConsentModal`)

```
공유 링크 만들기 안내
─────────────────────────────
링크로 공유하면 분석에 사용한 얼굴 사진(축소본)이 서버(Firebase)에
저장되고, 링크를 아는 사람은 누구나 사진과 결과를 볼 수 있어요.
· 저장 기간: ○일 후 자동 삭제 (기간은 결정 필요)
· 직접 삭제: 공유 후 [공유 삭제]로 바로 지울 수 있어요

[취소]  [사진 없이 이미지로 공유]  [동의하고 링크 만들기]
```
- **사진 없이 이미지로 공유** = 기존 `shareResultAsImageFallback()` 재사용. 서버 업로드 없이 기기에서 만든 결과 카드 이미지를 OS 공유창으로 보냄.
- 취소·✕ 시 `db.collection(...).add()`를 아예 호출하지 않음 → Firestore 쓰기 요청 0건.

### 5-3. 업로드 처리 개선
1. **동의 후에만** 쓰기 함수 호출 (P0와 같은 이중 확인 구조).
2. **타임아웃 정리**: `add()` 대신 `const ref = collection.doc()`로 ID를 먼저 만들고 `ref.set()`. 타임아웃이 나면 `ref.delete()`를 이어서 요청 — Firestore는 같은 클라이언트의 쓰기 순서를 지키므로 늦게 올라가더라도 곧바로 삭제됨 (S3 해결).
3. **보관 기간**: 문서에 `expiresAt`(예: 생성 + N일) 필드 추가 + 콘솔에서 Firestore TTL 정책 설정. TTL 삭제는 만료 즉시가 아니라 일정 시간 내에 이뤄지므로 복원 화면에서도 `expiresAt`이 지났으면 표시하지 않음. N은 결정 필요.
4. **삭제 기능**: 로그인 사용자는 `ownerUid` 저장 → 공유 직후 안내와 함께 [공유 삭제] 제공, 규칙에서 본인만 삭제 허용. 비로그인 공유를 유지한다면 삭제용 비밀 토큰 방식 필요 → **공유하기도 로그인 사용자만 허용**하는 쪽을 권장 (AI 합성과 일관, 악용 방지).
5. **보안 규칙** (승인 필요, 저장소에 `firestore.rules`로 관리 권장): `list` 금지, `get`만 허용, `create`는 로그인 + 허용 필드·크기(예: image 문자열 길이 상한) 검증, `delete`는 소유자만, `update` 금지.
6. **받는 사람 화면 제한** (S5): `?shared=`로 열린 결과에서는 [공유하기]·[AI 합성] 버튼을 숨기거나 막고 "공유받은 결과" 표시. 받는 사람이 자기 사진으로 새로 분석하면 해제.
7. **기존 데이터**: 지금까지 쌓인 `sharedResults` 문서에는 만료 필드가 없어 TTL로 지워지지 않음 → 콘솔에서 일괄 삭제할지, 기존 링크를 유지할지 결정 필요.

## 6. 수정 대상 파일

| 파일 | 변경 | 승인 필요 |
|---|---|---|
| `index.html` | `#shareConsentModal` 추가, 공유 삭제 안내 영역 | 아니오 |
| `style.css` | 기존 `.ai-preview-*`, `.ai-consent-*` 재사용, 버튼 3개 배치용 소량 | 아니오 |
| `script.js` | `shareResult()` 앞단 확인 게이트, 업로드 분리 함수, 타임아웃 정리, `expiresAt`/`ownerUid`, 공유 삭제 함수, `restoreSavedResultFromUrl()` 만료 확인 + 받는 사람 모드 플래그, `resetPage()` 플래그 해제 | 아니오 |
| `firestore.rules` (신규) + `firebase.json` | 규칙을 저장소에서 관리·배포 | **예** (서버 설정 변경) |
| Firebase 콘솔 | TTL 정책, 기존 문서 정리 | **예** (사용자가 직접) |

## 7. 기존 기능 영향

| 기능 | 영향 |
|---|---|
| 얼굴형·피부톤·추천 | 없음 (관련 함수 수정 안 함) |
| AI 합성·P0 동의 화면·동의 기록 | 코드 변경 없음. 받는 사람 모드에서 합성 버튼을 막는 경우만 버튼 표시 조건이 추가됨 → P0 테스트(TC-40~53) 재실행 필요 |
| 로그인 | 변경 없음. 단 공유를 로그인 전용으로 하면 비로그인 사용자의 링크 공유가 막힘 (이미지 공유는 유지) |
| 이미 배포된 공유 링크 | 규칙에서 `get`을 유지하면 계속 열림. 만료 필드 확인 로직은 필드 없는 옛 문서를 어떻게 볼지 결정 필요 |
| 결과 링크 저장·이미지 저장 | 영향 없음 |

## 8. 구현 순서 (권장)

1. **SH-1** 공유 확인 모달 + 취소 시 업로드 0건 + "사진 없이 이미지로 공유" (코드만, 승인 불필요 범위)
2. **SH-2** 타임아웃 후 고아 문서 정리 (`doc()` + `set()` + `delete()`)
3. **SH-3** 받는 사람 모드에서 재공유·AI 합성 차단
4. **SH-4** `expiresAt` + 복원 시 만료 확인 → 콘솔 TTL 정책 (사용자 작업)
5. **SH-5** 로그인 전용 + `ownerUid` + 공유 삭제 + `firestore.rules` (승인 후)
6. 기존 `sharedResults` 정리 여부 결정·실행

테스트 계획은 [TEST_PLAN.md](TEST_PLAN.md) 2-2장.

## 9. 결정이 필요한 사항

1. 공유 링크 보관 기간 N일
2. 공유하기를 로그인 사용자 전용으로 바꿀지
3. 기존에 쌓인 공유 문서를 지울지
4. 현재 Firestore 보안 규칙 내용 (콘솔 → Firestore → 규칙 화면 확인 필요, 특히 `list`/`read` 허용 범위)

---

## 10. 결정 및 구현 결과 (2026-12-04)

### 10-1. 사용자 결정
| 항목 | 결정 |
|---|---|
| 보관 기간 | 생성 후 **7일**. `expiresAt` 저장 + 화면에서 만료 확인 + Firestore TTL 자동 삭제 |
| 로그인 | 링크 공유는 **로그인 사용자만**. 비로그인은 기기 내 이미지 공유 유지. 분석·추천은 제한 없음 |
| 기존 데이터 | 바로 삭제하지 않음. 개수·생성 시각·데이터 종류 확인 후 정리안 제시, 삭제는 별도 확인 |
| 보안 규칙 | 현재 규칙 확인 → 수정 범위 설명 → 승인 후 변경·배포. 목록 조회 금지, 문서 1개 읽기, 소유자만 삭제, uid·만료일 변조 차단 |
| 금지 | 이번 결정만으로 콘솔 설정 변경·기존 데이터 삭제를 하지 않음 |

### 10-2. 현재 Firestore 상태 확인 [조회] — 중요 발견
Firebase CLI에 로그인된 계정으로 Google API를 **읽기 전용** 조회했다 (설정 변경 없음).

| 확인 항목 | 결과 |
|---|---|
| 웹 앱이 쓰는 프로젝트 | `hairstylefinder` (CLI 기본 프로젝트와 같음) |
| `firestore.googleapis.com` (Cloud Firestore API) | **DISABLED** — Firestore 데이터베이스 목록 조회도 403 "API has not been used in project … or it is disabled" |
| Firebase Rules 배포 이력 (`firebaserules` releases) | **없음** (빈 목록) |
| 프로젝트 기본 리소스 위치 | 미지정 (`firebase projects:list`) |

**해석**
- 이 프로젝트에는 Firestore 데이터베이스가 만들어진 적이 없는 것으로 보인다. 따라서
  - **기존 `sharedResults` 문서는 0건**이고, 정리할 기존 데이터가 없다 (10-1의 "기존 데이터" 항목은 해당 없음).
  - **현재 배포된 보안 규칙도 없다.**
  - 개선 전 코드의 공유하기는 실제로는 업로드에 실패하고 항상 이미지 공유로 대체되었을 가능성이 높다
    (코드 주석 "Firestore가 프로젝트에서 아직 켜져 있지 않거나…"와 일치). 즉 S1~S6은 **실제 유출이 일어난 문제라기보다,
    Firestore를 켜는 순간 바로 현실화되는 잠재 문제**였다.
- 단, "API가 한 번도 켜진 적 없다"와 "켰다가 끈 것"은 이 조회만으로 구분되지 않는다. 껐다면 데이터가 남아 있을 수 있으나
  API가 꺼진 상태에서는 확인할 수 없다 → 콘솔 Firestore 화면에서 데이터베이스 존재 여부를 한 번 확인하면 확실해진다. [확인 필요]

### 10-3. 구현 내용 (SH-1~5 클라이언트) [코드]
| 단계 | 구현 | 위치 |
|---|---|---|
| SH-1 | 공유 클릭 시 `#shareModal` 안내만 표시. [동의하고 링크 만들기] / [서버에 올리지 않고 이미지로 공유] / [취소]. 취소·✕는 쓰기 0건. 동의는 공유 1회 단위(`shareConsentState`), 기록 저장 안 함, AI 동의와 무관 | `shareResult()`, `showShareConsentView()`, `agreeShareConsent()`, `cancelShareConsent()`, `closeShareModal()`, `shareWithoutUpload()` |
| SH-2 | `doc()`로 ID 선생성 → `set()`. 8초 타임아웃·권한 거부·업로드 중 창 닫기 시 같은 ID로 `delete()` 요청. 실패 후 자동 이미지 공유 대신 안내+버튼 (8초 뒤엔 `navigator.share`가 막힐 수 있어서) | `createShareLink()`, `discardShareDoc()` |
| SH-3 | `?shared=`로 열면 받는 사람 화면(`isViewingSharedResult`) — 안내 배너, 재공유 차단, AI 합성 버튼 숨김 + 진입 함수 2곳 차단. 사진 업로드·촬영·다시 촬영·다시 하기 시 해제하고 주소의 `?shared=` 제거 | `enterSharedResultView()`, `leaveSharedResultView()`, 카드 템플릿, `synthesizeHairstylePreview()`, `runHairstyleSynthesis()` |
| SH-4 | 문서에 `expiresAt`(생성 + 7일). 복원 시 만료됐거나 `expiresAt`이 없는(개선 전 방식) 문서는 사진을 표시하지 않음 | `isShareExpired()`, `restoreSavedResultFromUrl()` |
| SH-5 | 링크 공유 로그인 전용(비로그인은 버튼 비활성 + 안내), `ownerUid`·`noticeVersion` 저장, 공유 직후 [이 공유 링크 삭제], 본인이 자기 링크를 열면 배너에 [내가 만든 공유 링크 삭제] | `deleteMyShare()`, `refreshSharedViewOwnerButton()` |

문서 필드: `image`(480px JPEG data URL), `gender`, `hairLength`, `style`, `createdAt`(serverTimestamp), `expiresAt`, `ownerUid`, `noticeVersion`.

변경하지 않은 것: 얼굴형·피부톤 분석, 추천 알고리즘, P0 동의 화면·기록(`hsf_aiConsent_*`), 로그인, `functions/index.js`, `shareResultAsImageFallback()`, `buildThumbnailDataUrl()`.

### 10-4. 보안 규칙 초안 — `firestore.rules` (작성만, **배포 안 함**)
현재 배포된 규칙이 없으므로 "수정"이 아니라 **최초 규칙**이다. `firebase.json`에 `"firestore": {"rules": "firestore.rules"}` 등록.

| 동작 | 규칙 | 목적 |
|---|---|---|
| `get` (문서 1개 읽기) | `expiresAt`이 timestamp이고 현재 시각 이후일 때만 | 만료·옛 문서는 TTL 삭제 전이라도 읽기 거부 |
| `list` (목록 조회) | 항상 거부 | 공유 사진 일괄 수집 차단 |
| `create` | 로그인 + `ownerUid == 본인 uid` + 허용 필드만 + `createdAt == 서버 시각` + `expiresAt`이 현재~7일+1시간 이내 + `image` 문자열 200KB 이하 + `gender` male/female | uid 위조·만료일 연장·임의 필드/대용량 차단 (1시간은 폰 시계 오차 여유) |
| `update` | 항상 거부 | 생성 후 uid·만료일 변경 차단 |
| `delete` | 로그인 + `ownerUid == 본인 uid` | 본인만 삭제 |
| 다른 경로 | 규칙 없음 → 전부 거부 | 앱이 쓰는 컬렉션은 `sharedResults`뿐 (코드 전체 검색). Auth·Functions는 Firestore 규칙과 무관 |

- 규칙 문법·동작은 **미검증** (에뮬레이터 미설치, Firestore 미활성). 배포 전 콘솔 규칙 시뮬레이터 또는 에뮬레이터(설치 승인 필요)로 TC-71 확인 필요.
- 알려진 한계: 로그인 사용자가 짧은 시간에 많이 만드는 것(대량 업로드)은 규칙만으로 막기 어렵다 — App Check·횟수 제한은 범위 밖.

### 10-5. 링크 공유를 실제로 켜려면 필요한 작업 (모두 승인 후, 사용자 확인 하에)
1. Firestore 데이터베이스 생성 (콘솔). **위치는 나중에 바꿀 수 없음** — 선택 필요.
2. 규칙 배포: `firebase deploy --only firestore:rules` (데이터베이스 생성 직후, 첫 공유 전에).
3. TTL 정책: 컬렉션 그룹 `sharedResults`, 필드 `expiresAt` (콘솔 Firestore → TTL). TTL 삭제는 만료 즉시가 아니므로 앱·규칙에서 만료를 따로 확인한다(구현됨).
4. 배포 사이트에서 TC-63·67·68·71 실제 확인.
- 주의: `firebase.json`에 firestore 항목을 추가했으므로 Functions만 배포할 때는 `firebase deploy --only functions`를 쓴다 (옵션 없는 `firebase deploy`는 규칙 배포도 시도함).
- 켜지 않는 경우: 링크 공유는 지금처럼 실패 → 안내 후 이미지 공유로 진행된다 (사진이 서버에 저장되지 않음).

### 10-6. 테스트 결과
[TEST_PLAN.md](TEST_PLAN.md) 2-2장 — 로컬 자동 테스트 **35/35 통과**. 성공 경로는 페이지 안의 `db.collection`을 가짜 객체로 바꿔
앱 로직(쓰기 횟수·필드·삭제 요청)을 확인한 것이며, 실제 Firestore 저장·보안 규칙은 검증하지 않았다.

### 10-7. 결정: 링크 공유 끄기 (2026-12-04)
- Firestore를 켜지 않기로 결정. `script.js`의 `SHARE_LINK_ENABLED = false` → 공유하기는 안내 없이 바로 기기 내 이미지 공유(서버 전송 없음).
- SH-1~5 코드와 `firestore.rules`는 보존. 다시 켤 때: 10-5의 1~3 완료 → `SHARE_LINK_ENABLED = true` → TC-60~75 재확인.
