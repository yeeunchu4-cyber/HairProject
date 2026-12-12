const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");
const { GoogleGenAI, Modality } = require("@google/genai");

admin.initializeApp();

const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");

// 로그인한 사용자만 호출할 수 있게 해서, 외부에서 무단으로 이 엔드포인트를
// 두드려 할당량·과금을 소진시키는 걸 막는다.
// (예전 주석의 "무료 할당량 하루 500장"은 사실과 달라 고침 — 2026-11-09
//  로그에서 이미지 모델의 무료 한도는 0으로 확인됨, 실제 한도는 결제 등급에 따름)
async function verifyUser(req) {
  const authHeader = req.get("Authorization") || "";
  const match = authHeader.match(/^Bearer (.+)$/);
  if (!match) {
    return null;
  }
  try {
    return await admin.auth().verifyIdToken(match[1]);
  } catch (error) {
    logger.warn("ID token verification failed", error);
    return null;
  }
}

// 업로드 사진 용량을 과도하게 큰 요청으로부터 보호 (비용/악용 방지).
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8MB

// 화면에서 받은 설명 문장을 프롬프트에 넣기 전에 정리한다. 길이를 제한해
// 이 엔드포인트가 임의의 긴 지시문 통로로 쓰이지 않게 한다.
function cleanText(value, maxLength) {
  if (typeof value !== "string") {
    return "";
  }
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

/* [2026-12-09] 프롬프트 v2

   실제 합성 결과 4장(히피펌 2회·언발란스컷·미디엄 C컬펌)에서 컬이
   촘촘하고 부피가 과하며, 단발이 둥글고 무거워 가발처럼 보였고, 스타일
   간 차이도 약했다. 참고 사진보다 글자 지시가 원인으로 보였다:
   - "눈에 띄게 달라져야" → 과장 유도  → 삭제, "한 번의 미용실 시술 정도"로
   - 홍보 문장(풍성한 컬, 턱 주변 볼륨) → 모양 설명(visual/core/adjustable)으로
   - 컬·부피 상한, 사실감(잔머리·헤어라인), 머리색·구도 유지 지시가 없었음
   - 얼굴형 맞춤 정보가 없었음 → 추천 근거(faceGuide)를 함께 받음
   Google 권장 방식대로 "바꿀 것 하나(머리) + 나머지는 그대로"를 명시한다.
   v1은 비교 기준으로 그대로 남겨 둔다 (promptVersion 없으면 v1). */
function buildPromptPartsV2({
  imageBase64, mimeType, styleImageBase64, styleImageMimeType,
  styleName, gender, styleVisual, styleCore, styleAdjustable, faceGuide
}) {
  const parts = [];
  const hasReference = !!styleImageBase64;
  const genderWord = gender === "male" ? "men's" : "women's";

  parts.push({
    inlineData: { mimeType: mimeType || "image/jpeg", data: imageBase64 }
  });
  parts.push({
    text:
      "Image 1 (above) is the PERSON photo. This is the only person who may appear in the result."
  });

  if (hasReference) {
    parts.push({
      inlineData: { mimeType: styleImageMimeType || "image/jpeg", data: styleImageBase64 }
    });
    parts.push({
      text:
        "Image 2 (above) is a HAIRSTYLE REFERENCE only. Use it only for the haircut's " +
        "outline and texture. Ignore the reference person's face, skin, makeup, clothing, " +
        "background and hair color, and ignore any text, logos or watermarks. Never put the " +
        "reference person's face in the result."
    });
  }

  const shapeLines = [];
  if (styleVisual) shapeLines.push(`Shape: ${styleVisual}.`);
  if (styleCore) shapeLines.push(`Core features that must stay clearly recognizable: ${styleCore}.`);

  const adaptLines = [];
  adaptLines.push(
    styleAdjustable
      ? `Fit it to this person by adjusting only these points: ${styleAdjustable}.`
      : "Fit it to this person with small adjustments only."
  );
  if (faceGuide) adaptLines.push(faceGuide);
  adaptLines.push(
    "Also suit the person's overall look, mood and apparent age as seen in Image 1. " +
    "Do not turn it into a different hairstyle."
  );
  if (hasReference) {
    adaptLines.push(
      "If Image 2 and this text disagree about length or curl strength, follow this text."
    );
  }

  parts.push({
    text: [
      "Edit Image 1: change ONLY the hair. Keep everything else exactly as in Image 1: the same " +
      "person and identity (face shape, jaw, eyes, nose, mouth, skin tone and natural skin " +
      "texture — do not reshape or slim the face, no skin smoothing, no beautification, no " +
      "makeup change), expression, head pose, camera angle, framing and crop, image aspect " +
      "ratio, background, clothing, accessories and lighting. Keep the person's own natural " +
      "hair color.",
      "",
      `Target hairstyle: "${styleName}", a ${genderWord} hairstyle as done in Korean hair salons.`,
      ...shapeLines,
      ...adaptLines,
      "",
      "Style direction: a current, natural Korean salon result of the kind people in their " +
      "twenties actually wear day to day — healthy, soft hair with natural movement. Not dated, " +
      "not over-styled, not costume-like, not a stage or photo-shoot look.",
      "",
      "Restraint: keep curls and waves soft and loose — large C- or S-shaped bends, never tight " +
      "ringlets, crimped texture or an afro shape; if the core features need curls, keep them " +
      "soft and airy. Keep overall volume moderate and close to the head; no puffy, round or " +
      "heavy mass. Bobs and short cuts have a light outline with soft movement at the ends, " +
      "never a solid dome or helmet. Men's styles have a natural matte texture, not wet gel or " +
      "stiff spikes.",
      "",
      "Realism: realistic individual strands and a few flyaways, natural hair density, layers " +
      "that blend gradually with no visible steps, a natural hairline with fine baby hairs at " +
      "the forehead and temples, hair sitting correctly around the ears, neck and shoulders, " +
      "consistent shadows and lighting. No wig-like look, no hard cut-out edges, no halo " +
      "around the head.",
      "",
      // [2026-12-09 v2.1] v2 히피펌 실제 결과: 컬 과장은 사라졌지만 웨이브가
      // 같은 크기·간격으로 반복돼 무늬처럼 보였고, 머리만 원본 사진보다
      // 선명·매끈해 따로 붙인 티가 났다 → 불규칙성·사진 질감 일치·"시술 며칠 후" 상태를 지시.
      "Natural irregularity: waves and curls vary in size and direction from strand group to " +
      "strand group, with some pieces almost straight — never a uniform, repeating pattern. " +
      "Near the roots the hair falls naturally like the person's own hair, and the texture " +
      "begins gradually. Show the hair as it looks a few days after a salon visit, casually " +
      "worn, not freshly set or blow-dried for a photo shoot.",
      "",
      "Photo match: the hair must match Image 1's lighting, color cast, white balance, " +
      "sharpness, blur, noise and grain, so it looks captured by the same camera in the same " +
      "moment. The hair must not look sharper, cleaner, glossier or more polished than the " +
      "rest of the photo, and must not look painted or rendered.",
      "",
      `Amount of change: the result must clearly read as "${styleName}", but look like the ` +
      "result of one realistic salon visit, not a dramatic transformation.",
      "",
      "Output one photorealistic photo of the same person from Image 1."
    ].join("\n")
  });

  return parts;
}

exports.synthesizeHairstyle = onRequest(
  {
    cors: [
      "https://yeeunchu4-cyber.github.io",
      /^http:\/\/localhost(:\d+)?$/,
      /^http:\/\/192\.168\.\d+\.\d+(:\d+)?$/
    ],
    secrets: [GEMINI_API_KEY],
    region: "us-central1",
    memory: "512MiB",
    timeoutSeconds: 60
  },
  async (req, res) => {

    if (req.method !== "POST") {
      res.status(405).json({ error: "POST 요청만 허용됩니다." });
      return;
    }

    const user = await verifyUser(req);
    if (!user) {
      res.status(401).json({ error: "로그인이 필요합니다." });
      return;
    }

    const {
      imageBase64,
      mimeType,
      styleName,
      styleDescription,
      styleImageBase64,
      styleImageMimeType,
      promptVersion,
      gender,
      styleVisual,
      styleCore,
      styleAdjustable,
      faceGuide
    } = req.body || {};

    // promptVersion이 없으면(예전 화면 코드) 기존 v1 그대로 처리한다.
    const isV2 = promptVersion === "v2";

    if (!imageBase64 || typeof imageBase64 !== "string") {
      res.status(400).json({ error: "imageBase64가 필요합니다." });
      return;
    }

    if (imageBase64.length > MAX_IMAGE_BYTES * 1.4) { // base64는 원본보다 약 1.37배 커짐
      res.status(400).json({ error: "이미지 용량이 너무 큽니다." });
      return;
    }

    if (!styleName) {
      res.status(400).json({ error: "styleName이 필요합니다." });
      return;
    }

    try {

      const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY.value() });

      // 참고 사진을 같이 넣으니 Gemini가 "어느 쪽 얼굴을 써야 하는지"
      // 혼동해서, 참고 사진 속 모델을 거의 그대로 돌려주는 사고가
      // 있었다(= 사용자 얼굴이 아예 사라짐). 역할을 아주 명시적으로
      // 분리해서 지시한다: 1) 사용자 사진을 먼저 주고 "이 얼굴이
      // 결과물의 얼굴"이라고 못박는다. 2) 참고 사진은 "헤어스타일
      // 모양만 베끼고, 이 사진 속 사람의 얼굴·정체성은 완전히
      // 무시하라"고 따로 못박는다.
      const requestParts = isV2
        ? buildPromptPartsV2({
          imageBase64,
          mimeType,
          styleImageBase64,
          styleImageMimeType,
          styleName: cleanText(styleName, 40),
          gender: gender === "male" ? "male" : "female",
          styleVisual: cleanText(styleVisual, 400),
          styleCore: cleanText(styleCore, 200),
          styleAdjustable: cleanText(styleAdjustable, 200),
          faceGuide: cleanText(faceGuide, 300)
        })
        : [];

      // ↓ v1 (2026-11-10 배포본과 같은 프롬프트, 비교 기준으로 보존)
      if (!isV2) {

        requestParts.push({
          inlineData: { mimeType: mimeType || "image/jpeg", data: imageBase64 }
        });

        requestParts.push({
          text:
            `[인물 사진] 위 사진 속 사람이 결과물에 나와야 할 유일한 인물이다. ` +
            `이 사람의 얼굴 생김새, 피부, 표정, 배경, 옷은 그대로 유지해야 한다.`
        });

        if (styleImageBase64) {
          requestParts.push({
            inlineData: { mimeType: styleImageMimeType || "image/jpeg", data: styleImageBase64 }
          });
          requestParts.push({
            text:
              `[스타일 참고 사진] 위 사진은 "${styleName}" 헤어스타일이 어떤 모양인지 ` +
              `보여주기 위한 참고용일 뿐이다. 이 사진 속 사람의 얼굴, 피부, 정체성은 ` +
              `완전히 무시해라 — 절대로 이 사진 속 인물을 결과물에 사용하지 마라. ` +
              `오직 머리카락의 길이, 컬/웨이브 모양, 전체 실루엣만 참고해라.`
          });
        }

        requestParts.push({
          text:
            `이제 [인물 사진] 속 그 사람의 얼굴을 그대로 유지한 채, 머리 스타일만 ` +
            `"${styleName}"(${styleDescription || ""}) 스타일로 바꾼 사진 한 장을 만들어줘. ` +
            `결과물의 얼굴은 반드시 [인물 사진] 속 얼굴과 동일한 사람이어야 하고, ` +
            `[스타일 참고 사진] 속 사람으로 바뀌면 안 된다. 원래 머리와 비슷한 수준으로 ` +
            `애매하게 남겨두지 말고, 길이·질감·전체 형태가 눈에 띄게 달라져야 해. ` +
            `사진 전체가 사실적인 한 장의 인물 사진처럼 보여야 해.`
        });

      }

      // 비교 테스트용으로 버전·스타일·처리 시간만 남긴다 (사진·설명 문장은 기록하지 않음).
      const startedAt = Date.now();

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash-image",
        contents: [
          {
            role: "user",
            parts: requestParts
          }
        ],
        config: {
          responseModalities: [Modality.IMAGE]
        }
      });

      const candidate = response?.candidates?.[0];
      const responseParts = candidate?.content?.parts || [];
      const imagePart = responseParts.find((part) => part.inlineData);

      logger.info("synthesizeHairstyle 완료", {
        promptVersion: isV2 ? "v2" : "v1",
        styleName: cleanText(styleName, 40),
        withReference: !!styleImageBase64,
        elapsedMs: Date.now() - startedAt,
        finishReason: candidate?.finishReason || null,
        hasImage: !!imagePart
      });

      if (!imagePart) {
        // 예전에는 응답 전체를 로그에 남겼는데, 원인 파악에 필요한 건
        // 종료 사유와 모델이 남긴 짧은 글뿐이라 그것만 남긴다.
        const textReply = responseParts
          .filter((part) => typeof part.text === "string")
          .map((part) => part.text)
          .join(" ")
          .slice(0, 300);
        logger.error("Gemini 응답에 이미지가 없음", {
          finishReason: candidate?.finishReason || null,
          blockReason: response?.promptFeedback?.blockReason || null,
          textReply
        });
        res.status(502).json({ error: "이미지 생성에 실패했습니다. 다시 시도해주세요." });
        return;
      }

      res.status(200).json({
        imageBase64: imagePart.inlineData.data,
        mimeType: imagePart.inlineData.mimeType || "image/png"
      });

    } catch (error) {
      logger.error("synthesizeHairstyle 오류", error);
      // 2026-11-09 로그의 실패는 Gemini 사용 한도(429)였는데 화면에는
      // "서버 오류"로만 보였다. 한도 초과는 따로 알려 준다.
      const status = error?.status || error?.code;
      const message = String(error?.message || "");
      if (status === 429 || /RESOURCE_EXHAUSTED|\b429\b/.test(message)) {
        res.status(429).json({ error: "지금은 AI 합성 요청이 많아요. 잠시 후 다시 시도해주세요." });
        return;
      }
      res.status(500).json({ error: "서버 오류로 합성에 실패했습니다." });
    }

  }
);
