const firebaseConfig = {
  apiKey: "AIzaSyCAnXZv3pFlRbtT_adNh4FUwBDzm6dmOks",
  authDomain: "hairstylefinder.firebaseapp.com",
  projectId: "hairstylefinder",
  storageBucket: "hairstylefinder.firebasestorage.app",
  messagingSenderId: "173329146710",
  appId: "1:173329146710:web:42578a64fc95a6c0d86cf7"
};
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

let currentImage = null;
let faceLandmarks = null;
let gender = "female";
let activeCamera = null;
let lastRecommend = [];
let lastSynthCandidates = []; // AI 합성 가능한 스타일 (베스트 + 대안)
let aiSynthTarget = null;     // 이번에 합성할 스타일 — 동의 화면을 거쳐도 유지
let aiSynthRequestSeq = 0;    // 합성 요청 번호 — 늦게 온 이전 응답이 최신 결과를 덮지 않게
let lastFaceShape = null;     // 마지막 분석 얼굴형 키 (예: "Long Face") — 공유 카드 설명 선택용
let lastAiPreview = null;     // 화면에 표시 중인 합성 결과 {dataUrl, mimeType, styleName} — 저장 버튼용
let authMode = "login";

let gbModel = null;
const gbModelPromise = fetch("gb_model.json")
  .then(r => r.json())
  .then(m => { gbModel = m; return m; })
  .catch(err => { console.error("GB 모델 로드 실패:", err); });

function evalGBTree(tree, x){
  let node = 0;
  while(tree[node][0] !== -2){
    const feat = tree[node][0];
    const thr = tree[node][1];
    node = x[feat] <= thr ? tree[node][2] : tree[node][3];
  }
  return tree[node][4];
}

/* ===== 로그인 ===== */

function showPage(pageId){
  document.getElementById("mainPage").classList.remove("active");
  document.getElementById("analyzePage").classList.remove("active");

  document.getElementById(pageId).classList.add("active");
}

function openAuthModal(mode){
  authMode = mode === "signup" ? "signup" : "login";

  document.getElementById("authModalTitle").textContent =
    authMode === "signup"
      ? "회원가입"
      : "Hair Style Finder에 오신 것을 환영합니다";

  document.getElementById("authSubmitBtn").textContent =
    authMode === "signup" ? "가입하기" : "로그인";

  document.getElementById("authModalOverlay").classList.add("open");
  document.body.style.overflow = "hidden";
}

function closeAuthModal(){
  document.getElementById("authModalOverlay").classList.remove("open");
  document.body.style.overflow = "";
}

function handleOverlayClick(event){
  if(event.target === event.currentTarget){
    closeAuthModal();
  }
}

function showLogin(){
  openAuthModal("login");
}

function showSignup(){
  openAuthModal("signup");
}

function togglePasswordVisibility(){
  const pwInput = document.getElementById("authPassword");
  const toggleBtn = document.getElementById("pwToggleBtn");
  const show = pwInput.type === "password";

  pwInput.type = show ? "text" : "password";
  toggleBtn.textContent = show ? "🙈" : "👁";
}

async function login(){
  const id = document.getElementById("authEmail").value.trim();
  const pw = document.getElementById("authPassword").value.trim();

  if(id === "" || pw === ""){
    alert("이메일과 비밀번호를 입력해주세요.");
    return;
  }

  try{
    if(authMode === "signup"){
      await auth.createUserWithEmailAndPassword(id, pw);
      alert("가입이 완료되었습니다!");
    } else {
      await auth.signInWithEmailAndPassword(id, pw);
    }

    localStorage.setItem("login","true");
    localStorage.setItem("userId", id);

    closeAuthModal();

    location.hash = "analyze";
    showPage("analyzePage");

  } catch(error){
    if(error.code === "auth/email-already-in-use"){
      alert("이미 가입된 이메일입니다. 로그인해주세요.");
    } else if(error.code === "auth/weak-password"){
      alert("비밀번호는 6자 이상이어야 합니다.");
    } else if(error.code === "auth/invalid-credential" || error.code === "auth/wrong-password"){
      alert("이메일 또는 비밀번호가 올바르지 않습니다.");
    } else if(error.code === "auth/invalid-email"){
      alert("올바른 이메일 형식이 아닙니다.");
    } else {
      alert("오류가 발생했습니다: " + error.message);
    }
  }
}

function initGoogleLogin(){
  google.accounts.id.initialize({
    client_id: "173329146710-ub3mf93qrt7f8k02tr80ptr9p6rnhf0u.apps.googleusercontent.com",
    callback: handleGoogleCredential
  });

  google.accounts.id.renderButton(
    document.getElementById("googleLoginBtn"),
    { theme: "outline", size: "large", width: 280 }
  );
}

function handleGoogleCredential(response){
  const payload = JSON.parse(atob(response.credential.split(".")[1]));

  // 지금까지는 localStorage에 "로그인했다"는 표시만 남기고, 실제
  // Firebase Auth 로그인은 한 번도 안 시키고 있었다. 그래서
  // auth.currentUser가 계속 null이라 getIdToken()이 필요한 기능
  // (AI 합성 미리보기)이 구글 로그인 사용자한테는 항상 실패했다 —
  // 구글 자격증명으로 Firebase Auth에도 실제로 로그인시킨다.
  const credential =
  firebase.auth.GoogleAuthProvider.credential(response.credential);

  auth.signInWithCredential(credential).catch(error=>{
    console.error("Firebase Google 로그인 실패:", error);
  });

  localStorage.setItem("login", "true");
  localStorage.setItem("userId", payload.email);
  localStorage.setItem("userName", payload.name);

  alert(payload.name + "님, 환영합니다!");

  closeAuthModal();

  location.hash = "analyze";
  showPage("analyzePage");
}

window.addEventListener("load", initGoogleLogin);

function logout(){
  auth.signOut().catch(err => console.error("로그아웃 오류:", err));

  localStorage.removeItem("login");
  localStorage.removeItem("userId");

  history.pushState({page:"main"}, "", "#main");
  showPage("mainPage");
}


/* ===== 얼굴형 ===== */

const shapeImages = {

  "Oval Face":"images/oval_shape.png",

  "Round Face":"images/round_shape.png",

  "Heart Face":"images/heart_shape.png",

  "Long Face":"images/long_shape.png",

  "Square Face":"images/square_shape.png"

};

const shapeKorean = {

  "Oval Face":"타원형",

  "Round Face":"둥근형",

  "Heart Face":"하트형",

  "Long Face":"긴 얼굴형",

  "Square Face":"각진형"

};

const skinToneDB = {

  warm:{
    name:"웜톤",
    recommend:[
      "초코 브라운",
      "카라멜 브라운",
      "골드 브라운"
    ],
    avoid:[
      "애쉬 그레이",
      "실버",
      "플래티넘"
    ]
  },

  cool:{
    name:"쿨톤",
    recommend:[
      "애쉬 브라운",
      "애쉬 그레이",
      "블루 블랙"
    ],
    avoid:[
      "오렌지 브라운",
      "골드 브라운",
      "레드 브라운"
    ]
  },

  neutral:{
    name:"뉴트럴톤",
    recommend:[
      "내추럴 블랙",
      "다크 브라운",
      "모카 브라운"
    ],
    avoid:[
      "비비드 레드",
      "브라이트 오렌지",
      "플래티넘"
    ]
  }

};

/* -----------------------------------------------------
   [피부톤 4계절 확장] 기존 웜/쿨/뉴트럴 판정은 그대로 두고,
   웜·쿨 톤에 한해 이미 계산해둔 ITA(밝기) 값으로 한 단계 더
   세분화한다 — 한국 퍼스널컬러 업계에서 통용되는 봄웜/여름쿨/
   가을웜/겨울쿨 분류. 뉴트럴톤은 4계절 어느 쪽에도 속하지 않는
   경계 영역이라 기존과 동일하게 세부 계절 없이 유지한다.
   ITA >= 28("중간" 밝기 이상)을 밝은 쪽(봄/여름), 미만을
   깊은 쪽(가을/겨울)으로 나눈다 — itaToBrightness()의 "중간"
   경계값을 그대로 재사용한 것.
   ----------------------------------------------------- */
const SEASON_ITA_THRESHOLD = 28;

const seasonDB = {

  springWarm:{
    name:"봄웜",
    recommend:[
      "캐러멜 브라운",
      "허니 브라운",
      "오렌지 브라운"
    ],
    avoid:[
      "애쉬 그레이",
      "버건디",
      "플래티넘"
    ]
  },

  autumnWarm:{
    name:"가을웜",
    recommend:[
      "초코 브라운",
      "카키 브라운",
      "다크 카라멜"
    ],
    avoid:[
      "애쉬 그레이",
      "실버",
      "플래티넘"
    ]
  },

  summerCool:{
    name:"여름쿨",
    recommend:[
      "로즈 브라운",
      "라벤더 애쉬",
      "애쉬 브라운"
    ],
    avoid:[
      "오렌지 브라운",
      "골드 브라운",
      "레드 브라운"
    ]
  },

  winterCool:{
    name:"겨울쿨",
    recommend:[
      "블루 블랙",
      "다크 애쉬",
      "버건디 브라운"
    ],
    avoid:[
      "오렌지 브라운",
      "골드 브라운",
      "베이지 브라운"
    ]
  }

};

/* skinToneDB/seasonDB의 추천·비추천 컬러는 전부 이름(텍스트)만
   저장되어 있어서, "초코 브라운"이 정확히 어떤 색인지 한눈에 안
   들어온다는 피드백에 대응해 대표 색상 코드를 붙여준다. 실제 염색
   결과는 원래 모발 색·탈색 정도에 따라 달라지므로, 이건 "정확한
   결과 색"이 아니라 색감을 가늠하기 위한 대표 색상이다. */
const HAIR_COLOR_SWATCHES = {
  "초코 브라운":"#3B2414",
  "카라멜 브라운":"#8B5A2B",
  "골드 브라운":"#9C6B30",
  "애쉬 그레이":"#8C8680",
  "실버":"#C0C0C0",
  "플래티넘":"#E5E4E2",
  "애쉬 브라운":"#6B5B4D",
  "블루 블랙":"#0F1A2B",
  "오렌지 브라운":"#A85C32",
  "레드 브라운":"#7B2D26",
  "내추럴 블랙":"#1C1C1C",
  "다크 브라운":"#3B2A1F",
  "모카 브라운":"#5C4033",
  "비비드 레드":"#C41E3A",
  "브라이트 오렌지":"#E8641C",
  "캐러멜 브라운":"#9C6A3E",
  "허니 브라운":"#B07A3E",
  "버건디":"#6D1B2C",
  "카키 브라운":"#6B5842",
  "다크 카라멜":"#6E4524",
  "로즈 브라운":"#8D5A54",
  "라벤더 애쉬":"#8A7F94",
  "다크 애쉬":"#4A4540",
  "버건디 브라운":"#5C2A2E",
  "베이지 브라운":"#A98868"
};

function getSeason(tone, ita){

  if(tone === "warm"){
    return ita >= SEASON_ITA_THRESHOLD ? "springWarm" : "autumnWarm";
  }

  if(tone === "cool"){
    return ita >= SEASON_ITA_THRESHOLD ? "summerCool" : "winterCool";
  }

  return null;
}

/* ===== 피부톤 분석 =====

   [개선] 기존에는 사진 전체(배경·옷·머리카락 포함) 픽셀을 평균 내서
   R값과 B값만 단순 비교했기 때문에, 배경이나 옷 색에 따라 결과가
   크게 흔들리는 문제가 있었습니다.

   개선된 방식:
   1) 얼굴형 분석에 쓰는 랜드마크를 그대로 활용해 이마·양쪽 볼
      영역의 픽셀만 골라서 샘플링 (배경/머리카락/옷 배제)
   2) 그 픽셀들을 HSV로 변환해 Hue·Saturation 기준으로
      Warm/Cool/Neutral 3단계 분류 (기존엔 Neutral이 코드상 존재하지 않았음)
   3) CIELAB 변환 + ITA(Individual Typology Angle) 공식으로
      피부 밝기(명도)까지 함께 계산 — 추후 퍼스널컬러 4계절
      확장의 기반이 되는 값
   ----------------------------------------------------------- */

function rgbToHsv(r, g, b){

  r /= 255; g /= 255; b /= 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;

  if(d !== 0){

    if(max === r) h = ((g - b) / d) % 6;
    else if(max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;

    h *= 60;
    if(h < 0) h += 360;

  }

  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;

  return { h, s, v };
}

function rgbToLab(r, g, b){

  // sRGB -> linear RGB
  function toLinear(c){
    c /= 255;
    return c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92;
  }

  const rl = toLinear(r);
  const gl = toLinear(g);
  const bl = toLinear(b);

  // linear RGB -> XYZ (sRGB, D65)
  const x = rl * 0.4124 + gl * 0.3576 + bl * 0.1805;
  const y = rl * 0.2126 + gl * 0.7152 + bl * 0.0722;
  const z = rl * 0.0193 + gl * 0.1192 + bl * 0.9505;

  // XYZ -> Lab (D65 white point)
  const xn = x / 0.95047;
  const yn = y / 1.00000;
  const zn = z / 1.08883;

  function f(t){
    return t > 0.008856 ? Math.cbrt(t) : (7.787 * t) + 16 / 116;
  }

  const fx = f(xn), fy = f(yn), fz = f(zn);

  const L = (116 * fy) - 16;
  const a = 500 * (fx - fy);
  const bLab = 200 * (fy - fz);

  return { L, a, b: bLab };
}

function calcITA(L, bLab){
  return Math.atan((L - 50) / bLab) * (180 / Math.PI);
}

function itaToBrightness(ita){

  if(ita > 55) return "매우 밝음";
  if(ita > 41) return "밝음";
  if(ita > 28) return "중간";
  if(ita > 10) return "어두운 편";
  if(ita > -30) return "갈색";
  return "어두움";
}

function samplePatch(imgData, canvas, cx, cy, radius){

  let r = 0, g = 0, b = 0, count = 0;

  const w = canvas.width;
  const h = canvas.height;

  for(let dy = -radius; dy <= radius; dy++){
    for(let dx = -radius; dx <= radius; dx++){

      const px = Math.round(cx + dx);
      const py = Math.round(cy + dy);

      if(px < 0 || py < 0 || px >= w || py >= h) continue;

      const idx = (py * w + px) * 4;

      r += imgData.data[idx];
      g += imgData.data[idx + 1];
      b += imgData.data[idx + 2];

      count++;

    }
  }

  if(count === 0) return null;

  return { r: r / count, g: g / count, b: b / count };
}

function detectSkinTone(){

  const canvas = document.getElementById("canvas");
  const ctx = canvas.getContext("2d");

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  // 얼굴형 분석 때와 동일한 방식으로 픽셀 좌표 변환
  // (회전 정렬은 하지 않음 — 실제 이미지 픽셀 위치를 그대로 읽어야 하므로)
  const lm = toPixelLandmarks(faceLandmarks, canvas);

  // 이마 중앙(151) + 양쪽 볼(50, 280) — 눈/입술/머리카락 경계를 피한
  // 안전한 피부 영역 포인트
  const samplePoints = [
    lm[151], // 이마 중앙 (눈썹 사이 위쪽)
    lm[50],  // 왼쪽 볼
    lm[280], // 오른쪽 볼
    lm[108], // 왼쪽 이마
    lm[337], // 오른쪽 이마
  ];

  const patchRadius = Math.max(3, Math.round(canvas.width * 0.01));

  let r = 0, g = 0, b = 0, n = 0;

  samplePoints.forEach(function(p){

    const patch = samplePatch(imgData, canvas, p.x, p.y, patchRadius);

    if(patch){
      r += patch.r;
      g += patch.g;
      b += patch.b;
      n++;
    }

  });

  if(n === 0){
    // 랜드마크 기반 샘플링이 실패하면(드묾) 기존 방식으로 대체
    return { tone:"neutral", ita:0 };
  }

  r /= n; g /= n; b /= n;

  const hsv = rgbToHsv(r, g, b);
  const lab = rgbToLab(r, g, b);
  const ita = calcITA(lab.L, lab.b);

  // 참고용 로그 (콘솔에서 실제 값 확인 가능)
  console.log(
    "[피부톤] RGB:", Math.round(r), Math.round(g), Math.round(b),
    "| Lab b*(황색축):", lab.b.toFixed(1),
    "| ITA:", ita.toFixed(1), "(" + itaToBrightness(ita) + ")"
  );

  /* 웜/쿨 판단은 HSV Hue가 아니라 LAB의 b*(황색-청색 축) 값을 씁니다.
     피부색은 원래 파란 계열 Hue가 나올 수 없어서(항상 붉은-주황
     계열), Hue 임계값 비교는 애초에 잘 맞지 않는 방법이었습니다.
     b*가 높을수록 황색(웜), 낮을수록 상대적으로 붉은/핑크(쿨) 기운이
     강하다는 게 피부색 과학에서 쓰는 실제 기준입니다. */
  if(lab.b > 21){
    return { tone:"warm", ita };
  }

  if(lab.b < 15){
    return { tone:"cool", ita };
  }

  return { tone:"neutral", ita };
}

/* ===== 성별 ===== */

/* 스타일 선택 드롭다운 — 여성은 Algorithm 1이 실제로 쓰는 속성
   (생머리/웨이브/믹스)을 그대로 보여주고, 남성은 Algorithm 1을
   적용하지 않으므로(hairDetailByConvention) 원래 쓰던 남성
   그루밍 어휘(깔끔/캐주얼/부드러운)를 보여준다. hairDB의 남성
   항목 style 필드도 이 어휘로 맞춰져 있다. */
const STYLE_OPTIONS_FEMALE = `
  <option value="">스타일 선택</option>
  <option value="straight">생머리</option>
  <option value="wavy">웨이브</option>
  <option value="mix">믹스 (일부 웨이브)</option>
`;

const STYLE_OPTIONS_MALE = `
  <option value="">스타일 선택</option>
  <option value="clean">깔끔</option>
  <option value="casual">캐주얼</option>
  <option value="soft">부드러운</option>
`;

function setGender(g){

  gender = g;

  const styleSelect =
  document.getElementById("styleSelect");

  styleSelect.innerHTML =
  g === "male" ? STYLE_OPTIONS_MALE : STYLE_OPTIONS_FEMALE;

  document
  .getElementById("maleBtn")
  .classList
  .remove("active");

  document
  .getElementById("femaleBtn")
  .classList
  .remove("active");

  if(g==="male"){
    document
    .getElementById("maleBtn")
    .classList
    .add("active");
  }
  else{
    document
    .getElementById("femaleBtn")
    .classList
    .add("active");
  }
}

/* ===== MediaPipe ===== */

const faceMesh = new FaceMesh({
  locateFile:(file)=>{
    return `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`;
  }
});

faceMesh.setOptions({

  maxNumFaces:1,

  refineLandmarks:true,

  minDetectionConfidence:0.5,

  minTrackingConfidence:0.5

});

faceMesh.onResults(onResults);

function onResults(results){

  if(
    results.multiFaceLandmarks &&
    results.multiFaceLandmarks.length > 0
  ){

    faceLandmarks =
    results.multiFaceLandmarks[0];

  }
  else{

    faceLandmarks = null;

  }
}

async function startCamera(){

  if(activeCamera){
    activeCamera.stop();
    activeCamera = null;
  }

  if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
    alert("이 브라우저에서는 카메라를 사용할 수 없습니다.");
    return;
  }

  let stream;

  try{

    // 모바일에서 얼굴 인식을 위해 후면이 아닌 전면 카메라를 우선 사용
    // (ideal이라 전면 카메라가 없는 데스크톱 웹캠에서도 그대로 동작함)
    stream =
    await navigator.mediaDevices.getUserMedia({
      video:{
        facingMode:{ ideal:"user" }
      }
    });

  }
  catch(error){

    console.error(error);

    if(error.name === "NotAllowedError"){
      alert("카메라 권한이 거부되었습니다. 브라우저 설정에서 카메라 권한을 허용해주세요.");
    }
    else if(error.name === "NotFoundError"){
      alert("사용 가능한 카메라를 찾을 수 없습니다.");
    }
    else{
      alert("카메라를 시작할 수 없습니다.");
    }

    return;

  }

  const video =
  document.getElementById("camera");

  const preview =
  document.getElementById("preview");

  video.srcObject = stream;
  video.style.display = "block";
  preview.style.display = "none";

  const camera = new Camera(video,{

    onFrame: async ()=>{

      await faceMesh.send({
        image:video
      });

    },

    width:640,
    height:480

  });

  camera.start();

  activeCamera = camera;

  // 어떤 버튼을 눌러야 촬영되는지 헷갈린다는 피드백 — 라이브 카메라가
  // 켜져 있을 때만 원형 촬영 버튼을 보여주고, 다시 촬영 버튼은 숨긴다.
  document.getElementById("shutterBtn").style.display = "block";
  document.getElementById("retakeBtn").style.display = "none";
}

