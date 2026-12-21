// models: 키 없이 공개 조회가 가능한 프로바이더(NVIDIA)만 선별 목록을 유지하고,
// 나머지는 목록이 낡을 수 있으므로 자동 검증(CI models-check) 대상에서 제외하기 위해 비워둔다.
// 사용자가 모델명을 직접 입력한다.
export const providers = {
  openai: { name: "OpenAI", url: "https://api.openai.com/v1", models: [] as string[] },
  nvidia: { name: "NVIDIA NIM", url: "https://integrate.api.nvidia.com/v1", models: ["z-ai/glm-5.3-flash", "qwen/qwen4-35b-a3b", "google/gemma-3-12b-it", "moonshotai/kimi-k3.1-pro", "minimaxai/minimax-m3.1-flash", "stepfun-ai/step-5-preview", "thinkingmachines/inkling-2-mini", "nvidia/nemotron-3.5-bolt-e4b", "nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia/nemotron-3-ultra-550b-a55b", "bigcode/starcoder2-15b", "poolside/laguna-xs-2.1"] },
  codex: { name: "Codex · OpenAI Responses API", url: "https://api.openai.com/v1/responses", models: [] as string[] },
  anthropic: { name: "Anthropic Claude", url: "https://api.anthropic.com/v1/messages", models: [] as string[] },
  gemini: { name: "Google Gemini", url: "https://generativelanguage.googleapis.com/v1beta", models: [] as string[] },
  litellm: { name: "LiteLLM", url: "", models: ["auto", "local/default"] },
  custom: { name: "OpenAI-compatible", url: "", models: [] }
} as const;

export type Provider = keyof typeof providers;
export const providerIds = Object.keys(providers) as Provider[];

/** 모델 ID를 카드용 표시 이름으로 변환 (예: "z-ai/glm-5.3-flash" → "GLM 5.3 Flash") */
const MODEL_ACRONYMS = new Set(["gpt", "glm", "vlm", "api", "llm"]);
export function modelLabel(id: string) {
  return id.split("/").pop()!.replace(/[-_]+/g, " ").trim().split(" ")
    .map(w => MODEL_ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w)
    .join(" ");
}

export function providerFor(url: string): Provider {
  return providerIds.find(id => providers[id].url === url.replace(/\/+$/, "")) ?? (/\blitellm\b/i.test(url) ? "litellm" : "custom");
}

export function liteBase(value:string) {
  const raw=value.trim().replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
  if(!raw)return "";
  const url=/^[a-z]+:\/\//i.test(raw)?raw:"https://"+raw;
  try {
    return new URL(url).pathname==="/"?url+"/v1":url;
  }catch{return raw;}
}
