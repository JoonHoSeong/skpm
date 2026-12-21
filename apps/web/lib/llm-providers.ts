export const providers = {
  openai: { name: "OpenAI", url: "https://api.openai.com/v1", models: ["gpt-4o-mini", "gpt-4.1-mini"] },
  nvidia: { name: "NVIDIA NIM", url: "https://integrate.api.nvidia.com/v1", models: ["meta/llama-3.3-70b-instruct", "qwen/qwen4-35b-a3b", "z-ai/glm-5.3-flash"] },
  codex: { name: "Codex · OpenAI Responses API", url: "https://api.openai.com/v1/responses", models: ["gpt-6.2-sol", "gpt-6.3-astra"] },
  anthropic: { name: "Anthropic Claude", url: "https://api.anthropic.com/v1/messages", models: ["claude-haiku-4-5", "claude-sonnet-4-6"] },
  gemini: { name: "Google Gemini", url: "https://generativelanguage.googleapis.com/v1beta", models: ["gemini-3.1-flash-lite", "gemini-2.5-flash"] },
  litellm: { name: "LiteLLM", url: "", models: ["auto", "local/default"] },
  custom: { name: "OpenAI-compatible", url: "", models: [] }
} as const;

export type Provider = keyof typeof providers;
export const providerIds = Object.keys(providers) as Provider[];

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