async function capturePhoto(){

  const video =
  document.getElementById("camera");

  const canvas =
  document.getElementById("canvas");

  const preview =
  document.getElementById("preview");

  const ctx =
  canvas.getContext("2d");

  canvas.width =
  video.videoWidth;

  canvas.height =
  video.videoHeight;

  // #camera는 CSS로 좌우반전(scaleX(-1))되어 거울처럼 보이므로,
  // 캔버스에 한 번 더 반전을 걸어 실제 저장/분석되는 사진은
  // 좌우반전 없는 정상 방향으로 남도록 처리
  ctx.save();

  ctx.translate(canvas.width, 0);
  ctx.scale(-1, 1);

  ctx.drawImage(
    video,
    0,
    0
  );

  ctx.restore();

  /* 촬영 즉시 웹캠 루프를 멈춘다. 계속 켜둔 채로 두면 백그라운드의
     onFrame이 (좌우반전되지 않은) 원본 비디오 프레임을 계속
     faceMesh로 보내서, 아래에서 다시 계산하는 "정방향 보정 사진
     기준" 랜드마크를 뒤이어 덮어써버리는 문제가 있었다. 그 결과
     분석 상세의 측정선 오버레이가 실제 사진과 어긋나 보였음. */
  if(activeCamera){
    activeCamera.stop();
    activeCamera = null;
  }

  if(video.srcObject){
    video.srcObject.getTracks().forEach(track => track.stop());
    video.srcObject = null;
  }

  // 직접 촬영한 사진이므로 받는 사람 화면이었다면 해제
  leaveSharedResultView();

  currentImage =
  canvas.toDataURL("image/png");

  preview.src =
  currentImage;

  preview.style.display = "block";
  video.style.display = "none";

  // 촬영이 끝났으니 원형 촬영 버튼은 숨기고, 다시 찍고 싶을 때 쓸
  // "다시 촬영" 버튼을 보여준다.
  document.getElementById("shutterBtn").style.display = "none";
  document.getElementById("retakeBtn").style.display = "block";

  faceLandmarks = null;

  /* preview.src를 막 바꾼 직후라 이미지가 디코딩되기 전일 수 있다.
     로드가 끝나기 전에 faceMesh.send(preview)를 호출하면 이전
     프레임이나 빈 이미지를 기준으로 랜드마크를 계산해버려서,
     실제 저장된 사진과 좌표가 어긋나는 원인이 될 수 있으므로
     완전히 로드될 때까지 기다린다. */
  if(!(preview.complete && preview.naturalWidth > 0)){
    await new Promise((resolve)=>{
      preview.onload = resolve;
    });
  }

  await faceMesh.send({
    image:preview
  });
}

// "다시 촬영" 버튼용 — 찍었거나 업로드한 사진을 지우고 라이브 카메라를
// 처음 상태(startCamera 직후)로 다시 띄운다.
async function retakePhoto(){

  leaveSharedResultView();

  currentImage = null;
  faceLandmarks = null;

  const preview =
  document.getElementById("preview");

  preview.src = "";
  preview.style.display = "none";

  await startCamera();
}

async function uploadImage(event){

  const file =
  event.target.files[0];

  if(!file) return;

  // 공유받은 결과를 보다가 내 사진을 올리면 받는 사람 화면을 해제한다.
  leaveSharedResultView();

  faceLandmarks = null;
  currentImage = null;

  const img =
  new Image();

  img.src =
  URL.createObjectURL(file);

  img.onload = async ()=>{

    const canvas =
    document.getElementById("canvas");

    const ctx =
    canvas.getContext("2d");

    canvas.width =
    img.naturalWidth;

    canvas.height =
    img.naturalHeight;

    ctx.drawImage(
      img,
      0,
      0,
      canvas.width,
      canvas.height
    );

    currentImage =
    canvas.toDataURL("image/png");

    const preview =
    document.getElementById("preview");

    preview.src =
    currentImage;

    preview.style.display = "block";

    document
    .getElementById("camera")
    .style
    .display = "none";

    // 파일로 업로드한 경우에도 촬영 버튼은 의미가 없으니 숨기고,
    // "다시 촬영"으로 라이브 카메라로 돌아갈 수 있게 해준다.
    document.getElementById("shutterBtn").style.display = "none";
    document.getElementById("retakeBtn").style.display = "block";

    try{

      await faceMesh.send({
        image:img
      });

    }
    catch(error){

      console.error(error);

      alert(
        "얼굴 분석 중 오류가 발생했습니다."
      );

    }
  };
}

function dist(a,b){

  return Math.sqrt(
    Math.pow(a.x-b.x,2) +
    Math.pow(a.y-b.y,2)
  );
}

function angle(a,b,c){

  const ba = {
    x:a.x-b.x,
    y:a.y-b.y
  };

  const bc = {
    x:c.x-b.x,
    y:c.y-b.y
  };

  const dot =
  ba.x*bc.x + ba.y*bc.y;

  const mag1 =
  Math.sqrt(
    ba.x*ba.x + ba.y*ba.y
  );

  const mag2 =
  Math.sqrt(
    bc.x*bc.x + bc.y*bc.y
  );

  const cos =
  dot / (mag1*mag2);

  return Math.acos(
    Math.min(
      Math.max(cos,-1),
      1
    )
  ) * 180 / Math.PI;
}

function clamp(value,min,max){

  return Math.max(
    min,
    Math.min(max,value)
  );
}

/* -----------------------------------------------------
   [1단계 추가] 정규화 좌표(0~1) → 실제 픽셀 좌표로 변환
   MediaPipe 랜드마크는 x는 이미지 가로폭, y는 이미지 세로폭
   기준으로 각각 다르게 정규화되어 있어서, 이미지가 정사각형이
   아니면 dist()/angle() 계산이 비율만큼 왜곡됩니다.
   ----------------------------------------------------- */
function toPixelLandmarks(landmarksRaw, canvas){

  const w = canvas.width;
  const h = canvas.height;

  return landmarksRaw.map(function(lm){
    return {
      x: lm.x * w,
      y: lm.y * h
    };
  });
}

/* -----------------------------------------------------
   [1단계 추가] 얼굴 회전(roll) 보정
   두 눈 바깥쪽 끝점(33, 263)을 기준으로 얼굴이 기울어진
   각도를 구하고, 그 각도만큼 모든 랜드마크를 반대로 회전시켜
   "수평으로 정렬된" 좌표로 만듭니다. 사진 속 고개가 살짝
   기울어져 있어도 측정값이 흔들리지 않게 하기 위한 단계입니다.
   ----------------------------------------------------- */
function alignLandmarks(pixelLandmarks){

  const rightEye = pixelLandmarks[33];
  const leftEye  = pixelLandmarks[263];

  const rollAngle = Math.atan2(
    leftEye.y - rightEye.y,
    leftEye.x - rightEye.x
  );

  const cx = (rightEye.x + leftEye.x) / 2;
  const cy = (rightEye.y + leftEye.y) / 2;

  const cos = Math.cos(-rollAngle);
  const sin = Math.sin(-rollAngle);

  return pixelLandmarks.map(function(p){

    const dx = p.x - cx;
    const dy = p.y - cy;

    return {
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos
    };
  });
}

/* -----------------------------------------------------
   [1단계 추가] 위 두 단계를 한번에 처리하는 헬퍼 함수
   ----------------------------------------------------- */
function getAlignedLandmarks(landmarksRaw){

  const canvas = document.getElementById("canvas");

  const pixelLandmarks = toPixelLandmarks(landmarksRaw, canvas);
  const aligned = alignLandmarks(pixelLandmarks);

  return aligned;
}

/* -----------------------------------------------------
   [분석 상세 - 시각화] 실제 업로드 사진 위에 판별 근거로 쓰인
   측정선(세로/가로, 턱/광대, 이마/턱, 턱 각도)을 그려서 보여준다.
   landmarksRaw는 MediaPipe 원본(0~1 정규화, 회전 보정 전) 좌표를
   그대로 쓴다 — 캔버스에 표시되는 원본 사진과 좌표계가 그대로
   맞아야 하므로, 분류 계산에 쓰인 회전 보정 좌표(lm)와는 별개다.
   ----------------------------------------------------- */
