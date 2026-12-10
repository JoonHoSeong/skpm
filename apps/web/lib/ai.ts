/**
 * Chrome 내장 AI (Prompt API / Gemini Nano) 공유 모듈 — 클라이언트 전용
 * AI 검색과 한국어 번역이 함께 사용한다.
 */

export type AIStatus =
  | "checking"
  | "available" // 사용 가능
  | "downloading" // 모델 다운로드 중
  | "downloadable" // API 있음, 모델 다운로드 필요
  | "flag-off" // Chrome 138+ 인데 API 없음 → 설정/플래그 꺼짐
  | "old-chrome" // Chrome 이지만 < 138
  | "not-chrome" // Chrome 이 아닌 브라우저
  | "insecure" // https/localhost 아님
  | "unavailable"; // 기타 사유

export const MIN_CHROME = 138;

interface AILanguageModel {
  availability?: () => Promise<string>;
  create?: (opts?: {
    initialPrompts?: { role: string; content: string }[];
  }) => Promise<{
    prompt: (q: string) => Promise<string>;
  }>;
}

declare global {
  interface Window {
    LanguageModel?: AILanguageModel;
    ai?: { languageModel?: AILanguageModel };
  }
}

function getModel(): AILanguageModel | undefined {
  return window.LanguageModel ?? window.ai?.languageModel;
}

export function browserInfo(): { isChrome: boolean; version: number } {
  const ua = navigator.userAgent;
  // Chrome 본체만 (Edge, Opera, Whale 등 Chromium 계열 제외)
  const isChrome =
    /Chrome\/\d+/.test(ua) && !/Edg\//.test(ua) && !/OPR\//.test(ua) && !/Whale\//.test(ua);
  const m = ua.match(/Chrome\/(\d+)/);
  return { isChrome, version: m ? parseInt(m[1], 10) : 0 };
}

export async function detectAI(): Promise<AIStatus> {
  if (typeof window === "undefined") return "checking";
  // 1. 보안 컨텍스트 요구 (localhost 는 예외적으로 허용)
  if (!window.isSecureContext) return "insecure";

  // 2. 브라우저 확인
  const { isChrome, version } = browserInfo();
  if (!isChrome) return "not-chrome";
  if (version > 0 && version < MIN_CHROME) return "old-chrome";

  // 3. API 노출 확인 — 138+ 인데 없으면 설정(플래그)이 꺼져 있는 것
  const model = getModel();
  if (!model) return "flag-off";

  // 4. 모델 상태 확인
  try {
    if (model.availability) {
      const a = (await model.availability()) as AIStatus;
      return a === "unavailable" ? "flag-off" : a;
    }
  } catch {
    return "flag-off";
  }
  return "unavailable";
}

type AISession = Awaited<ReturnType<NonNullable<AILanguageModel["create"]>>>;
let cachedSession: AISession | null = null;

export async function getAISession(): Promise<AISession | null> {
  if (cachedSession) return cachedSession;
  const model = getModel();
  if (!model?.create) return null;
  cachedSession = await model.create();
  return cachedSession;
}

/**
 * 스킬 설명 묶음을 한국어로 번역 (Chrome 내장 AI, 로컬 처리)
 * 실패 시 null 반환 — 호출부는 원문을 그대로 보여주면 된다.
 */
export async function translateBatch(texts: string[]): Promise<string[] | null> {
  const session = await getAISession();
  if (!session) return null;
  try {
    const res = await session.prompt(
      "Translate each skill description into concise Korean (keep technical terms like React, Git, PDF as-is). " +
        'Input is a JSON array of strings. Reply ONLY with a JSON array of translated strings, same order and length. Input: ' +
        JSON.stringify(texts)
    );
    const json = res.slice(res.indexOf("["), res.lastIndexOf("]") + 1);
    const parsed = JSON.parse(json) as unknown[];
    if (!Array.isArray(parsed) || parsed.length !== texts.length) return null;
    return parsed.map((t) => String(t));
  } catch {
    return null;
  }
}