function drawMeasurementOverlay(landmarksRaw, values){

  const canvas =
  document.getElementById("measureCanvas");

  if(!canvas || !currentImage) return;

  const ctx = canvas.getContext("2d");

  const img = new Image();

  img.onload = ()=>{

    const size = 320;

    canvas.width = size;
    canvas.height = size;

    const scale =
    Math.min(size / img.naturalWidth, size / img.naturalHeight);

    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const offX = (size - drawW) / 2;
    const offY = (size - drawH) / 2;

    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, offX, offY, drawW, drawH);

    const pt = (i)=>({
      x: offX + landmarksRaw[i].x * drawW,
      y: offY + landmarksRaw[i].y * drawH
    });

    function line(a, b, color){
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      [a, b].forEach(p=>{
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    line(pt(10), pt(152), "#ef4444");   // 세로(이마-턱)
    line(pt(234), pt(454), "#ef4444");  // 가로(좌-우)
    line(pt(172), pt(397), "#3b82f6");  // 턱선
    line(pt(93), pt(323), "#3b82f6");   // 광대
    line(pt(103), pt(332), "#22c55e");  // 이마
    line(pt(172), pt(152), "#f59e0b");  // 턱 각도(왼쪽 변)
    line(pt(397), pt(152), "#f59e0b");  // 턱 각도(오른쪽 변)

    ctx.font = "bold 13px 'Malgun Gothic', sans-serif";
    ctx.fillStyle = "#111827";
    ctx.fillRect(6, 6, 128, 78);
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(6, 6, 128, 78);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#111827";
    ctx.fillText(`세로/가로 ${values.lw.toFixed(2)}`, 12, 22);
    ctx.fillText(`턱/광대 ${values.jc.toFixed(2)}`, 12, 40);
    ctx.fillText(`이마/턱 ${values.fj.toFixed(2)}`, 12, 58);
    ctx.fillText(`턱 각도 ${values.ja.toFixed(0)}°`, 12, 76);
  };

  img.src = currentImage;

  canvas.style.display = "block";

  const legend =
  document.getElementById("measureLegend");

  if(legend) legend.style.display = "flex";
}

function linearScore(
  value,
  target,
  tolerance,
  maxScore
){

  const diff =
  Math.abs(value-target);

  if(diff >= tolerance) return 0;

  return Math.round(
    (1 - diff / tolerance) * maxScore
  );
}

function classifyDetailed(lw, jc, fj, fc, ja, twCw, chinTaper, jawSquareness, widthUniformity, chinAngle){

  const model = gbModel;
  const rawInput = [lw, jc, fj, fc, ja, twCw, chinTaper, jawSquareness, widthUniformity, chinAngle];
  const z = rawInput.map(function(v,i){ return (v - model.mean[i]) / model.scale[i]; });

  const nClasses = model.classes.length;
  const raw = model.init.slice();

  for(let s=0; s<model.trees.length; s++){
    const stage = model.trees[s];
    for(let c=0; c<nClasses; c++){
      raw[c] += model.learning_rate * evalGBTree(stage[c], z);
    }
  }

  const maxRaw = Math.max.apply(null, raw);
  const expScores = raw.map(function(v){ return Math.exp(v - maxRaw); });
  const sumExp = expScores.reduce(function(a,b){ return a+b; }, 0);

  const result = model.classes.map(function(cls, c){
    return {
      shape: cls,
      raw: Math.round((expScores[c]/sumExp)*100),
      percent: Math.round((expScores[c]/sumExp)*100)
    };
  }).sort(function(a,b){ return b.percent - a.percent; });

  return {
    shape: result[0].shape,
    subShape: result[1].shape,
    scores: result,
    values: {lw:lw,jc:jc,fj:fj,fc:fc,ja:ja}
  };
}

function getAnalysisReason(analysis){

  const shape =
  analysis.shape;

  const values =
  analysis.values;

  const lw =
  values.lw.toFixed(2);

  const jc =
  values.jc.toFixed(2);

  const fj =
  values.fj.toFixed(2);

  const fc =
  values.fc.toFixed(2);

  const ja =
  values.ja.toFixed(1);

  // 숫자(비율)만 나열하면 사용자 입장에서 무슨 뜻인지 와닿지 않는다는
  // 피드백 — 먼저 쉬운 말로 "어떻게 생겼길래 이 얼굴형인지"를 설명하고,
  // 실제 측정값은 괄호 안에 근거로만 덧붙인다.
  if(shape === "Oval Face"){

    return `얼굴의 세로 길이와 가로 폭, 턱과 광대의 너비가 어느 한쪽으로 치우치지 않고 고르게 균형 잡혀 있어서 Oval(계란형)로 판단했어요. (세로/가로 비율 ${lw}, 턱/광대 비율 ${jc}, 턱 각도 ${ja}도)`;

  }

  if(shape === "Round Face"){

    return `얼굴의 세로 길이가 가로 폭에 비해 짧은 편이고, 턱선이 각지지 않고 둥글게 이어져 있어서 Round(둥근형)로 판단했어요. (세로/가로 비율 ${lw})`;

  }

  if(shape === "Heart Face"){

    return `이마 쪽 폭이 턱 쪽 폭보다 눈에 띄게 넓게 측정돼서, 위는 넓고 아래로 갈수록 좁아지는 Heart(하트형)로 판단했어요. (이마/턱 비율 ${fj}, 이마/광대 비율 ${fc})`;

  }

  if(shape === "Long Face"){

    return `얼굴의 세로 길이가 가로 폭보다 많이 길게 측정돼서 Long(긴 얼굴형)으로 판단했어요. (세로/가로 비율 ${lw})`;

  }

  return `턱 폭이 광대 폭과 비슷할 만큼 넓고, 턱선이 완만하게 이어지지 않고 각이 진 형태로 측정돼서 Square(각진형)로 판단했어요. (턱/광대 비율 ${jc}, 턱 각도 ${ja}도)`;
}

/* -----------------------------------------------------
   얼굴형별 추천 근거 원칙 (학술 문헌 기반)
   출처: Pasupa, K., Sunhem, W., & Loo, C. K. (2019).
   A Hybrid Approach to Building Face Shape Classifier for
   Hairstyle Recommender System. Expert Systems With
   Applications, 120, 14-32.
   아래 principle은 논문 본문 Algorithm 1(IsItSuitable)에 실제
   명시된 길이(length)·스타일(style)·앞머리(bang)·레이어드(layered)
   조합별 추천/비추천 판정 규칙을 그대로 옮긴 것이다. 이 알고리즘
   자체는 Derrick(2017), Hong(2013)의 미용 전문가 가이드라인을
   인코딩한 것이라고 논문이 명시하고 있다.
   confidence: "high" = Algorithm 1에서 해당 얼굴형의 추천/비추천
               조건이 명시적으로 정의되어 있음
   ----------------------------------------------------- */
const faceShapePrinciples = {

  "Oval Face":{
    principle:"대부분의 헤어스타일이 무난하게 잘 어울리는 균형 잡힌 얼굴형이에요. 다만 아주 짧은 픽시컷처럼 극단적인 스타일은 피하는 게 좋아요.",
    source:"Pasupa, Sunhem & Loo (2019), Expert Systems With Applications — Algorithm 1",
    confidence:"high"
  },

  "Round Face":{
    principle:"층을 낸 레이어드컷이나 옆으로 넘긴 앞머리처럼 세로로 시선을 끄는 스타일이 둥근 느낌을 줄여줘요. 반대로 일자로 딱 자른 뱅은 얼굴을 더 둥글어 보이게 할 수 있어요.",
    source:"Pasupa, Sunhem & Loo (2019), Expert Systems With Applications — Algorithm 1",
    confidence:"high"
  },

  "Square Face":{
    principle:"웨이브 펌이나 옆으로 넘긴 앞머리가 각진 턱선을 부드럽게 감싸줘요. 반대로 일자로 자른 뱅이나 짧은 커트는 턱선을 더 각지게 보이게 할 수 있어요.",
    source:"Pasupa, Sunhem & Loo (2019), Expert Systems With Applications — Algorithm 1",
    confidence:"high"
  },

  "Heart Face":{
    principle:"웨이브 펌이나 옆으로 넘긴 앞머리가 넓은 이마와 좁은 턱의 균형을 맞춰줘요. 반대로 정중앙에 일자로 내린 앞머리는 이마를 더 넓어 보이게 할 수 있어요.",
    source:"Pasupa, Sunhem & Loo (2019), Expert Systems With Applications — Algorithm 1",
    confidence:"high"
  },

  "Long Face":{
    principle:"앞머리가 있거나 웨이브를 준 스타일이 세로로 긴 느낌을 줄여줘요. 반대로 앞머리 없이 길게 늘어뜨린 생머리는 얼굴을 더 길어 보이게 할 수 있어요.",
    source:"Pasupa, Sunhem & Loo (2019), Expert Systems With Applications — Algorithm 1",
    confidence:"high"
  }

};

/* -----------------------------------------------------
   style/bang/layered는 논문(Pasupa, Sunhem & Loo, 2019) Algorithm 1이
   쓰는 어휘 그대로다: style={straight,wavy,mix}, bang={none,blunt,
   sideSwept}, layered={non,slide}. primaryFaceShape는 과거 수동
   배정의 흔적으로 남겨뒀지만 더 이상 필터링에 쓰이지 않는다 —
   실제 추천 여부는 isItSuitable()이 이 네 속성으로 매 요청마다
   계산한다(아래 참고).
   ----------------------------------------------------- */
const hairDB = [
{
  name:"레이어드컷",
  image:"images/Layeredcut.jpg",
  gender:"female",
  primaryFaceShape:"Oval Face",
  type:"long",
  style:"straight",
  bang:"sideSwept",
  layered:"slide",
  reason:"Oval Face는 전체적인 얼굴 비율이 균형 잡혀 있어 레이어드컷이 얼굴선을 자연스럽게 살려줍니다.",
  point:"얼굴 옆 라인을 부드럽게 감싸 자연스럽고 여성스러운 분위기를 연출할 수 있습니다.",
  tags:["Oval 추천","얼굴선 보완","자연스러움"]
},
{
  name:"C컬펌",
  image:"images/C-curlperm.jpg",
  gender:"female",
  primaryFaceShape:"Oval Face",
  type:"medium",
  style:"wavy",
  bang:"none",
  layered:"non",
  reason:"Oval Face는 턱선과 얼굴 비율이 안정적이기 때문에 C컬펌처럼 단정한 스타일이 잘 어울립니다.",
  point:"끝부분의 C컬이 턱선을 자연스럽게 감싸 깔끔하고 부드러운 인상을 줍니다.",
  tags:["Oval 추천","단정함","중간 기장"]
},
{
  name:"웨이브펌",
  image:"images/Waveperm.jpg",
  gender:"female",
  primaryFaceShape:"Oval Face",
  type:"long",
  style:"wavy",
  bang:"none",
  layered:"slide",
  reason:"Oval Face는 다양한 스타일을 소화하기 쉬워 자연스러운 웨이브펌도 잘 어울립니다.",
  point:"웨이브가 얼굴 주변에 입체감을 만들어 부드럽고 자연스러운 분위기를 줍니다.",
  tags:["Oval 추천","입체감","캐주얼"]
},
{
  name:"S컬펌",
  image:"images/S-curlperm.jpg",
  gender:"female",
  primaryFaceShape:"Round Face",
  type:"long",
  style:"wavy",
  bang:"none",
  layered:"slide",
  reason:"Round Face는 얼굴 양옆에 세로 흐름을 만들어주는 S컬펌이 둥근 인상을 완화해줍니다.",
  point:"S컬의 흐름이 얼굴 옆선을 길어 보이게 하여 부드럽고 갸름한 느낌을 줄 수 있습니다.",
  tags:["Round 추천","세로 라인","볼륨감"]
},
{
  name:"히피펌",
  image:"images/Hippieperm.jpg",
  gender:"female",
  primaryFaceShape:"Round Face",
  type:"long",
  style:"wavy",
  bang:"sideSwept",
  layered:"slide",
  reason:"Round Face는 위아래 볼륨과 움직임이 있는 스타일이 얼굴의 둥근 느낌을 분산시켜줍니다.",
  point:"풍성한 컬이 개성 있는 분위기를 만들고 얼굴형의 단조로움을 줄여줍니다.",
  tags:["Round 추천","개성","볼륨"]
},
{
  name:"글램펌",
  image:"images/Glamperm.png",
  gender:"female",
  primaryFaceShape:"Heart Face",
  type:"long",
  style:"wavy",
  bang:"none",
  layered:"non",
  reason:"Heart Face는 이마가 넓고 턱선이 좁아 보일 수 있어 아래쪽 볼륨이 있는 글램펌이 균형을 맞춰줍니다.",
  point:"턱 주변에 자연스러운 볼륨감을 더해줘서 부드럽고 여성스러운 실루엣을 만들어줍니다.",
  tags:["Heart 추천","아래 볼륨","여성스러움"]
},
{
  name:"히메컷",
  image:"images/Himecut.jpg",
  gender:"female",
  primaryFaceShape:"Square Face",
  type:"long",
  style:"straight",
  bang:"blunt",
  layered:"non",
  reason:"Square Face는 각진 턱선을 부드럽게 가려주는 옆 라인 스타일이 잘 어울립니다.",
  point:"또렷한 일자 라인과 가지런한 앞머리가 깔끔하고 단정한 인상을 만들어줍니다.",
  tags:["Square 추천","턱선 보완","깔끔"]
},
{
  name:"미디엄 C컬펌",
  image:"images/C-curlperm.jpg",
  gender:"female",
  primaryFaceShape:"Long Face",
  type:"medium",
  style:"wavy",
  bang:"none",
  layered:"non",
  reason:"Long Face는 너무 긴 생머리보다 중간 기장의 C컬펌이 얼굴 길이를 시각적으로 완화해줍니다.",
  point:"턱 주변에 자연스러운 볼륨을 만들어 부드러운 인상을 더해줍니다.",
  tags:["Long 추천","중간 기장","길이 보완"]
},
{
  name:"애즈펌",
  image:"images/Aspermcut.png",
  gender:"male",
  primaryFaceShape:"Oval Face",
  type:"medium",
  style:"soft",
  bang:"sideSwept",
  layered:"slide",
  reason:"Oval Face는 얼굴 비율이 균형 잡혀 있어 자연스러운 앞머리 흐름의 애즈펌이 잘 어울립니다.",
  point:"부드럽고 깔끔한 인상을 줄 수 있어 부담 없이 적용하기 좋은 남성 스타일입니다.",
  tags:["Oval 추천","부드러움","남성 스타일"]
},
{
  name:"리프컷",
  image:"images/Leafcut.png",
  gender:"male",
  primaryFaceShape:"Oval Face",
  type:"medium",
  style:"casual",
  bang:"sideSwept",
  layered:"slide",
  reason:"Oval Face는 다양한 스타일을 소화하기 쉬워 얼굴 옆선을 자연스럽게 감싸는 리프컷도 잘 어울립니다.",
  point:"트렌디하면서도 얼굴선을 부드럽게 보완할 수 있습니다.",
  tags:["Oval 추천","트렌디","얼굴선 보완"]
},
{
  name:"시스루뱅",
  image:"images/Seethroughbang.png",
  gender:"male",
  primaryFaceShape:"Oval Face",
  type:"medium",
  style:"soft",
  bang:"sideSwept",
  layered:"non",
  reason:"Oval Face는 이마와 턱선의 비율이 안정적이어서 가벼운 앞머리 스타일이 자연스럽게 어울립니다.",
  point:"답답하지 않은 앞머리로 부드럽고 깔끔한 이미지를 만들 수 있습니다.",
  tags:["Oval 추천","앞머리","부드러움"]
},
{
  name:"쉐도우펌",
  image:"images/Shadowperm.png",
  gender:"male",
  primaryFaceShape:"Round Face",
  type:"medium",
  style:"casual",
  bang:"sideSwept",
  layered:"slide",
  reason:"Round Face는 볼륨감 있는 쉐도우펌이 얼굴의 밋밋한 느낌을 줄이고 입체감을 만들어줍니다.",
  point:"윗부분 볼륨으로 얼굴이 조금 더 길어 보이는 효과를 줄 수 있습니다.",
  tags:["Round 추천","볼륨","입체감"]
},
{
  name:"투블럭컷",
  image:"images/Twoblockcut.png",
  gender:"male",
  primaryFaceShape:"Round Face",
  type:"short",
  style:"clean",
  bang:"sideSwept",
  layered:"non",
  reason:"Round Face는 옆머리를 정리한 투블럭컷으로 얼굴 옆 라인을 깔끔하게 잡아줄 수 있습니다.",
  point:"둥근 인상을 줄이고 단정한 이미지를 만들 수 있습니다.",
  tags:["Round 추천","깔끔","옆라인 정리"]
},
{
  name:"가일컷",
  image:"images/Gailcut.png",
  gender:"male",
  primaryFaceShape:"Heart Face",
  type:"short",
  style:"clean",
  bang:"sideSwept",
  layered:"non",
  reason:"Heart Face는 이마가 넓어 보일 수 있어 가일컷처럼 앞머리 방향을 잡아주는 스타일이 잘 어울립니다.",
  point:"이마 라인을 자연스럽게 보완하면서 세련된 인상을 줍니다.",
  tags:["Heart 추천","세련됨","이마 보완"]
},
{
  name:"드롭컷",
  image:"images/Dropcut.png",
  gender:"male",
  primaryFaceShape:"Long Face",
  type:"short",
  style:"clean",
  bang:"blunt",
  layered:"non",
  reason:"Long Face는 얼굴이 길어 보일 수 있어 앞머리와 옆라인을 안정적으로 잡아주는 드롭컷이 잘 어울립니다.",
  point:"윗머리 높이를 과하게 만들지 않아 얼굴 길이를 시각적으로 완화합니다.",
  tags:["Long 추천","짧은 머리","길이 보완"]
},
{
  name:"텍스처컷",
  image:"images/Texture.png",
  gender:"male",
  primaryFaceShape:"Long Face",
  type:"short",
  style:"casual",
  bang:"sideSwept",
  layered:"slide",
  reason:"Long Face는 자연스러운 질감과 움직임이 있는 텍스처컷으로 시선을 분산시킬 수 있습니다.",
  point:"머리의 질감과 볼륨을 적절히 살려 얼굴 길이를 보완합니다.",
  tags:["Long 추천","질감","캐주얼"]
},
{
  name:"크롭컷",
  image:"images/Cropcut.png",
  gender:"male",
  primaryFaceShape:"Square Face",
  type:"short",
  style:"clean",
  bang:"blunt",
  layered:"non",
  reason:"Square Face는 각진 턱선이 강해 보일 수 있어 깔끔한 크롭컷으로 전체 인상을 정리할 수 있습니다.",
  point:"강한 턱선을 남성적으로 살리면서 단정한 이미지를 줍니다.",
  note:"참고: 여성 스타일링 원칙은 각진 턱선을 '완화'하는 방향이지만, 남성 그루밍에서는 뚜렷한 턱선을 매력 포인트로 '강조'하는 것이 일반적인 관례입니다. 이 항목은 그 관례를 따른 것으로, 원 문헌의 여성 기준 원칙과는 방향이 반대입니다.",
  tags:["Square 추천","깔끔","남성적"]
},
{
  name:"페이드컷",
  image:"images/Fadecut.png",
  gender:"male",
  primaryFaceShape:"Square Face",
  type:"short",
  style:"clean",
  bang:"sideSwept",
  layered:"non",
  reason:"Square Face는 옆머리를 정리하는 페이드컷으로 얼굴 윤곽을 깔끔하게 정돈할 수 있습니다.",
  point:"각진 얼굴형의 장점을 살리면서 세련된 분위기를 만듭니다.",
  note:"참고: 여성 스타일링 원칙은 각진 턱선을 '완화'하는 방향이지만, 남성 그루밍에서는 뚜렷한 턱선을 매력 포인트로 '강조'하는 것이 일반적인 관례입니다. 이 항목은 그 관례를 따른 것으로, 원 문헌의 여성 기준 원칙과는 방향이 반대입니다.",
  tags:["Square 추천","페이드","세련됨"]
},
{
  name:"포마드컷",
  image:"images/Pomadecut.png",
  gender:"male",
  primaryFaceShape:"Square Face",
  type:"short",
  style:"clean",
  bang:"none",
  layered:"non",
  reason:"Square Face는 또렷한 턱선과 포마드컷의 정돈된 라인이 잘 어울립니다.",
  point:"성숙하고 깔끔한 이미지를 연출할 수 있습니다.",
  note:"참고: 여성 스타일링 원칙은 각진 턱선을 '완화'하는 방향이지만, 남성 그루밍에서는 뚜렷한 턱선을 매력 포인트로 '강조'하는 것이 일반적인 관례입니다. 이 항목은 그 관례를 따른 것으로, 원 문헌의 여성 기준 원칙과는 방향이 반대입니다.",
  tags:["Square 추천","정돈됨","클래식"]
},

/* -----------------------------------------------------
   아래 4개는 추천 스타일 종류를 확장하면서 추가한 항목이다.
   images/ 폴더에 이미 있었지만 어떤 얼굴형에도 연결되어 있지
   않던 사진들을, Algorithm 1(script.js 상단 faceShapePrinciples
   주석 참고)의 추천 조건에 맞는 얼굴형에 배정했다. 특히 가장
   항목이 적었던 Heart Face(여성), Square Face(여성),
   Long Face(여성)를 우선 보강했다.
   ----------------------------------------------------- */
{
  name:"트위스터펌",
  image:"images/Twisterperm.jpg",
  gender:"female",
  primaryFaceShape:"Heart Face",
  type:"long",
  style:"wavy",
  bang:"none",
  layered:"slide",
  reason:"Heart Face는 풍성한 웨이브나 컬이 있는 스타일이 이마와 턱의 균형을 맞춰줘요. 트위스터펌처럼 볼륨감 있는 롱 펌이 잘 어울립니다.",
  point:"자연스러운 웨이브와 볼륨감이 얼굴 주변을 부드럽게 채워주며 생기 있는 인상을 줍니다.",
  tags:["Heart 추천","볼륨","개성있는 컬"]
},
{
  name:"언발란스컷",
  image:"images/Unbalancedcut.jpg",
  gender:"female",
  primaryFaceShape:"Heart Face",
  type:"short",
  style:"straight",
  bang:"sideSwept",
  layered:"slide",
  reason:"Heart Face는 사이드로 넘긴 비대칭 앞머리가 넓은 이마를 자연스럽게 가려주면서 세련된 느낌을 줍니다.",
  point:"한쪽으로 쏠린 언발란스 라인이 이목구비에 포인트를 주고 개성 있는 분위기를 만듭니다.",
  tags:["Heart 추천","사이드뱅","비대칭"]
},
{
  name:"웨이비펌",
  image:"images/Wavyperm.jpg",
  gender:"female",
  primaryFaceShape:"Square Face",
  type:"long",
  style:"wavy",
  bang:"sideSwept",
  layered:"slide",
  reason:"Square Face는 부드러운 웨이브 펌이 각진 턱선을 자연스럽게 감싸줘요. 느슨한 웨이브와 사이드 뱅이 각진 느낌을 완화합니다.",
  point:"굵은 웨이브가 얼굴 옆선을 부드럽게 흘러내리며 부드러운 인상을 더해줍니다.",
  tags:["Square 추천","웨이브","부드러움"]
},
{
  name:"블런트컷",
  image:"images/Bluntcut.jpg",
  gender:"female",
  primaryFaceShape:"Long Face",
  type:"medium",
  style:"straight",
  bang:"none",
  layered:"non",
  reason:"Long Face는 세로 길이를 과하게 늘리지 않는 미디엄 길이가 잘 어울려요. 어깨 위에서 깔끔하게 떨어지는 블런트컷이 시선을 분산시켜줍니다.",
  point:"턱선보다 아래, 어깨 쪽에서 깔끔하게 떨어지는 라인이 단정하고 세련된 인상을 줍니다.",
  tags:["Long 추천","단정함","미디엄 기장"]
}
];

/* -----------------------------------------------------
   AI 합성 전용 스타일 설명 (2026-12-09 추가)

   실제 합성 결과(히피펌 2회·언발란스컷·미디엄 C컬펌)를 보니, 참고
   사진보다 글자 지시가 결과를 끌고 갔다. 예전에는 카드용 홍보 문장
   (point: "풍성한 컬이…", "턱 주변에 볼륨…")을 그대로 보내서 부피가
   과장되거나 턱 기장 단발로 바뀌었고, "히피펌" 같은 국내 용어는 옛날식
   강한 파마로 해석됐다. 그래서 합성에는 홍보 문장 대신 "모양"만 적은
   영어 설명을 따로 보낸다.
   - visual: 모양 설명 / core: 바뀌면 안 되는 핵심 / adjustable: 얼굴에
     맞춰 조정해도 되는 부분 (추천 스타일이 다른 스타일로 바뀌지 않게)
   - useReference:false — 참고 사진이 스타일과 맞지 않는 경우(미디엄
     C컬펌에 긴 머리 사진) 사진을 보내지 않고 설명만 쓴다.
   - hairDB(추천 알고리즘 데이터)는 건드리지 않기 위해 이름으로 따로 둔다.
   ----------------------------------------------------- */
const hairSynthSpec = {

  "레이어드컷":{
    visual:"long straight hair (below the collarbone) with soft face-framing layers starting around the cheekbones, light side-swept bangs, airy ends that turn slightly inward or outward",
    core:"long length, visible but blended face-framing layers, mostly straight texture",
    adjustable:"where the face-framing layers start, bang length and direction, amount of movement at the ends"
  },
  "C컬펌":{
    visual:"medium length hair around the collarbone, smooth straight lengths with ends curving softly inward in a gentle C shape, no bangs, natural part",
    core:"collarbone length, smooth lengths, soft inward C-curl only at the ends",
    adjustable:"exact length within collarbone range, part position, how much the ends curve"
  },
  "웨이브펌":{
    visual:"long hair with loose, soft natural waves from mid-length to ends, light layers, no bangs",
    core:"long length, loose waves on the lower half",
    adjustable:"wave size, where the waves start, part position"
  },
  "S컬펌":{
    visual:"long hair with soft, loose S-shaped waves flowing downward from mid-length, light layers, no bangs, vertical flow",
    core:"long length, flowing S-shaped waves",
    adjustable:"wave size, where the waves start, volume near the cheeks"
  },
  "히피펌":{
    visual:"long hair with loose, irregular soft waves and bends from mid-length to ends, lightly side-swept bangs, airy natural texture, volume kept close to the head",
    core:"long length, irregular soft wavy texture throughout the lower lengths, side-swept bangs",
    adjustable:"wave size and softness, bang length, volume near the cheeks"
  },
  "글램펌":{
    visual:"long hair with smooth roots and large, soft, bouncy curls from mid-length to ends, fullness on the lower half, glossy natural finish",
    core:"long length, large soft curls on the lower half, smooth top",
    adjustable:"curl size, where the curls start, part position"
  },
  "히메컷":{
    visual:"long straight hair with straight-cut bangs and side locks cut straight at cheek-to-jaw level framing the face, the rest of the hair long and straight",
    core:"long straight hair, straight bangs, distinct cheek-to-jaw-level side locks",
    adjustable:"bang thickness, exact side lock length between cheek and jaw"
  },
  "미디엄 C컬펌":{
    visual:"medium length hair resting on the shoulders (not a chin-length bob), soft C-curl at the ends, light face-framing pieces, no bangs",
    core:"shoulder length, soft C-curl ends",
    adjustable:"exact length within shoulder range, face-framing pieces, part position",
    useReference:false
  },
  "트위스터펌":{
    visual:"long hair with soft, loosely twisted spiral waves from mid-length to ends, defined but relaxed texture, no bangs",
    core:"long length, twisted spiral wave texture on the lower lengths",
    adjustable:"spiral size and softness, where the texture starts, part position"
  },
  "언발란스컷":{
    visual:"short asymmetric bob with a deep side part: one side longer, reaching around the chin, the other side shorter and tucked behind the ear, sleek straight texture, swept side bang",
    core:"short length, clear asymmetry between left and right, deep side part",
    adjustable:"which side is longer, bang length, how close the ends sit to the jaw"
  },
  "웨이비펌":{
    visual:"long hair with large, loose, wide waves flowing down the sides, side-swept bangs, light layers",
    core:"long length, large loose waves, side-swept bangs",
    adjustable:"wave size, bang length, volume around the jaw"
  },
  "블런트컷":{
    visual:"medium straight hair cut in one clean horizontal line between the jaw and the shoulders, no layers, no bangs",
    core:"one blunt straight hemline between jaw and shoulders, no layers",
    adjustable:"exact hemline height, part position"
  },
  "애즈펌":{
    visual:"men's medium-short hair with bangs parted to one side and softly waved, the forehead partly visible, soft natural S-wave on top, tidy sides",
    core:"side-parted soft wavy bangs, partly visible forehead",
    adjustable:"part side, bang length, wave softness"
  },
  "리프컷":{
    visual:"men's medium-short hair with bangs that split in the middle and curve outward like leaves, soft layers, sides covering the top of the ears",
    core:"center-split bangs curving outward, layered medium-short length",
    adjustable:"bang length, how much forehead shows, side length"
  },
  "시스루뱅":{
    visual:"men's medium-short hair with light, see-through bangs lying down over the forehead, soft straight texture, tidy sides",
    core:"thin see-through bangs covering the forehead",
    adjustable:"bang length and density, side length"
  },
  "쉐도우펌":{
    visual:"men's medium-short hair with a soft, natural wave on top, side-swept, slight volume, tidy sides",
    core:"soft natural wave on top, side-swept direction",
    adjustable:"wave strength, top volume, bang length"
  },
  "투블럭컷":{
    visual:"men's two-block cut: sides and back cut short, top left longer and falling naturally forward or to the side, natural matte finish",
    core:"short sides and back with clearly longer top hair",
    adjustable:"top length, fringe direction, side length"
  },
  "가일컷":{
    visual:"men's short-medium hair with bangs parted to one side, part of the forehead shown with a soft comma-like curve at the bang ends, tidy sides, natural matte finish",
    core:"side part with partly exposed forehead, curved bang ends",
    adjustable:"part side, how much forehead shows, top volume"
  },
  "드롭컷":{
    visual:"men's short hair with bangs dropping straight down over the forehead, neat rounded outline, tidy sides, natural matte finish",
    core:"short length, bangs falling straight down",
    adjustable:"bang length, side length, top volume"
  },
  "텍스처컷":{
    visual:"men's short textured cut with a choppy, piecey top and natural messy movement, short tidy sides, natural matte finish",
    core:"short length, visibly textured piecey top",
    adjustable:"top length, fringe direction, amount of texture"
  },
  "크롭컷":{
    visual:"men's short crop: short textured top with a short straight fringe line on the forehead, sides tapered short",
    core:"short textured top, short straight fringe, short sides",
    adjustable:"fringe height, how short the sides are"
  },
  "페이드컷":{
    visual:"men's short cut with sides gradually tapered from short to very short (a natural low taper fade), top a little longer and neatly styled",
    core:"gradual fade on the sides, slightly longer top",
    adjustable:"fade height, top length and direction"
  },
  "포마드컷":{
    visual:"men's neat side-part style with the top combed back and to the side, short tidy sides, soft natural matte-to-light-shine finish (not wet or greasy)",
    core:"clean side part, top combed back and to the side",
    adjustable:"part side, top height, finish shine"
  }

};

/* 얼굴형별 합성 조정 방향 (영어, Gemini 지시용).
   여성은 faceShapePrinciples(Pasupa et al., 2019 Algorithm 1)를, 남성은
   남성 카드의 추천 이유(그루밍 관례)를 옮긴 것이다 — 추천 근거와 합성
   조정 방향이 서로 어긋나지 않게 하기 위함. */
const synthFaceGuide = {

  female:{
    "Oval Face":"The face is balanced; keep the style's natural proportions without extreme changes.",
    "Round Face":"For a round face, favor vertical lines: face-framing pieces or side-swept bangs that fall below the cheekbones, and avoid width at the cheeks and heavy straight-across bangs.",
    "Square Face":"For a square face, soften the jawline with movement or side-swept bangs around the jaw, and avoid a hard straight line right at the jaw.",
    "Heart Face":"For a heart-shaped face, balance the wider forehead and narrower chin: side-swept bangs, a little more softness around the jaw, and no extra volume on the crown.",
    "Long Face":"For a long face, reduce vertical length: some bangs or soft movement at the sides, and no extra height on the crown."
  },

  male:{
    "Oval Face":"The face is balanced; keep the style's natural proportions.",
    "Round Face":"For a round face, keep the sides neat and avoid width at the sides; a little height on top is fine.",
    "Square Face":"For a square face, keep a clean, tidy outline; the defined jawline can stay visible.",
    "Heart Face":"For a heart-shaped face, use the fringe direction to soften the wider forehead and avoid extra volume on the crown.",
    "Long Face":"For a long face, avoid height on top and let the fringe come forward to shorten the face visually."
  }

};

/* ===== 연예인 데이터 ===== */

const celebrityByFaceShape = {

  "Oval Face":[
    {name:"수지",image:"images/suji.jpg"},
    {name:"아이유",image:"images/iu.jpg"},
    {name:"박보검",image:"images/parkbogum.jpg"}
  ],

  "Round Face":[
    {name:"박보영",image:"images/parkboyoung.jpg"},
    {name:"김세정",image:"images/kimsejeong.jpg"},
    {name:"조세호",image:"images/joseho.jpg"}
  ],

  "Heart Face":[
    {name:"장원영",image:"images/jangwonyoung.jpg"},
    {name:"한예슬",image:"images/hanyeseul.jpg"},
    {name:"이종석",image:"images/leejongsuk.jpg"}
  ],

  "Long Face":[
    {name:"김고은",image:"images/kimgoeun.jpg"},
    {name:"이동욱",image:"images/leedongwook.jpg"}
  ],

  "Square Face":[
    {name:"전지현",image:"images/junjihyun.jpg"},
    {name:"정우성",image:"images/jungwoosung.jpg"},
    {name:"마동석",image:"images/madongseok.jpg"}
  ]

};

/* ===== 워스트 스타일 ===== */

/* -----------------------------------------------------
   비추천 스타일 목록
   items: { name: 비추천 스타일 이름, reason: 왜 이 얼굴형엔
           안 어울리는지 구체적으로 풀어쓴 설명 } — 항목마다
           다른, 이해하기 쉬운 이유를 담는다 (템플릿 문구 재사용 X)
   confidence: "high"  = faceShapePrinciples와 직접 대응되는
               항목
               "low"   = 원 문헌에 명시적 근거가 약하고
               관례적으로 통용되는 추정에 가까운 항목
   ----------------------------------------------------- */
const worstHairDB = {

  "Round Face":{
    items:[
      { name:"무거운 일자단발", image:"images/bluntbob.jpg", reason:"귀 밑에서 일자로 뚝 자른 단발은 옆으로 볼륨이 생겨서 얼굴이 더 둥글고 넓어 보일 수 있어요." },
      { name:"볼륨 없는 생머리", image:"images/flathair.jpg", reason:"층 없이 밋밋하게 떨어지는 생머리는 세로 라인을 살려주지 못해서 얼굴이 더 넓적해 보일 수 있어요." },
      { name:"짧은 숏컷", image:"images/shorthair.jpg", reason:"귀 위로 짧게 자른 숏컷은 볼 라인을 그대로 드러내서 둥근 느낌을 가려주지 못해요." }
    ],
    confidence:"high"
  },

  "Oval Face":{
    items:[
      { name:"픽시컷 (매우 짧은 길이)", image:"images/pixiecut.jpg", reason:"아주 짧게 자른 픽시컷은 균형 잡힌 얼굴 비율을 가려버려서 오히려 원래 장점을 살리지 못해요." },
      { name:"숏컷 + 웨이브펌 조합", image:"images/shortwavyhair.jpg", reason:"짧은 길이에 웨이브까지 더하면 볼륨이 옆으로 퍼져서 자연스러운 균형이 깨질 수 있어요." }
    ],
    confidence:"high"
  },

  "Heart Face":{
    items:[
      { name:"정수리 볼륨 스타일", image:"images/crownvolume.jpg", reason:"정수리에 볼륨을 준 스타일은 이마를 더 넓어 보이게 해서 위가 넓고 아래가 좁은 느낌을 강조해요." },
      { name:"짧은 앞머리", image:"images/bangs.jpg", reason:"짧고 일자로 자른 앞머리는 넓은 이마를 그대로 드러내서 얼굴 위쪽이 더 커 보이게 해요." },
      { name:"위쪽 집중 펌", image:"images/topvolumeperm.jpg", reason:"머리 위쪽에만 볼륨을 주는 펌은 좁은 턱과 대비되어 얼굴형이 더 불균형해 보일 수 있어요." }
    ],
    confidence:"high"
  },

  "Long Face":{
    items:[
      { name:"초장발 생머리", image:"images/verylonghair.jpg", reason:"허리까지 오는 긴 생머리는 세로선을 강조해서 얼굴이 실제보다 더 길어 보이게 해요." },
      { name:"높은 포마드", image:"images/pompadour.jpg", reason:"정수리 위로 높게 세운 스타일은 세로 길이를 한층 더 늘려 보이게 만들어요." },
      { name:"정수리 볼륨펌", image:"images/crownvolumeperm.jpg", reason:"머리 위쪽에 볼륨을 주는 펌은 얼굴 길이를 더 강조해서 역효과가 날 수 있어요." }
    ],
    confidence:"high"
  },

  "Square Face":{
    items:[
      { name:"완전 밀착 숏컷", image:"images/buzzcut.jpg", reason:"머리에 완전히 붙는 짧은 숏컷은 각진 턱선을 그대로 드러내서 더 딱딱해 보일 수 있어요." },
      { name:"일자 단발", image:"images/bluntbob.jpg", reason:"일자로 뚝 잘린 단발선이 각진 턱선과 나란히 이어져서 각진 느낌을 두 배로 강조해요." },
      { name:"턱선 강조 스타일", image:"images/jawvolume.jpg", reason:"턱 주변에 볼륨이나 포인트를 주는 스타일은 이미 뚜렷한 턱선을 더 도드라지게 만들어요." }
    ],
    confidence:"high"
  }

};

/* ===== 아코디언 (모바일) ===== */

function toggleAccordion(toggleEl){

  const box = toggleEl.parentElement;

  box.classList.toggle("open");

}

/* ===== 결과 탭 ===== */

function showResultTab(tabName){

  document.querySelectorAll(".tab-btn").forEach(btn=>{
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });

  document.querySelectorAll(".tab-panel").forEach(panel=>{
    panel.classList.toggle("active", panel.id === "tabPanel-" + tabName);
  });

}

/* ===== 얼굴형 점수 출력 ===== */

function renderScores(scores){

  const scoreResult =
  document.getElementById("scoreResult");

  scoreResult.innerHTML = "";

  scores.forEach(item=>{

    scoreResult.innerHTML += `
      <div class="score-item">
        <strong>${item.shape}</strong>
        ${item.percent}%

        <div class="score-bar">
          <div
            class="score-fill"
            style="width:${item.percent}%"
          ></div>
        </div>

      </div>
    `;

  });

}

/* ===== 추천 헤어 =====

   [Algorithm 1] Pasupa, Sunhem & Loo (2019), Expert Systems With
   Applications, p.10 — IsItSuitable 절차를 그대로 옮겼다. 얼굴형과
   헤어스타일의 4개 속성(length/style/bang/layered)을 받아 "Recommend"
   /"Not-Recommend"/"Inconclusive" 중 하나를 돌려준다.
   원문은 여성 헤어스타일링 가이드라인(Derrick, 2017; Hong, 2013) 기준
   이라, 이 함수를 남성 항목에도 동일하게 적용하는 것은 원문의 적용
   범위를 벗어난 확장이다(hairDB의 남성 Square Face 항목에 이미
   달려있는 note 참고). ----------------------------------------- */

/* Recommend 판정에 쓰이는 OR 조건들을 배열로 뽑아낸다. isItSuitable()의
   Recommend 분기와 recommendStrength()(결과를 1개로 좁힐 때 쓰는 강도
   점수)가 이 배열 하나를 공유해서, 두 곳의 조건이 따로 놀 위험을
   없앤다. 조건 자체(각 얼굴형별 OR 항목)는 기존 isItSuitable()에 있던
   것과 동일하다 — 그대로 옮기기만 했다. */
function recommendConditions(faceShape, hairStyle){

  const length =
  hairStyle.type === "medium" ? "midLength" : hairStyle.type;

  const { style, bang, layered } = hairStyle;

  if(faceShape === "Round Face"){
    return [
      length === "midLength",
      length === "long" && style === "mix",
      layered === "slide",
      bang === "sideSwept"
    ];
  }

  if(faceShape === "Oval Face"){
    return [
      length === "midLength",
      bang === "sideSwept",
      style === "mix"
    ];
  }

  if(faceShape === "Long Face"){ // 논문 원문 기준 oblong
    return [
      bang !== "none",
      style === "wavy",
      length === "short" && layered === "non"
    ];
  }

  if(faceShape === "Square Face"){ // 논문 원문 기준 squared
    return [
      style === "wavy",
      bang === "sideSwept",
      layered === "slide",
      length === "midLength" && layered === "non"
    ];
  }

  if(faceShape === "Heart Face"){
    return [
      style === "wavy",
      bang === "sideSwept",
      length === "long" && style === "mix",
      length === "short" && style === "mix"
    ];
  }

  return [];
}

/* Recommend 조건 중 몇 개를 동시에 만족하는지를 0~100 점으로 환산한다.
   Algorithm 1 자체는 "맞다/아니다"만 판정하고 그 안에서 순위를 매기지
   않는데, 여러 스타일이 동시에 Recommend로 나올 때 "그중 뭐가 제일
   나은지" 알 수 없다는 피드백을 받아 추가한, 논문에는 없는 이
   프로젝트의 보완 로직이다. */
function recommendStrength(faceShape, hairStyle){

  const conditions =
  recommendConditions(faceShape, hairStyle);

  if(conditions.length === 0) return 0;

  const hits =
  conditions.filter(Boolean).length;

  return Math.round((hits / conditions.length) * 100);
}

/* recommendConditions()와 정확히 같은 순서로 쓴, 각 조건을 사람이
   읽을 수 있는 문구로 옮긴 표. "다른 추천 스타일"에 여러 개가 뜰 때
   "왜 이것도 추천됐는지" 알 수 없다는 피드백에 대응하기 위해, 실제로
   만족한 조건만 골라 이유로 보여주는 데 쓴다. */
const RECOMMEND_CONDITION_LABELS = {
  "Round Face":[
    "중간 길이",
    "긴 길이 + 믹스 스타일",
    "슬라이드 레이어",
    "사이드로 넘긴 앞머리"
  ],
  "Oval Face":[
    "중간 길이",
    "사이드로 넘긴 앞머리",
    "믹스 스타일"
  ],
  "Long Face":[
    "앞머리가 있는 스타일",
    "웨이브 스타일",
    "짧은 길이 + 레이어 없음"
  ],
  "Square Face":[
    "웨이브 스타일",
    "사이드로 넘긴 앞머리",
    "슬라이드 레이어",
    "중간 길이 + 레이어 없음"
  ],
  "Heart Face":[
    "웨이브 스타일",
    "사이드로 넘긴 앞머리",
    "긴 길이 + 믹스 스타일",
    "짧은 길이 + 믹스 스타일"
  ]
};

function recommendReasons(faceShape, hairStyle){

  const conditions =
  recommendConditions(faceShape, hairStyle);

  const labels =
  RECOMMEND_CONDITION_LABELS[faceShape] || [];

  return conditions
  .map((hit, i)=> hit ? labels[i] : null)
  .filter(Boolean);
}

function isItSuitable(faceShape, hairStyle){

  const length =
  hairStyle.type === "medium" ? "midLength" : hairStyle.type;

  const { style, bang, layered } = hairStyle;

  if(faceShape === "Round Face"){

    if(recommendConditions(faceShape, hairStyle).some(Boolean)){
      return "Recommend";
    }

    if(
      bang === "blunt" ||
      (layered === "slide" && length !== "midLength") ||
      (length === "short" && style === "wavy")
    ){
      return "Not-Recommend";
    }

  }
  else if(faceShape === "Oval Face"){

    if(recommendConditions(faceShape, hairStyle).some(Boolean)){
      return "Recommend";
    }

    if(length === "pixie" || (length === "short" && style === "wavy")){
      return "Not-Recommend";
    }

  }
  else if(faceShape === "Long Face"){ // 논문 원문 기준 oblong

    if(recommendConditions(faceShape, hairStyle).some(Boolean)){
      return "Recommend";
    }

    if(
      length === "pixie" ||
      bang === "none" ||
      (length === "long" && style === "straight")
    ){
      return "Not-Recommend";
    }

  }
  else if(faceShape === "Square Face"){ // 논문 원문 기준 squared

    if(recommendConditions(faceShape, hairStyle).some(Boolean)){
      return "Recommend";
    }

    if(
      bang === "blunt" ||
      length === "short" ||
      length === "pixie" ||
      (length === "long" && style === "straight")
    ){
      return "Not-Recommend";
    }

  }
  else if(faceShape === "Heart Face"){

    if(recommendConditions(faceShape, hairStyle).some(Boolean)){
      return "Recommend";
    }

    if(bang !== "sideSwept" || length === "pixie" || layered === "slide"){
      return "Not-Recommend";
    }

  }

  return "Inconclusive";
}

/* 사용자가 고른 길이/스타일과 hairDB 항목의 길이/스타일이 얼마나
   겹치는지 0~100 점수로 환산한다. Algorithm 1에는 없는, 이 프로젝트
   자체 보완 로직 — Recommend가 하나도 안 나올 때 "그나마 가까운"
   스타일을 매칭률과 함께 보여주기 위한 것이다. */
function matchPercent(hair, hairLength, style){

  const checks = [];

  if(hairLength !== ""){
    checks.push(hair.type === hairLength);
  }
  if(style !== ""){
    checks.push(hair.style === style);
  }

  if(checks.length === 0){
    return 100;
  }

  const hits =
  checks.filter(Boolean).length;

  return Math.round((hits / checks.length) * 100);
}

// "다른 추천 스타일 더보기" 버튼용 — 카드 HTML에 inline onclick으로
// 연결되기 때문에 전역 스코프에 있어야 한다.
// AI(Gemini)로 베스트 매치 스타일을 현재 사진에 합성해서 미리 보여준다.
// 핵심 분석(얼굴형/피부톤/매칭)은 전부 브라우저에서 처리하지만, 이
// 기능만큼은 API 키를 숨겨야 해서 Firebase Functions(synthesizeHairstyle)를
// 거친다 — 유일하게 서버를 타는 부분이라는 걸 기억해둘 것.
const SYNTHESIZE_FUNCTION_URL =
"https://us-central1-hairstylefinder.cloudfunctions.net/synthesizeHairstyle";

// 합성 프롬프트 버전 (2026-12-09). v2 = 개선 프롬프트(기본), v1 = 예전
// 프롬프트 그대로. 같은 사진·같은 스타일로 전후를 비교하려고 v1을 남겨
// 두었다 — 주소 뒤에 ?synthPrompt=v1 을 붙이면 v1으로 요청한다.
// (Function은 promptVersion이 없으면 v1으로 처리 → 예전 화면 코드도 그대로 동작)
const AI_SYNTH_PROMPT_VERSION = (()=>{
  try{
    return new URLSearchParams(location.search).get("synthPrompt") === "v1"
      ? "v1"
      : "v2";
  }
  catch(error){
    return "v2";
  }
})();

// 같은 출처(images/...)의 정적 이미지를 fetch해서 base64 data URL로
// 바꾼다. synthesizeHairstylePreview()가 스타일 참고 사진을 Gemini에
// 같이 보낼 때 쓴다.
async function fetchImageAsBase64(url){

  const res =
  await fetch(url);

  const blob =
  await res.blob();

  const dataUrl =
  await new Promise((resolve, reject)=>{
    const reader = new FileReader();
    reader.onload = ()=> resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

  const commaIndex =
  dataUrl.indexOf(",");

  return {
    mimeType: dataUrl.slice(5, commaIndex).split(";")[0],
    base64: dataUrl.slice(commaIndex + 1)
  };
}

// 폰 카메라로 직접 찍거나 갤러리에서 고른 사진은 해상도가 매우 커서
// (수 MB~십수 MB) PNG data URL로 그대로 보내면 "이미지 용량이 너무
// 큽니다" 오류가 났다. AI 합성 요청에서만, 긴 변 기준 1024px로
// 줄이고 JPEG로 다시 인코딩해서 용량을 크게 줄인다. currentImage
// 원본 자체는 건드리지 않는다(분석/저장 등 다른 기능에 계속 쓰임).
async function resizeImageForSynthesis(dataUrl, maxDim){

  const img =
  new Image();

  await new Promise((resolve, reject)=>{
    img.onload = resolve;
    img.onerror = reject;
    img.src = dataUrl;
  });

  let width = img.naturalWidth;
  let height = img.naturalHeight;

  if(width > maxDim || height > maxDim){
    const scale = maxDim / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  const canvas =
  document.createElement("canvas");

  canvas.width = width;
  canvas.height = height;

  canvas.getContext("2d").drawImage(img, 0, 0, width, height);

  const resizedDataUrl =
  canvas.toDataURL("image/jpeg", 0.85);

  const commaIndex =
  resizedDataUrl.indexOf(",");

  return {
    mimeType: "image/jpeg",
    base64: resizedDataUrl.slice(commaIndex + 1)
  };
}

/* ===== AI 합성 외부 전송 동의 =====

   AI 합성은 이 서비스에서 유일하게 사용자 얼굴 사진이 외부(Google
   Gemini)로 나가는 기능인데, 지금까지는 버튼을 누르는 즉시 아무 안내
   없이 전송됐다. 그래서 전송 직전에 안내 → 동의/취소를 거치게 한다.

   - 동의 기록은 Firebase uid별 localStorage 키에 저장한다. 같은
     브라우저를 다른 계정이 써도 남의 동의가 재사용되지 않는다.
   - 기록에는 동의 항목·시각·안내문 버전·동의 여부만 남기고, 얼굴
     이미지나 이메일 같은 개인정보는 저장하지 않는다.
   - 안내문 내용을 바꾸면 AI_CONSENT_VERSION을 올린다. 버전이 다른
     기존 동의는 무효로 보고 다시 동의를 받는다. */
// 2026-12-09-v2: 합성 품질 개선으로 사진과 함께 "선택한 스타일 설명 ·
// 성별 · 분석된 얼굴형에 맞춘 조정 방향"도 보내게 되어 안내문에 추가하고
// 버전을 올렸다 → 기존 동의자도 한 번 다시 동의하게 된다.
const AI_CONSENT_VERSION = "2026-12-09-v2";
const AI_CONSENT_ITEM = "gemini-face-photo-transfer";
const AI_CONSENT_KEY_PREFIX = "hsf_aiConsent_";

// 이번 세션에서의 사용자 동작 기준 상태: "none"(동의하지 않음) /
// "agreed"(동의함) / "cancelled"(안내를 보고 취소함)
let aiConsentState = "none";

function getAiConsentKey(){
  return auth.currentUser
    ? AI_CONSENT_KEY_PREFIX + auth.currentUser.uid
    : null;
}

function readAiConsentRecord(){
  const key = getAiConsentKey();
  if(!key) return null;
  try{
    return JSON.parse(localStorage.getItem(key) || "null");
  }
  catch(error){
    return null;
  }
}

// 현재 로그인한 계정이, 현재 버전 안내문에, 실제로 동의했는지
function hasValidAiConsent(){
  const record = readAiConsentRecord();
  return !!(
    record &&
    record.agreed === true &&
    record.item === AI_CONSENT_ITEM &&
    record.version === AI_CONSENT_VERSION
  );
}

function showAiConsentView(){
  document.getElementById("aiConsentView").style.display = "block";
  document.getElementById("aiResultView").style.display = "none";
  document.getElementById("aiPreviewModal").style.display = "flex";
}

function agreeAiConsent(){
  const key = getAiConsentKey();
  if(!key){
    // 안내를 보는 사이 로그아웃된 경우 — 전송하지 않고 닫는다.
    closeAiPreview();
    alert("AI 합성 미리보기는 로그인 후 이용할 수 있어요.");
    return;
  }
  try{
    localStorage.setItem(key, JSON.stringify({
      item: AI_CONSENT_ITEM,
      version: AI_CONSENT_VERSION,
      agreed: true,
      agreedAt: new Date().toISOString()
    }));
  }
  catch(error){
    // 저장이 막힌 환경(시크릿 모드 등)이어도 이번 동의는 유효하게
    // 처리한다 — 다음 번에 다시 묻게 될 뿐이다.
    console.warn("동의 기록을 저장하지 못했습니다.", error);
  }
  aiConsentState = "agreed";
  runHairstyleSynthesis(true);
}

function cancelAiConsent(){
  // 취소 시에는 어떤 네트워크 요청도 보내지 않고 모달만 닫는다.
  // 분석 결과 화면은 건드리지 않으므로 그대로 남아 있다.
  aiConsentState = "cancelled";
  closeAiPreview();
}

function withdrawAiConsent(){
  const key = getAiConsentKey();
  if(key){
    try{ localStorage.removeItem(key); }
    catch(error){ console.warn("동의 기록을 지우지 못했습니다.", error); }
  }
  aiConsentState = "none";
  closeAiPreview();
  alert("사진 전송 동의를 철회했어요. 다음에 AI 합성을 이용하면 다시 안내해 드릴게요.");
}

// styleIndex: lastSynthCandidates의 인덱스 (0 = 베스트). 생략하면 베스트.
async function synthesizeHairstylePreview(styleIndex){

  if(!auth.currentUser){
    alert("AI 합성 미리보기는 로그인 후 이용할 수 있어요.");
    return;
  }

  if(!currentImage || lastRecommend.length === 0){
    alert("먼저 분석을 완료해주세요!");
    return;
  }

  // 공유받은 사진은 공유한 사람의 얼굴이다. 받는 사람이 대신 동의해서
  // Gemini로 보낼 수 없게 막는다 (버튼도 숨기지만 진입점에서 한 번 더 확인).
  if(isViewingSharedResult){
    alert("다른 사람이 공유한 사진으로는 AI 합성을 할 수 없어요. 내 사진을 올려 분석한 뒤 이용해주세요.");
    return;
  }

  // 누른 카드의 스타일을 기억해 둔다. 동의 안내를 거쳐 agreeAiConsent()
  // → runHairstyleSynthesis()로 넘어가도 같은 스타일이 합성되게 하기 위함.
  aiSynthTarget =
  lastSynthCandidates[Number.isInteger(styleIndex) ? styleIndex : 0] ||
  lastRecommend[0];

  // 현재 계정·현재 안내문 버전의 동의가 없으면 안내 화면만 띄우고
  // 여기서 멈춘다. 전송은 agreeAiConsent()를 거쳐야만 일어난다.
  if(!hasValidAiConsent()){
    aiConsentState = "none";
    showAiConsentView();
    return;
  }

  aiConsentState = "agreed";
  runHairstyleSynthesis(false);
}

// 실제로 사진을 Cloud Function(→ Gemini)으로 보내는 유일한 함수.
// 동의 확인을 한 번 더 해서, 어떤 경로로 불려도 동의 없이는 전송되지
// 않게 한다. justAgreed는 저장이 막힌 환경에서 방금 누른 동의를 인정하기 위함.
async function runHairstyleSynthesis(justAgreed){

  if(!auth.currentUser || !currentImage || lastRecommend.length === 0 || isViewingSharedResult){
    return;
  }

  if(!(hasValidAiConsent() || (justAgreed && aiConsentState === "agreed"))){
    showAiConsentView();
    return;
  }

  // 사용자가 고른 카드의 스타일 (없으면 예전처럼 베스트)
  const style =
  aiSynthTarget || lastRecommend[0];

  // [2026-12-07 수정] 대안 카드가 생기면서 "A 합성 중 창 닫기 → B 합성"이
  // 가능해졌는데, A 응답이 B보다 늦게 오면 B 결과 화면을 A가 덮어써서
  // 고르지 않은 스타일이 표시됐다. 요청마다 번호를 매기고, 응답이 왔을 때
  // 가장 최근 요청이 아니면 화면을 건드리지 않는다. (전송 자체는 그대로)
  const mySeq = ++aiSynthRequestSeq;

  document.getElementById("aiConsentView").style.display = "none";
  document.getElementById("aiResultView").style.display = "block";

  const modal =
  document.getElementById("aiPreviewModal");

  const resultImg =
  document.getElementById("aiPreviewImage");

  const statusText =
  document.getElementById("aiPreviewStatus");

  modal.style.display = "flex";
  resultImg.style.display = "none";

  // 새 요청을 시작하면 이전 결과의 저장 버튼은 숨긴다 (다른 스타일 결과가 저장되지 않게)
  lastAiPreview = null;
  document.getElementById("aiSaveBtn").style.display = "none";

  statusText.textContent =
  "AI가 헤어스타일을 합성하는 중이에요... (몇 초에서 십몇 초 정도 걸릴 수 있어요)";

  try{

    const idToken =
    await auth.currentUser.getIdToken();

    // 폰 카메라 원본 그대로 보내면 용량 초과로 거부되니, 합성 요청
    // 전용으로 1024px/JPEG로 줄인 사본을 만든다. currentImage 자체는
    // 그대로 둬서 분석 결과·저장 등 다른 기능에 영향 없다.
    const { mimeType, base64: base64Data } =
    await resizeImageForSynthesis(currentImage, 1024);

    // 텍스트 설명만으로는 Gemini가 길이·컬 모양을 마음대로 해석해서
    // (예: C컬펌인데 훨씬 짧게 나오는 등) 참고 사진이랑 다르게 나올 수
    // 있다. hairDB에 이미 있는 실제 스타일 사진을 같이 보내서 "이
    // 사진처럼" 합성하도록 한다. 못 불러와도 텍스트만으로 진행된다.
    const useV2 =
    AI_SYNTH_PROMPT_VERSION === "v2";

    // [2026-12-09] v2는 홍보 문장 대신 모양 설명(hairSynthSpec)을 쓴다.
    // 참고 사진이 스타일과 맞지 않는 항목(useReference:false)은 사진을
    // 보내지 않는다. v1은 비교 기준이라 예전과 똑같이 보낸다.
    const synthSpec =
    hairSynthSpec[style.name] || null;

    const sendReference =
    !(useV2 && synthSpec && synthSpec.useReference === false);

    let styleImageBase64 = null;
    let styleImageMimeType = null;

    if(sendReference){
      try{
        const styleImg = await fetchImageAsBase64(style.image);
        styleImageBase64 = styleImg.base64;
        styleImageMimeType = styleImg.mimeType;
      }
      catch(error){
        console.warn("스타일 참고 이미지를 불러오지 못해 텍스트 설명만으로 진행합니다.", error);
      }
    }

    const requestBody = {
      imageBase64: base64Data,
      mimeType: mimeType,
      styleName: style.name,
      styleDescription: style.point || style.reason || "",
      styleImageBase64: styleImageBase64,
      styleImageMimeType: styleImageMimeType
    };

    // v2에서만 함께 보내는 분석 결과 (사진 외 추가 항목 — 동의 안내문에
    // 명시하고 AI_CONSENT_VERSION을 올렸다). 새로 수집하는 정보는 없다.
    if(useV2){
      const styleGender =
      style.gender === "male" ? "male" : "female";

      // v2 Function은 홍보 문장을 쓰지 않으므로 보내지 않는다 (불필요한 전송 줄이기)
      delete requestBody.styleDescription;
      requestBody.promptVersion = "v2";
      requestBody.gender = styleGender;
      requestBody.styleVisual = synthSpec ? synthSpec.visual : (style.point || "");
      requestBody.styleCore = synthSpec ? synthSpec.core : "";
      requestBody.styleAdjustable = synthSpec ? synthSpec.adjustable : "";
      requestBody.faceGuide =
      (synthFaceGuide[styleGender] && synthFaceGuide[styleGender][lastFaceShape]) || "";
    }

    const response =
    await fetch(SYNTHESIZE_FUNCTION_URL, {
      method:"POST",
      headers:{
        "Content-Type":"application/json",
        "Authorization":`Bearer ${idToken}`
      },
      body: JSON.stringify(requestBody)
    });

    const data =
    await response.json();

    if(mySeq !== aiSynthRequestSeq) return; // 더 최근 요청이 있음 → 이 결과는 버림

    if(!response.ok){
      throw new Error(data.error || "합성에 실패했습니다.");
    }

    resultImg.src =
    `data:${data.mimeType};base64,${data.imageBase64}`;

    resultImg.style.display = "block";

    lastAiPreview = {
      dataUrl: resultImg.src,
      mimeType: data.mimeType,
      styleName: style.name
    };
    document.getElementById("aiSaveBtn").style.display = "block";

    statusText.textContent =
    `"${style.name}" 스타일을 적용한 미리보기예요.`;

  }
  catch(error){

    console.error(error);

    if(mySeq !== aiSynthRequestSeq) return; // 이전 요청의 실패가 최신 화면을 덮지 않게

    statusText.textContent =
    "미리보기 생성에 실패했어요: " + error.message;

  }

}

/* [2026-12-09] 합성 결과 이미지 저장

   기존 "이미지로 저장"은 분석 결과 카드(#shareCard)만 저장해서 합성
   결과는 저장할 방법이 없었다. 표시 중인 합성 이미지를 기기에만 저장한다
   (서버 전송·보관 없음).
   - 휴대폰: <a download>가 인앱 브라우저·iOS에서 자주 무시되므로, 파일
     공유를 지원하면 공유 시트를 띄운다 (iOS "이미지 저장", 안드로이드 갤러리 등).
   - 그 외(컴퓨터 등): 바로 다운로드. */
// [2026-12-13] 휴대폰에서 저장 버튼을 빠르게 두 번 누르면 첫 공유 시트가
// 떠 있는 동안 두 번째 share()가 InvalidStateError로 실패해 다운로드로
// 넘어갔다 (iOS에서 이미지 창이 하나 더 열림). 처리 중에는 버튼을 잠가
// 한 번에 하나만 처리한다.
let aiSaveInProgress = false;

async function saveAiPreviewImage(){

  if(aiSaveInProgress) return;

  const saveBtn =
  document.getElementById("aiSaveBtn");

  aiSaveInProgress = true;
  if(saveBtn) saveBtn.disabled = true;

  try{
    await saveAiPreviewImageInner();
  }
  finally{
    aiSaveInProgress = false;
    if(saveBtn) saveBtn.disabled = false;
  }
}

async function saveAiPreviewImageInner(){

  if(!lastAiPreview){
    alert("저장할 합성 결과가 없어요.");
    return;
  }

  const { dataUrl, mimeType, styleName } = lastAiPreview;

  const ext =
  /jpe?g/.test(mimeType || "") ? "jpg" : "png";

  const fileName =
  `AI헤어미리보기_${styleName}.${ext}`;

  let blob;
  try{
    blob = await (await fetch(dataUrl)).blob();
  }
  catch(error){
    console.error(error);
    alert("이미지를 준비하는 중 오류가 발생했어요.");
    return;
  }

  const file =
  new File([blob], fileName, { type: blob.type || mimeType || "image/png" });

  const isMobile =
  (navigator.userAgentData && navigator.userAgentData.mobile) ||
  /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  if(isMobile && navigator.canShare && navigator.canShare({ files:[file] })){
    try{
      await navigator.share({ files:[file], title:"AI 헤어 미리보기" });
      return;
    }
    catch(error){
      // 사용자가 공유 시트를 닫은 경우(AbortError)는 정상 흐름
      if(error.name === "AbortError") return;
      console.warn("공유 시트를 열지 못해 다운로드로 진행합니다.", error);
    }
  }

  const url =
  URL.createObjectURL(blob);

  const link =
  document.createElement("a");

  link.download = fileName;
  link.href = url;
  document.body.appendChild(link);
  link.click();
  link.remove();

  // 다운로드가 시작될 시간을 준 뒤 메모리 해제
  setTimeout(()=> URL.revokeObjectURL(url), 10000);
}

function closeAiPreview(){
  // 동의 안내 화면에서 ✕로 닫는 것도 "취소"로 본다 (전송 없음).
  if(document.getElementById("aiConsentView").style.display !== "none" && aiConsentState !== "agreed"){
    aiConsentState = "cancelled";
  }
  document.getElementById("aiPreviewModal").style.display = "none";
}

function toggleAltHairCards(){

  const box =
  document.getElementById("altHairCards");

  if(!box) return;

  const opening =
  box.style.display === "none";

  box.style.display =
  opening ? "grid" : "none";

  const btn =
  box.previousElementSibling;

  if(btn && btn.classList.contains("show-more-btn")){
    btn.textContent =
    opening
      ? btn.textContent.replace("더보기", "접기")
      : btn.textContent.replace("접기", "더보기");
  }
}

function hairDetail(
  shape,
  gender,
  hairLength,
  style
){

  // 논문(Pasupa, Sunhem & Loo, 2019)은 여성 헤어스타일링 가이드라인만
  // 다룬다. 남성에게 똑같은 Algorithm 1을 돌리면, 남성 그루밍에서는
  // 반대로 적용되는 관례(예: 각진 턱선을 가리지 않고 오히려 강조)까지
  // 여성 기준으로 틀린 판정을 내리게 된다 — hairDB의 남성 Square Face
  // 항목에 달린 note가 그 구체적인 예시다. 그래서 남성은 Algorithm 1을
  // 적용하지 않고, 각 항목에 수동으로 배정해둔 primaryFaceShape(일반적인
  // 남성 그루밍 관례 기준)로만 매칭한다.
  if(gender === "male"){
    return hairDetailByConvention(shape, gender, hairLength, style);
  }

  const candidates =
  hairDB.filter(hair=> hair.gender === gender);

  const withVerdict =
  candidates.map(hair=> ({
    ...hair,
    verdict: isItSuitable(shape, hair)
  }));

  const recommended =
  withVerdict.filter(hair=> hair.verdict === "Recommend");

  const exact =
  recommended.filter(hair=>
    (hairLength === "" || hair.type === hairLength) &&
    (style === "" || hair.style === style)
  );

  // 결과가 한꺼번에 여러 개 나오면 "그중 뭐가 제일 나은지 모르겠다"는
  // 피드백이 있어서, Recommend 항목이 여럿이어도 1개만 메인으로 보여주고
  // 나머지는 "다른 추천 더보기"로 분리한다. 순위는 1) 논문 OR 조건을
  // 몇 개나 동시에 만족하는지(recommendStrength), 2) 사용자가 고른
  // 길이·스타일과 얼마나 겹치는지(matchPercent) 순으로 매긴다 —
  // 둘 다 숫자 하나로 "왜 1등인지" 설명 가능한 기준이다.
  const rank =
  (pool)=> pool
  .map(hair=> ({
    ...hair,
    strength: recommendStrength(shape, hair),
    matchPercent: matchPercent(hair, hairLength, style),
    reasons: recommendReasons(shape, hair)
  }))
  .sort((a, b)=> (b.strength - a.strength) || (b.matchPercent - a.matchPercent));

  if(exact.length > 0){
    const ranked = rank(exact);
    return { list: [ranked[0]], alternatives: ranked.slice(1), mode:"recommend" };
  }

  if(recommended.length > 0){
    const ranked = rank(recommended);
    return { list: [ranked[0]], alternatives: ranked.slice(1), mode:"recommend" };
  }

  // Algorithm 1이 이 얼굴형에 대해 Recommend를 하나도 못 줄 때 —
  // Not-Recommend로 명확히 걸러진 것만 빼고, 사용자가 고른 길이/
  // 스타일과 얼마나 가까운지 점수를 매겨 상위 몇 개를 보여준다.
  const fallbackPool =
  withVerdict.filter(hair=> hair.verdict !== "Not-Recommend");

  const scored =
  fallbackPool
  .map(hair=> ({ ...hair, matchPercent: matchPercent(hair, hairLength, style) }))
  .sort((a, b)=> b.matchPercent - a.matchPercent)
  .slice(0, 4);

  if(scored.length === 0){
    return { list: [], alternatives: [], mode:"fallback" };
  }

  return { list: [scored[0]], alternatives: scored.slice(1), mode:"fallback" };
}

/* 남성 전용 — Algorithm 1을 쓰지 않고, 항목마다 미리 배정해둔
   primaryFaceShape(일반적인 남성 그루밍 관례 기준)로만 매칭한다.
   길이/스타일까지 맞는 게 있으면 그것만, 없으면 얼굴형만 맞는 전부를
   보여준다 — 7주차 이전부터 쓰던 단순 매칭 방식 그대로다. */
function hairDetailByConvention(shape, gender, hairLength, style){

  const result =
  hairDB.filter(hair=>
    hair.gender === gender && hair.primaryFaceShape === shape
  );

  const filtered =
  result.filter(hair=>
    (hairLength === "" || hair.type === hairLength) &&
    (style === "" || hair.style === style)
  );

  const pool =
  filtered.length > 0 ? filtered : result;

  if(pool.length === 0){
    return { list: [], alternatives: [], mode:"convention" };
  }

  // 그루밍 관례 매칭은 Algorithm 1처럼 조건 개수를 셀 기준이 없어서,
  // 사용자가 고른 길이·스타일과의 일치율(matchPercent)만으로 1개를
  // 골라 메인으로 보여주고 나머지는 대안으로 둔다.
  const ranked =
  pool
  .map(hair=> ({ ...hair, matchPercent: matchPercent(hair, hairLength, style) }))
  .sort((a, b)=> b.matchPercent - a.matchPercent);

  return { list: [ranked[0]], alternatives: ranked.slice(1), mode:"convention" };
}

/* ===== 메인 분석 함수 ===== */

async function runRecommendation(){

  if(!gbModel){
    await gbModelPromise;
  }
  if(!gbModel){
    alert("모델을 아직 불러오지 못했습니다. 잠시 후 다시 시도해주세요.");
    return;
  }

  if(!currentImage){

    alert("사진을 업로드하세요!");
    return;

  }

  if(!faceLandmarks){

    alert(
      "얼굴을 인식하지 못했습니다!"
    );

    return;

  }

  const hairLength =
  document.getElementById("hairLengthSelect").value;

  const style =
  document.getElementById("styleSelect").value;

  const lm =
  getAlignedLandmarks(faceLandmarks);

  const top = lm[10];
  const chin = lm[152];

  const left = lm[234];
  const right = lm[454];

  const cheekL = lm[93];
  const cheekR = lm[323];

  const jawL = lm[172];
  const jawR = lm[397];

  const foreL = lm[103];
  const foreR = lm[332];

  const templeL = lm[127];
  const templeR = lm[356];

  const chinNarrowL = lm[149];
  const chinNarrowR = lm[378];

  const lowJawL = lm[214];
  const lowJawR = lm[434];

  const lw =
  dist(top,chin) /
  dist(left,right);

  const jc =
  dist(jawL,jawR) /
  dist(cheekL,cheekR);

  const fj =
  dist(foreL,foreR) /
  dist(jawL,jawR);

  const fc =
  dist(foreL,foreR) /
  dist(cheekL,cheekR);

  const ja =
  angle(
    jawL,
    chin,
    jawR
  );

  /* -----------------------------------------------------
     [3단계 추가] 5개 특징 추가
     twCw: 관자놀이/광대 폭 비율, chinTaper: 턱이 뾰족해지는 정도,
     jawSquareness: 아래턱이 각진 정도, widthUniformity: 이마/광대/턱
     세 폭의 균일성(오벌 단서), chinAngle: 턱 끝 각도
     ----------------------------------------------------- */
  const templeW = dist(templeL, templeR);
  const cheekW  = dist(cheekL, cheekR);
  const jawW    = dist(jawL, jawR);

  const twCw = templeW / cheekW;

  const chinTaper =
  dist(chinNarrowL, chinNarrowR) / jawW;

  const jawSquareness =
  dist(lowJawL, lowJawR) / jawW;

  const widthUniformity =
  Math.max(templeW, cheekW, jawW) /
  Math.min(templeW, cheekW, jawW);

  const chinAngle =
  angle(
    chinNarrowL,
    chin,
    chinNarrowR
  );

  const analysis =
  classifyDetailed(
    lw,
    jc,
    fj,
    fc,
    ja,
    twCw,
    chinTaper,
    jawSquareness,
    widthUniformity,
    chinAngle
  );

  const shape =
  analysis.shape;

  // 공유 이미지 카드가 스타일 설명을 고를 때 실제 분석 얼굴형과 비교하는 데 쓴다.
  lastFaceShape =
  shape;

  const skinResult =
  detectSkinTone();

  const skinTone = skinResult.tone;

  const season = getSeason(skinTone, skinResult.ita);

  const seasonName = season ? seasonDB[season].name : null;

  const skinToneLabel = seasonName
    ? `${skinToneDB[skinTone].name} · ${seasonName}`
    : skinToneDB[skinTone].name;

  const colorSource = season ? seasonDB[season] : skinToneDB[skinTone];

  const matchResult =
  hairDetail(
    shape,
    gender,
    hairLength,
    style
  );

  const recommend = matchResult.list;
  const alternatives = matchResult.alternatives || [];
  const matchMode = matchResult.mode;

  lastRecommend =
  recommend;

  // AI 합성 대상 후보 = 베스트 + 대안. lastRecommend는 공유 카드 등
  // 다른 곳에서 "베스트"의 뜻으로 쓰고 있어 건드리지 않고 따로 둔다.
  // 카드 버튼은 이 배열의 인덱스로 스타일을 가리킨다.
  lastSynthCandidates =
  [...recommend, ...alternatives];

  // 다시 분석하면 이전 결과의 합성 대상은 의미가 없으므로 비운다.
  aiSynthTarget = null;

  document
  .getElementById("faceShapeResult")
  .innerText =
  shapeKorean[shape];

  document
  .getElementById("skinToneResult")
  .innerText =
  skinToneLabel;

  document
  .getElementById("genderResult")
  .innerText =
  gender==="male" ? "남자" : "여자";

  document
  .getElementById("analysisReason")
  .innerText =
  getAnalysisReason(analysis);

  renderScores(
    analysis.scores
  );

  document
  .getElementById("faceShapeConfidence")
  .innerText =
  `확신도 ${analysis.scores[0].percent}%`;

    const icon =
  document.getElementById("faceShapeIcon");

  const visualText =
  document.getElementById("shapeVisualText");

  if(shapeImages[shape]){

    icon.src =
    shapeImages[shape];

    icon.style.display =
    "block";

  }

  visualText.innerText =
  `${shapeKorean[shape]} 얼굴형입니다. 얼굴형 결과를 한눈에 이해할 수 있도록 실루엣으로 함께 표시했습니다.`;

  drawMeasurementOverlay(
    faceLandmarks,
    { lw, jc, fj, ja }
  );

  // "추천 설명이 이해가 잘 안 된다"는 피드백 — 얼굴형·피부톤 결과를
  // 묶어서 설명하는 것에서 그치지 않고, 실제로 1등으로 뽑힌 스타일이
  // 왜 뽑혔는지(이미 계산해둔 reasons/matchPercent)까지 문장으로
  // 풀어서 보여준다.
  const bestStyle =
  recommend[0];

  const mainReasonText =
  !bestStyle
    ? `${shapeKorean[shape]} 얼굴형과 ${skinToneLabel} 분석 결과를 바탕으로 찾아봤지만, 조건에 맞는 헤어스타일을 찾지 못했어요.`
    : matchMode === "recommend" && bestStyle.reasons && bestStyle.reasons.length > 0
    ? `${shapeKorean[shape]} 얼굴형과 ${skinToneLabel} 분석 결과를 바탕으로 헤어스타일과 헤어 컬러를 추천해요. 그중 "${bestStyle.name}"을 가장 먼저 보여드리는 이유는, 논문 기준으로 이 얼굴형에 적합하다고 보는 조건인 ${bestStyle.reasons.join(", ")}에 해당하기 때문이에요.`
    : matchMode === "fallback"
    ? `${shapeKorean[shape]} 얼굴형과 ${skinToneLabel} 분석 결과를 바탕으로 찾아봤는데, 완벽하게 맞는 조건의 스타일은 없었어요. 그래서 원하시는 길이·스타일과 가장 비슷한 "${bestStyle.name}"(일치도 ${bestStyle.matchPercent}%)을 보여드려요.`
    : `${shapeKorean[shape]} 얼굴형과 ${skinToneLabel} 분석 결과를 바탕으로, 일반적인 남성 그루밍 관례에 맞는 "${bestStyle.name}"을 추천해요.`;

  document
  .getElementById("mainReason")
  .innerText =
  mainReasonText;

  const skinText =
  document.getElementById("skinToneDescription");

  skinText.innerText = season
    ? `${skinToneDB[skinTone].name}(${seasonName})으로 분석되었습니다. 퍼스널컬러 4계절 기준 세부 톤에 맞는 헤어 컬러를 함께 추천합니다.`
    : `${skinToneDB[skinTone].name}으로 분석되었습니다. 웜/쿨 어느 쪽으로도 치우치지 않는 경계 영역이라 세부 계절 구분 없이 추천합니다.`;

  const bestColorRow =
  document.getElementById("bestColorRow");

  const worstColorRow =
  document.getElementById("worstColorRow");

  bestColorRow.innerHTML =
  "<strong>추천 컬러</strong>";

  // 색상 이름만 봐선 어떤 색인지 감이 안 온다는 피드백 — 대표 색상
  // 코드가 있으면 동그란 스와치를 같이 보여준다.
  const colorTagHTML =
  (color)=>{
    const hex = HAIR_COLOR_SWATCHES[color];
    const dotHTML =
    hex ? `<span class="color-dot" style="background:${hex};"></span>` : "";
    return `<span class="color-tag">${dotHTML}${color}</span>`;
  };

  colorSource
  .recommend
  .forEach(color=>{

    bestColorRow.innerHTML +=
    colorTagHTML(color);

  });

  worstColorRow.innerHTML =
  "<strong>비추천 컬러</strong>";

  colorSource
  .avoid
  .forEach(color=>{

    worstColorRow.innerHTML +=
    colorTagHTML(color);

  });

  const hairCards =
  document.getElementById("hairCards");

  hairCards.innerHTML = "";

  if(recommend.length === 0){

    hairCards.innerHTML =
    `<p class="empty-text">추천 가능한 헤어스타일이 없습니다.</p>`;

  }

  if(matchMode === "fallback"){

    hairCards.innerHTML +=
    `<p class="note-box">Algorithm 1 기준으로 완전히 맞는 스타일이 없어, 길이·스타일이 가장 가까운 스타일을 매칭률과 함께 보여드려요.</p>`;

  }

  if(matchMode === "convention"){

    hairCards.innerHTML +=
    `<p class="note-box">논문 Algorithm 1은 여성 헤어스타일링 가이드라인 기준이라 남성에게는 그대로 적용하지 않았어요. 아래는 일반적인 남성 그루밍 관례를 기준으로 한 추천이에요.</p>`;

  }

  // 카드 하나를 그리는 로직을 함수로 빼서, 메인 베스트 매치 카드와
  // "다른 추천 더보기"에 접히는 대안 카드들이 완전히 같은 마크업을
  // 쓰도록 한다(isBest만 다름).
  function buildHairCardHTML(hair, isBest, rank, synthIndex){

    // "Oval 추천" 같은 태그는 원래 배정된 얼굴형 전용 문구라, 다른
    // 얼굴형 결과에 그대로 뜨면 reason과 같은 문제가 생긴다. convention
    // 모드(남성)가 아니면 "~추천" 태그는 빼고 나머지만 보여준다.
    const tagHTML =
    hair
    .tags
    .filter(tag=> matchMode === "convention" || !tag.endsWith("추천"))
    .map(tag=>`<span class="tag">${tag}</span>`)
    .join("");

    // 근거 원칙 박스는 카드를 길게 만들고 요청에 따라 아예 뺀다.
    const pointHTML =
    `<p>
      <strong>스타일 포인트</strong><br>
      ${hair.point}
    </p>`;

    const noteHTML =
    hair.note
      ? `<p class="note-box">${hair.note}</p>`
      : "";

    // 결과가 여러 개 나오면 "뭐가 제일 나은지 모르겠다"는 피드백이
    // 있어서, 메인 카드는 왜 1등인지, 더보기로 펼쳐지는 나머지도 몇
    // 위이고 왜 추천됐는지를 숫자로 바로 보여준다. 매칭률(fallback)과
    // 그루밍 관례 안내(convention)는 기존처럼 유지한다.
    const matchBadgeHTML =
    matchMode === "recommend"
      ? `<span class="tag confidence-high">${isBest ? "베스트 매치" : `${rank}위`}${hair.strength != null ? ` · 조건 일치도 ${hair.strength}%` : ""}</span>`
      : matchMode === "fallback"
      ? `<span class="tag confidence-low">${hair.matchPercent}% 일치</span>`
      : matchMode === "convention"
      ? `<span class="tag confidence-low">그루밍 관례 기준</span>`
      : "";

    // hair.reason은 "Oval Face는..." 식으로 특정 얼굴형을 못박아 쓴
    // 문장이다. convention 모드(남성)는 항상 그 얼굴형으로만 보여주니
    // 그대로 둬도 맞지만, Algorithm 1 모드(여성)는 이 항목이 원래
    // 배정된 얼굴형이 아닌 다른 얼굴형에서도 나타날 수 있어서 그
    // 설명이 안 맞을 수 있다 — 그래서 그 경우엔 숨긴다.
    const reasonHTML =
    matchMode === "convention"
      ? `<p>
          <strong>추천 이유</strong><br>
          ${hair.reason}
          </p>`
      : "";

    // "다른 추천 스타일이 왜 적합한지 모르겠다"는 피드백 대응 —
    // isItSuitable()이 실제로 만족시킨 조건(recommendReasons)을
    // 그대로 사람이 읽을 문장으로 보여준다. 베스트 카드에도 똑같이
    // 보여줘서 1등도 "왜 1등인지" 설명되게 한다.
    const whyRecommendedHTML =
    matchMode === "recommend" && hair.reasons && hair.reasons.length > 0
      ? `<p class="note-box">이 스타일이 적합한 이유: <strong>${hair.reasons.join(", ")}</strong> 조건에 해당해요.</p>`
      : "";

    // AI 합성 미리보기 버튼. 예전에는 베스트 카드에만 있었는데, 대안
    // 스타일도 직접 써보고 비교하고 싶다는 요구(교수님 피드백 STEP 4~5)에
    // 따라 대안 카드에도 둔다. 실제 스타일 데이터는 onclick 문자열에 직접
    // 넣지 않고(따옴표 깨짐 방지) lastSynthCandidates의 인덱스만 넘긴다.
    // 공유받은 결과(다른 사람 사진)에서는 AI 합성 버튼을 만들지 않는다 —
    // 받는 사람의 동의로 공유자 얼굴이 Gemini로 전송되는 것을 막기 위함.
    const aiPreviewButtonHTML =
    !isViewingSharedResult && Number.isInteger(synthIndex)
      ? `<button type="button" class="ai-preview-btn" onclick="synthesizeHairstylePreview(${synthIndex})">✨ AI로 이 스타일 미리 써보기</button>`
      : "";

    return `
    <div class="hair-card">

      <img
        src="${hair.image}"
        onerror="this.src='images/default.jpg'"
      >

      <div class="hair-info">

        <h4>${hair.name}</h4>

        ${matchBadgeHTML}

        ${reasonHTML}

        ${whyRecommendedHTML}

        ${pointHTML}

        ${noteHTML}

        <div class="tag-row">
        ${tagHTML}
        </div>

        ${aiPreviewButtonHTML}

      </div>

    </div>
    `;
  }

  recommend.forEach((hair, i)=>{
    hairCards.innerHTML += buildHairCardHTML(hair, true, 1, i);
  });

  // 메인으로 뽑히지 못한 나머지는 숨겨뒀다가, 사용자가 원할 때만
  // 펼쳐서 보게 한다 — 정보를 아예 없애지는 않으면서도 "결과가
  // 한눈에 하나로 보인다"는 피드백을 반영하기 위한 절충이다. 순위는
  // 메인(1위) 다음이니 2위부터 시작한다.
  if(alternatives.length > 0){

    hairCards.innerHTML += `
    <button
      type="button"
      class="show-more-btn"
      onclick="toggleAltHairCards()"
    >다른 추천 스타일 더보기 (${alternatives.length})</button>
    <div id="altHairCards" class="alt-hair-cards" style="display:none;">
      ${alternatives.map((hair, i)=> buildHairCardHTML(hair, false, i + 2, recommend.length + i)).join("")}
    </div>
    `;

  }

  const worstHairCards =
  document.getElementById("worstHairCards");

  worstHairCards.innerHTML = "";

  const worstEntry =
  worstHairDB[shape];

  const worstList =
  worstEntry ? worstEntry.items : null;

  if(worstList && worstList.length > 0){

    const confidenceTag =
    worstEntry.confidence === "low"
      ? `<span class="tag confidence-low">근거 약함</span>`
      : `<span class="tag confidence-high">근거 확인됨</span>`;

    const lowConfidenceNoteHTML =
    worstEntry.confidence === "low"
      ? `<p class="note-box">참고: 이 얼굴형은 원 문헌에서 "대부분의 스타일이 무난히 어울리는 만능형"으로 분류되어, 아래 비추천 목록은 명확한 학술적 근거보다는 관례적 추정에 가깝습니다.</p>`
      : "";

    worstList.forEach(item=>{

      // 이미지가 없으면 텍스트만 봐선 어떤 스타일인지 이해가 안 된다는
      // 피드백 — 이미지가 준비된 항목만 보여주고, 아직 없는 항목은
      // 기존처럼 텍스트만 보여준다(잘못된 사진을 억지로 넣지 않기 위해).
      const worstImageHTML =
      item.image
        ? `<img src="${item.image}" onerror="this.style.display='none'">`
        : "";

      worstHairCards.innerHTML += `
      <div class="hair-card">

        ${worstImageHTML}

        <div class="hair-info">

          <h4>${item.name}</h4>

          <p>
          <strong>비추천 이유</strong><br>
          ${item.reason}
          </p>

          ${lowConfidenceNoteHTML}

          <div class="tag-row">
            <span class="tag">WORST</span>
            <span class="tag">비추천</span>
            ${confidenceTag}
          </div>

        </div>

      </div>
      `;

    });

  }
  else{

    worstHairCards.innerHTML =
    `<p class="empty-text">비추천 스타일 정보가 없습니다.</p>`;

  }

  const celebCards =
  document.getElementById("celebCards");

  celebCards.innerHTML = "";

  const celebList =
  celebrityByFaceShape[shape];

  if(celebList && celebList.length > 0){

    celebList.forEach(celeb=>{

      celebCards.innerHTML += `
      <div class="celeb-card">

        <img
          src="${celeb.image}"
          onerror="this.src='images/default.jpg'"
        >

        <h4>${celeb.name}</h4>

      </div>
      `;

    });

  }
  else{

    celebCards.innerHTML =
    `<p class="empty-text">해당 얼굴형의 연예인 예시가 없습니다.</p>`;

  }
}

/* ===== 결과 저장 / 공유 =====

   .result-card 전체를 그대로 캡처하면 추천 헤어 카드가 여러 개
   쌓여서 이미지가 세로로 매우 길어진다. 그래서 저장/공유 전용으로
   사진·얼굴형·피부톤·추천 컬러·대표 추천 헤어 1개만 담은 고정
   너비의 #shareCard 템플릿을 결과로 채운 뒤, 그 카드만 html2canvas로
   캡처한다.
   ----------------------------------------------------------- */

async function buildShareCard(){

  const card =
  document.getElementById("shareCard");

  const photo =
  document.getElementById("shareCardPhoto");

  photo.style.display = "block";
  photo.src = currentImage || "";

  // html2canvas가 캡처를 시작하기 전에 사진 로딩이 끝나있어야
  // 빈 칸으로 캡처되지 않는다 (capturePhoto의 preview.onload 대기와
  // 같은 이유).
  if(currentImage && !(photo.complete && photo.naturalWidth > 0)){
    await new Promise(resolve=>{
      photo.onload = resolve;
      photo.onerror = resolve;
    });
  }

  document
  .getElementById("shareCardShape")
  .innerText =
  document.getElementById("faceShapeResult").innerText || "-";

  document
  .getElementById("shareCardConfidence")
  .innerText =
  document.getElementById("faceShapeConfidence").innerText || "-";

  document
  .getElementById("shareCardSkin")
  .innerText =
  document.getElementById("skinToneResult").innerText || "-";

  document
  .getElementById("shareCardGender")
  .innerText =
  document.getElementById("genderResult").innerText || "-";

  const colorsBox =
  document.getElementById("shareCardColors");

  colorsBox.innerHTML = "";

  document
  .querySelectorAll("#bestColorRow .color-tag")
  .forEach(tag=>{
    colorsBox.innerHTML +=
    `<span class="color-tag">${tag.innerText}</span>`;
  });

  const hairBox =
  document.getElementById("shareCardHair");

  if(lastRecommend.length > 0){

    const top = lastRecommend[0];

    // [2026-12-07 수정] hair.reason은 "Round Face는…"처럼 그 스타일에 원래
    // 배정된 얼굴형(primaryFaceShape) 기준 문장이다. 여성 추천(Algorithm 1)은
    // 다른 얼굴형에 배정된 스타일도 추천하므로, 예전처럼 reason을 그대로 넣으면
    // 긴 얼굴형 결과에 "Round Face는…"이 찍혔다. 결과 카드가 이 문장을 숨기는
    // 것과 같은 이유로, 배정 얼굴형이 실제 분석 결과와 같을 때만 reason을 쓰고
    // 아니면 결과 카드와 같은 "적합한 이유" 문장(없으면 스타일 포인트)을 쓴다.
    const shareReasonText =
    top.primaryFaceShape === lastFaceShape && top.reason
      ? top.reason
      : top.reasons && top.reasons.length > 0
      ? `이 스타일이 적합한 이유: ${top.reasons.join(", ")} 조건에 해당해요.`
      : top.point || "";

    hairBox.innerHTML = `
      <img src="${top.image}" onerror="this.onerror=null;this.style.display='none';">
      <div>
        <h4>${top.name}</h4>
        <p>${shareReasonText}</p>
      </div>
    `;

    hairBox.style.display = "flex";

  }
  else{
    hairBox.style.display = "none";
  }

  return card;
}

async function captureResultCanvas(){

  if(!faceLandmarks){
    alert("먼저 분석을 완료해주세요!");
    return null;
  }

  const target = await buildShareCard();

  try{

    return await html2canvas(target, {
      backgroundColor:"#ffffff",
      scale:2,
      useCORS:true
    });

  }
  catch(error){

    console.error(error);
    alert("이미지를 생성하는 중 오류가 발생했습니다.");
    return null;

  }
}

function getResultFileName(){

  const shapeName =
  document.getElementById("faceShapeResult").innerText || "결과";

  return `헤어스타일추천_${shapeName}.png`;
}

async function saveResultAsImage(){

  const canvas = await captureResultCanvas();

  if(!canvas) return;

  const link =
  document.createElement("a");

  link.download = getResultFileName();
  link.href = canvas.toDataURL("image/png");
  link.click();
}

/* -----------------------------------------------------
   [공유하기] Firestore(sharedResults 컬렉션)에 사진 썸네일 +
   선택 옵션을 업로드하고, 그 문서 ID로 "?shared=<id>" 링크를
   만들어 공유한다. 저장용 "결과 링크 저장"(localStorage, 이
   기기에서만 재현)과 달리, 이 링크는 다른 사람이 다른 기기에서
   열어도 똑같은 분석 결과를 볼 수 있다.

   [2026-12-04 개인정보 보호 개선 — docs/SHARE_PRIVACY_REVIEW.md]
   예전에는 버튼을 누르는 즉시 아무 안내 없이 얼굴 사진이 서버에
   올라갔고, 보관 기간·삭제 방법·올린 사람 정보가 없었다. 그래서
   - 공유할 때마다 안내 모달(#shareModal)을 먼저 띄우고, [동의하고
     링크 만들기]를 눌렀을 때만 업로드한다. AI 합성 동의(Gemini
     전송)와는 별개라서 그 동의 기록을 보지도, 남기지도 않는다.
     공유는 누를 때마다 새 공개 링크가 생기므로 매번 묻는다.
   - 링크 공유는 로그인 사용자만 (ownerUid로 본인 삭제를 하기 위함).
     비로그인은 서버에 올리지 않는 이미지 공유만 쓸 수 있다.
   - 문서에 expiresAt(7일 후)을 넣는다. 화면에서 만료를 직접 확인하고,
     실제 삭제는 Firestore TTL 정책이 맡는다(콘솔 설정 필요).
   - 타임아웃/창 닫기로 포기한 업로드는 나중에 서버에 도착해도
     바로 지우도록 delete를 함께 보낸다.
   ----------------------------------------------------- */

// 링크 공유 사용 여부. 2026-12-04 기준 프로젝트의 Firestore가 꺼져 있고
// 켜지 않기로 결정했다(얼굴 사진을 서버에 보관하지 않기 위해). 켜져 있지
// 않은데 [링크 만들기]를 보여주면 누를 때마다 실패만 하므로, false인 동안은
// 안내 모달 없이 바로 기기 내 이미지 공유로 진행한다.
// Firestore 생성·firestore.rules 배포·TTL 설정을 마친 뒤에만 true로 바꾼다.
const SHARE_LINK_ENABLED = false;

const SHARE_COLLECTION = "sharedResults";
const SHARE_TTL_DAYS = 7;
const SHARE_NOTICE_VERSION = "2026-12-04-v1";
const SHARE_WRITE_TIMEOUT_MS = 8000;

let shareConsentState = "none"; // none / agreed / cancelled (이번 공유 1회에 대한 상태)
let shareRequestSeq = 0;        // 창을 닫으면 증가 → 진행 중이던 업로드는 "포기"로 판단
let lastShareId = null;
let lastShareUrl = null;

// 받는 사람 화면 상태 — 공유받은 사진으로 다시 공유하거나 AI 합성(Gemini
// 전송)을 하지 못하게 막는 데 쓴다. 내 사진을 새로 올리면 해제된다.
let isViewingSharedResult = false;
let viewingSharedId = null;
let viewingSharedOwnerUid = null;

function getShareShapeName(){
  return document.getElementById("faceShapeResult").innerText || "";
}

async function shareResult(){

  if(!currentImage || !faceLandmarks){
    alert("먼저 분석을 완료해주세요!");
    return;
  }

  if(isViewingSharedResult){
    alert("다른 사람이 공유한 결과는 다시 공유할 수 없어요. 내 사진을 올려 분석하면 공유할 수 있어요.");
    return;
  }

  // 링크 공유를 끈 상태에서는 서버로 보내는 선택지가 없으므로 안내 없이
  // 바로 기존 이미지 공유로 간다 (클릭 직후라 navigator.share도 허용됨).
  if(!SHARE_LINK_ENABLED){
    await shareResultAsImageFallback(getShareShapeName());
    return;
  }

  // 여기서는 안내만 띄운다. 업로드는 agreeShareConsent()에서만 일어난다.
  showShareConsentView();
}

function showShareConsentView(){

  shareConsentState = "none";

  const loggedIn = !!auth.currentUser;

  const loginNotice = document.getElementById("shareLoginNotice");
  loginNotice.textContent =
  "링크 공유는 로그인 후 이용할 수 있어요. 로그인하지 않아도 이미지로 공유할 수 있어요.";
  loginNotice.style.display =
  loggedIn ? "none" : "block";

  const agreeBtn = document.getElementById("shareAgreeBtn");
  agreeBtn.disabled = !loggedIn;
  agreeBtn.style.opacity = loggedIn ? "" : "0.45";

  document.getElementById("shareConsentView").style.display = "block";
  document.getElementById("shareDoneView").style.display = "none";
  document.getElementById("shareModal").style.display = "flex";
}

function cancelShareConsent(){
  // 취소 시에는 어떤 네트워크 요청도 보내지 않는다. 분석 결과는 그대로.
  shareConsentState = "cancelled";
  closeShareModal();
}

function closeShareModal(){

  if(document.getElementById("shareConsentView").style.display !== "none" && shareConsentState !== "agreed"){
    shareConsentState = "cancelled";
  }

  // 링크를 만드는 중에 닫으면 그 업로드는 포기한 것으로 보고,
  // createShareLink()가 완료 시점에 문서를 지운다.
  shareRequestSeq++;

  document.getElementById("shareModal").style.display = "none";
}

async function shareWithoutUpload(){
  // 서버로 보내지 않는 기존 방식(기기에서 결과 이미지 생성 → 공유/다운로드)
  shareConsentState = "cancelled";
  closeShareModal();
  await shareResultAsImageFallback(getShareShapeName());
}

function agreeShareConsent(){

  if(!auth.currentUser){
    // 버튼이 비활성이라 보통 올 수 없지만, 안내를 보는 사이 로그아웃된 경우 대비
    alert("링크 공유는 로그인 후 이용할 수 있어요.");
    showShareConsentView();
    return;
  }

  if(!currentImage || !faceLandmarks || isViewingSharedResult){
    closeShareModal();
    return;
  }

  shareConsentState = "agreed";
  createShareLink();
}

function isShareExpired(data){
  // expiresAt이 없는 문서(개선 전 방식으로 만들어진 문서)는 보관 기간을
  // 알 수 없으므로 만료된 것으로 취급해 사진을 보여주지 않는다.
  if(!data || !data.expiresAt || typeof data.expiresAt.toMillis !== "function"){
    return true;
  }
  return data.expiresAt.toMillis() <= Date.now();
}

function formatShareExpiry(ms){
  const d = new Date(ms);
  const pad = (n)=> String(n).padStart(2, "0");
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// 사진을 서버(Firestore)에 올리는 유일한 함수. 동의·로그인을 한 번 더 확인한다.
async function createShareLink(){

  if(!SHARE_LINK_ENABLED || shareConsentState !== "agreed" || !auth.currentUser || !currentImage || isViewingSharedResult){
    return;
  }

  const mySeq = ++shareRequestSeq;

  const statusText = document.getElementById("shareStatus");
  const linkArea = document.getElementById("shareLinkArea");

  document.getElementById("shareConsentView").style.display = "none";
  document.getElementById("shareDoneView").style.display = "block";
  linkArea.style.display = "none";
  statusText.textContent = "링크를 만드는 중이에요...";

  let docRef = null;
  let expiresAtMs = 0;

  try{

    const thumbImage = await buildThumbnailDataUrl(currentImage);

    // add() 대신 ID를 먼저 만들고 set() 한다. 그래야 타임아웃으로
    // 포기했는데 나중에 서버에 도착한 문서를 같은 ID로 지울 수 있다.
    // (예전 add()는 타임아웃 후에도 SDK가 계속 재시도해서, 사용자는
    //  링크도 모르는 사진이 서버에 남을 수 있었다.)
    docRef = db.collection(SHARE_COLLECTION).doc();

    expiresAtMs = Date.now() + SHARE_TTL_DAYS * 24 * 60 * 60 * 1000;

    const setPromise = docRef.set({
      image: thumbImage,
      gender: gender,
      hairLength: document.getElementById("hairLengthSelect").value,
      style: document.getElementById("styleSelect").value,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      expiresAt: firebase.firestore.Timestamp.fromMillis(expiresAtMs),
      ownerUid: auth.currentUser.uid,
      noticeVersion: SHARE_NOTICE_VERSION
    });

    // Firestore가 꺼져 있거나 네트워크가 불안정하면 응답 없이 재시도만
    // 계속할 수 있어서 무한정 기다리지 않도록 타임아웃을 건다.
    const timeoutPromise = new Promise((_, reject)=>{
      setTimeout(()=> reject(new Error("firestore-timeout")), SHARE_WRITE_TIMEOUT_MS);
    });

    await Promise.race([setPromise, timeoutPromise]);

  }
  catch(error){

    console.error("공유 링크 업로드 실패:", error);
    discardShareDoc(docRef);

    if(mySeq !== shareRequestSeq) return; // 이미 창을 닫음

    statusText.textContent =
    "공유 링크를 만들지 못했어요. 서버에 올리지 않고 이미지로 공유할 수 있어요.";

    // 자동으로 이미지 공유를 띄우지 않고 버튼을 다시 보여준다 — 8초를
    // 기다린 뒤에는 브라우저가 navigator.share()를 막을 수 있어서다.
    showShareConsentView();
    document.getElementById("shareLoginNotice").style.display = "block";
    document.getElementById("shareLoginNotice").textContent =
    "공유 링크를 만들지 못했어요. 아래 [서버에 올리지 않고 이미지로 공유]를 이용해 주세요.";
    return;

  }

  if(mySeq !== shareRequestSeq){
    // 업로드 중에 사용자가 창을 닫았다 → 링크를 전달받지 못했으니 지운다.
    discardShareDoc(docRef);
    return;
  }

  lastShareId = docRef.id;
  lastShareUrl =
  `${location.origin}${location.pathname}?shared=${docRef.id}#analyze`;

  statusText.textContent =
  "공유 링크를 만들었어요. 이 링크를 받은 사람은 누구나 결과를 볼 수 있어요.";

  document.getElementById("shareLinkInput").value = lastShareUrl;
  document.getElementById("shareExpiryText").textContent =
  `${formatShareExpiry(expiresAtMs)}까지 열 수 있어요. 그 뒤에는 자동으로 삭제돼요.`;

  linkArea.style.display = "block";
}

// 포기한 업로드 정리. Firestore SDK는 같은 문서에 대한 쓰기를 순서대로
// 보내므로, set이 늦게 도착해도 그 뒤에 delete가 적용된다.
function discardShareDoc(docRef){
  if(!docRef) return;
  docRef.delete().catch((error)=>{
    console.warn("포기한 공유 문서를 지우지 못했습니다.", error);
  });
}

async function sendShareLink(){

  if(!lastShareUrl) return;

  const shareData = {
    title:"Hair Style Finder 분석 결과",
    text:`내 얼굴형은 ${getShareShapeName()}! 어울리는 헤어스타일을 확인해보세요.`,
    url: lastShareUrl
  };

  // 버튼을 누른 직후에 호출하므로 navigator.share가 사용자 동작으로 인정된다.
  if(navigator.share){

    try{
      await navigator.share(shareData);
    }
    catch(error){
      // 사용자가 공유를 취소한 경우(AbortError)는 정상 흐름이라 무시
      if(error.name !== "AbortError"){
        console.error(error);
      }
    }

    return;
  }

  if(navigator.clipboard && navigator.clipboard.writeText){

    navigator.clipboard.writeText(lastShareUrl)
      .then(()=> alert("공유 링크가 복사되었습니다!"))
      .catch(()=> alert(`공유 링크: ${lastShareUrl}`));

  }
  else{

    alert(`공유 링크: ${lastShareUrl}`);

  }
}

async function deleteMyShare(shareId){

  if(!shareId) return;

  if(!auth.currentUser){
    alert("공유 링크 삭제는 링크를 만든 계정으로 로그인한 뒤 할 수 있어요.");
    return;
  }

  if(!confirm("이 공유 링크를 삭제할까요?\n삭제하면 링크를 받은 사람도 더 이상 사진과 결과를 볼 수 없어요.")){
    return;
  }

  try{

    const timeoutPromise = new Promise((_, reject)=>{
      setTimeout(()=> reject(new Error("firestore-timeout")), SHARE_WRITE_TIMEOUT_MS);
    });

    await Promise.race([
      db.collection(SHARE_COLLECTION).doc(shareId).delete(),
      timeoutPromise
    ]);

  }
  catch(error){
    console.error("공유 링크 삭제 실패:", error);
    alert("공유 링크를 삭제하지 못했어요. 잠시 후 다시 시도해주세요.");
    return;
  }

  if(shareId === lastShareId){
    lastShareId = null;
    lastShareUrl = null;
    document.getElementById("shareLinkArea").style.display = "none";
    document.getElementById("shareStatus").textContent = "공유 링크를 삭제했어요.";
  }

  if(shareId === viewingSharedId){
    document.getElementById("sharedViewDeleteBtn").style.display = "none";
  }

  alert("공유 링크를 삭제했어요.");
}

/* 받는 사람 화면 진입/해제 */
function enterSharedResultView(shareId, ownerUid){
  isViewingSharedResult = true;
  viewingSharedId = shareId;
  viewingSharedOwnerUid = ownerUid || null;
  document.getElementById("sharedViewBanner").style.display = "block";
  refreshSharedViewOwnerButton();
}

function leaveSharedResultView(){

  if(!isViewingSharedResult) return;

  isViewingSharedResult = false;
  viewingSharedId = null;
  viewingSharedOwnerUid = null;
  document.getElementById("sharedViewBanner").style.display = "none";

  // 주소에 ?shared=가 남아 있으면 새로고침 때 공유자 사진이 다시 열리므로 지운다.
  if(location.search.includes("shared=")){
    history.replaceState(null, "", location.pathname + location.hash);
  }
}

// 링크를 만든 본인이 자기 링크를 열었을 때만 [삭제] 버튼을 보여준다.
// 로그인 상태는 페이지 로드 직후 늦게 복원될 수 있어 상태 변화 때도 다시 확인.
function refreshSharedViewOwnerButton(){
  const btn = document.getElementById("sharedViewDeleteBtn");
  if(!btn) return;
  btn.style.display =
  isViewingSharedResult && viewingSharedOwnerUid && auth.currentUser && auth.currentUser.uid === viewingSharedOwnerUid
    ? "inline-block"
    : "none";
}

auth.onAuthStateChanged(()=> refreshSharedViewOwnerButton());

async function shareResultAsImageFallback(shapeName){

  const canvas = await captureResultCanvas();

  if(!canvas) return;

  const fileName = getResultFileName();

  canvas.toBlob(async (blob)=>{

    if(!blob){
      alert("이미지를 생성하는 중 오류가 발생했습니다.");
      return;
    }

    const file =
    new File([blob], fileName, { type:"image/png" });

    const shareData = {
      files:[file],
      title:"Hair Style Finder 분석 결과",
      text:`내 얼굴형은 ${shapeName}! 어울리는 헤어스타일을 확인해보세요.`
    };

    const canShareFile =
    navigator.canShare &&
    navigator.canShare({ files:[file] });

    if(canShareFile){

      try{
        await navigator.share(shareData);
      }
      catch(error){
        // 사용자가 공유를 취소한 경우(AbortError)는 정상 흐름이라 무시
        if(error.name !== "AbortError"){
          console.error(error);
        }
      }

      return;
    }

    // 파일 공유(Web Share API Level 2)를 지원하지 않는 환경
    // (대부분의 데스크톱 브라우저) → 이미지 다운로드로 대체
    const link =
    document.createElement("a");

    link.download = fileName;
    link.href = URL.createObjectURL(blob);
    link.click();

    alert("이 브라우저는 공유 기능을 지원하지 않아 이미지를 다운로드했습니다. 다운로드된 이미지로 직접 공유해주세요!");

  }, "image/png");
}

/* -----------------------------------------------------
   [결과 링크 저장] 다른 사람과 공유하는 용도가 아니라, "같은
   브라우저에서 나중에 다시 보기" 용도다. 서버에 저장하지 않고
   localStorage에 사진 원본 + 선택했던 옵션(성별/머리길이/스타일)만
   저장해두고, 그 링크로 들어오면 같은 사진으로 분석을 자동으로
   다시 돌려서 동일한 결과를 재현한다.
   최근 5개까지만 보관 — 사진을 base64로 들고 있어서 무한정
   쌓이면 localStorage 용량(보통 5~10MB)을 금방 채울 수 있음.
   ----------------------------------------------------- */

const SAVED_RESULT_PREFIX = "hsf_result_";
const SAVED_RESULT_INDEX_KEY = "hsf_result_ids";
const SAVED_RESULT_MAX = 5;
const SAVED_RESULT_THUMB_MAX_SIZE = 480;

/* 원본 사진을 그대로 저장하면 localStorage 용량(보통 5~10MB)을
   사진 한 장으로 다 써버릴 수 있다. 긴 변 기준
   SAVED_RESULT_THUMB_MAX_SIZE로 줄이고 JPEG로 재인코딩해서
   용량을 크게 낮춘다 — 저장용일 뿐 분석 정확도에는 영향 없음. */
function buildThumbnailDataUrl(sourceDataUrl){

  return new Promise((resolve, reject)=>{

    const img = new Image();

    img.onload = ()=>{

      const scale =
      Math.min(1, SAVED_RESULT_THUMB_MAX_SIZE / Math.max(img.naturalWidth, img.naturalHeight));

      const w = Math.round(img.naturalWidth * scale);
      const h = Math.round(img.naturalHeight * scale);

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;

      canvas.getContext("2d").drawImage(img, 0, 0, w, h);

      resolve(canvas.toDataURL("image/jpeg", 0.75));
    };

    img.onerror = reject;
    img.src = sourceDataUrl;
  });
}

async function saveResultLink(){

  if(!currentImage || !faceLandmarks){
    alert("먼저 분석을 완료해주세요!");
    return;
  }

  const id = String(Date.now());

  let thumbImage;

  try{
    thumbImage = await buildThumbnailDataUrl(currentImage);
  }
  catch(error){
    console.error(error);
    alert("사진을 저장용으로 압축하는 중 오류가 발생했습니다.");
    return;
  }

  const data = {
    image: thumbImage,
    gender: gender,
    hairLength: document.getElementById("hairLengthSelect").value,
    style: document.getElementById("styleSelect").value,
    savedAt: new Date().toISOString()
  };

  let ids = JSON.parse(
    localStorage.getItem(SAVED_RESULT_INDEX_KEY) || "[]"
  );

  try{

    ids.push(id);

    while(ids.length > SAVED_RESULT_MAX){
      const oldId = ids.shift();
      localStorage.removeItem(SAVED_RESULT_PREFIX + oldId);
    }

    localStorage.setItem(SAVED_RESULT_PREFIX + id, JSON.stringify(data));
    localStorage.setItem(SAVED_RESULT_INDEX_KEY, JSON.stringify(ids));

  }
  catch(error){

    console.error(error);

    // 용량 초과 등으로 실패하면, 방금 추가하려던 id가 인덱스에만
    // 남아 실제 데이터 없이 "빈 링크"가 되지 않도록 되돌린다.
    ids = ids.filter((x)=> x !== id);
    localStorage.setItem(SAVED_RESULT_INDEX_KEY, JSON.stringify(ids));

    alert("저장 공간이 부족해서 링크를 저장하지 못했습니다. 브라우저 저장공간을 정리한 뒤 다시 시도해주세요.");
    return;

  }

  const url =
  `${location.origin}${location.pathname}?saved=${id}#analyze`;

  if(navigator.clipboard && navigator.clipboard.writeText){

    navigator.clipboard.writeText(url)
      .then(()=> alert(`결과 링크가 복사되었습니다!\n이 브라우저에서 아래 주소로 들어오면 같은 결과를 다시 볼 수 있어요.\n\n${url}`))
      .catch(()=> alert(`결과 링크가 저장되었습니다. 아래 주소를 복사해두세요.\n\n${url}`));

  }
  else{

    alert(`결과 링크가 저장되었습니다. 아래 주소를 복사해두세요.\n\n${url}`);

  }
}

/* -----------------------------------------------------
   [결과 링크 복원] 주소에 ?saved=<id>(이 기기 localStorage) 또는
   ?shared=<id>(Firestore, 다른 사람이 공유한 링크)가 있으면,
   저장해둔 사진·옵션을 그대로 불러와 업로드 → 분석까지 자동으로
   재현한다. 페이지 맨 아래, 다른 함수들이 다 정의된 뒤에 실행.
   ----------------------------------------------------- */

async function restoreSavedResultFromUrl(){

  const params = new URLSearchParams(location.search);
  const savedId = params.get("saved");
  const sharedId = params.get("shared");

  if(!savedId && !sharedId) return;

  let data = null;

  if(savedId){

    const raw =
    localStorage.getItem(SAVED_RESULT_PREFIX + savedId);

    if(raw){
      try{
        data = JSON.parse(raw);
      }
      catch(error){
        console.error(error);
      }
    }

  }
  else if(sharedId){

    try{

      const doc =
      await db.collection("sharedResults").doc(sharedId).get();

      if(doc.exists){

        // TTL 자동 삭제는 만료 즉시 실행되지 않으므로(보통 수일 내),
        // 화면에서 만료 여부를 직접 확인해 지난 링크의 사진은 보여주지 않는다.
        const sharedData = doc.data();

        if(isShareExpired(sharedData)){
          alert("공유 기간(7일)이 지난 링크예요. 공유한 사람에게 새 링크를 요청해주세요.");
        }
        else{
          data = sharedData;
        }

      }
      else{
        alert("공유된 결과를 찾을 수 없습니다. 링크가 만료되었거나 잘못됐을 수 있어요.");
      }

    }
    catch(error){
      console.error(error);
      // 보안 규칙상 만료·삭제된 문서는 읽기 자체가 거부될 수 있어 같은 안내를 한다.
      alert("공유된 결과를 불러오지 못했습니다. 링크가 만료·삭제되었거나 잘못됐을 수 있어요.");
    }

  }

  if(!data) return;

  // 공유받은 사진으로는 재공유·AI 합성을 못 하게 받는 사람 화면으로 표시
  // (카드 렌더링 전에 설정해야 AI 합성 버튼이 처음부터 숨겨진다)
  if(sharedId){
    enterSharedResultView(sharedId, data.ownerUid);
  }

  showPage("analyzePage");
  setGender(data.gender === "male" ? "male" : "female");

  if(data.hairLength){
    document.getElementById("hairLengthSelect").value = data.hairLength;
  }

  if(data.style){
    document.getElementById("styleSelect").value = data.style;
  }

  const preview = document.getElementById("preview");
  const video = document.getElementById("camera");

  currentImage = data.image;
  preview.src = data.image;
  preview.style.display = "block";
  video.style.display = "none";

  const img = new Image();

  img.onload = async ()=>{

    try{
      await faceMesh.send({ image:img });
    }
    catch(error){
      console.error(error);
      alert("저장된 사진으로 얼굴을 다시 인식하지 못했습니다.");
      return;
    }

    if(!faceLandmarks){
      alert("저장된 사진에서 얼굴을 다시 인식하지 못했습니다.");
      return;
    }

    runRecommendation();

  };

  img.src = data.image;
}

/* ===== 초기화 ===== */

function resetPage(){

  leaveSharedResultView();

  currentImage = null;
  faceLandmarks = null;
  lastRecommend = [];
  lastSynthCandidates = [];
  aiSynthTarget = null;
  lastFaceShape = null;
  lastAiPreview = null;

  const preview = document.getElementById("preview");
  const video = document.getElementById("camera");

  preview.src = "";
  preview.style.display = "none";
  video.style.display = "block";

  document.getElementById("faceShapeResult").innerText = "-";
  document.getElementById("skinToneResult").innerText = "-";
  document.getElementById("genderResult").innerText = "-";
  document.getElementById("faceShapeConfidence").innerText = "분석 전";

  showResultTab("hair");

  document.getElementById("shapeVisualText").innerText =
  "분석 결과에 따라 얼굴형 실루엣이 표시됩니다.";

  document.getElementById("analysisReason").innerText =
  "사진을 업로드하고 분석을 시작하면 얼굴형 분석 이유가 표시됩니다.";

  document.getElementById("mainReason").innerText =
  "사진을 업로드하고 분석을 시작하면 추천 설명이 표시됩니다.";

  document.getElementById("skinToneDescription").innerText =
  "분석 전입니다.";

  document.getElementById("bestColorRow").innerHTML = "";
  document.getElementById("worstColorRow").innerHTML = "";

  document.getElementById("scoreResult").innerHTML =
  `<p class="empty-text">분석 전입니다.</p>`;

  document.getElementById("hairCards").innerHTML =
  `<p class="empty-text">추천 결과가 없습니다.</p>`;

  document.getElementById("worstHairCards").innerHTML =
  `<p class="empty-text">분석 후 표시됩니다.</p>`;

  document.getElementById("celebCards").innerHTML =
  `<p class="empty-text">추천 결과가 나오면 얼굴형별 연예인 예시가 표시됩니다.</p>`;

  const icon = document.getElementById("faceShapeIcon");
  icon.src = "";
  icon.style.display = "none";

  const measureCanvas = document.getElementById("measureCanvas");
  if(measureCanvas){
    measureCanvas.style.display = "none";
    measureCanvas.getContext("2d").clearRect(0, 0, measureCanvas.width, measureCanvas.height);
  }

  const measureLegend = document.getElementById("measureLegend");
  if(measureLegend) measureLegend.style.display = "none";
}

/* ===== 브라우저 뒤로가기 처리 ===== */

function handlePageByHash(){

  if(location.hash === "#login"){
    showPage("mainPage");
    openAuthModal("login");
  }
  else if(location.hash === "#analyze"){
    showPage("analyzePage");
  }
  else{
    showPage("mainPage");
  }

}

window.addEventListener("hashchange", handlePageByHash);
window.addEventListener("popstate", handlePageByHash);

restoreSavedResultFromUrl();