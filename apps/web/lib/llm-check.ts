import { providerFor, providers, liteBase } from "./llm-providers";
import { readDelta, requestModel } from "./llm-stream";
import type { LlmConfig } from "./auth";

export function endpoint(raw: string) {
  try {
    const url = new URL(raw.trim());
    const host = url.hostname.replace(/\.$/, "");
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
        !host.includes(".") || /^[\d.]+$/.test(host) || host.startsWith("[") ||
        /\.(localhost|internal|local)$/.test(host)) return null;
    return url.href.replace(/\/+$/, "");
  } catch { return null; }
}

export async function checkLlm(cfg: LlmConfig, request = fetch) {
  const base = endpoint(cfg.url);
  if (!base) return "url";
  const signal = AbortSignal.timeout(60000);
  try {
    const res = await requestModel({...cfg,url:base},"Reply with only OK.","Connection test",signal,request);
    if (!res.ok) {
      await res.body?.cancel();
      if ([401,403].includes(res.status)) return "auth";
      if (res.status === 429) return "quota";
      if ([400,404,422].includes(res.status)) return "model";
      return "upstream";
    }
    const reader = res.body?.getReader();
    if (!reader) return "format";
    const decoder = new TextDecoder();
    let buffer = "", size = 0;
    try {
      while (size < 65536) {
        const {value,done} = await reader.read();
        if (done) return "format";
        size += value.byteLength;
        if (size > 65536) return "format";
        const lines = (buffer + decoder.decode(value,{stream:true})).split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (payload === "[DONE]") return "format";
          const delta = readDelta(providerFor(base),payload);
          if (delta.text.trim() || delta.reasoning.trim()) return "ok";
        }
      }
      return "format";
    } finally { await reader.cancel().catch(()=>{}); }
  } catch (e) {
    if (signal.aborted || (e instanceof Error && e.name === "TimeoutError")) return "timeout";
    if (e instanceof SyntaxError) return "format";
    return new URL(base).hostname.endsWith(".ts.net") ? "tailscale" : "network";
  }
}

export async function verifyConfig(input: unknown, load:()=>Promise<LlmConfig|null>, save:(cfg:LlmConfig)=>Promise<{ok:boolean}>, request=fetch) {
  if (!input || typeof input !== "object") return "input";
  const {provider,url,model,apiKey,testOnly=false} = input as Record<string,unknown>;
  if(typeof url!=="string"||url.length>2048||typeof model!=="string"||!model.trim()||model.length>250||
    typeof apiKey!=="string"||apiKey.length>8192||typeof testOnly!=="boolean")return "input";
  const base = endpoint(provider==="litellm"?liteBase(url):url);
  if(!base)return "url";
  const inferred=providerFor(base);
  const selected=provider==="litellm"||provider==="custom"?provider:inferred;
  if(provider!==undefined && provider!==selected)return "url";
  if(selected!==inferred && !((selected==="litellm"||selected==="custom")&&(inferred==="litellm"||inferred==="custom")))return "url";
  if(base===providers.gemini.url && !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(model.trim()))return "model";
  let key=apiKey.trim();
  if(!key){
    const stored=await load();
    // Never send a stored key to an edited endpoint.
    if(!stored || endpoint(stored.url)!==base)return "key";
    key=stored.apiKey;
  }
  const cfg={provider:selected,url:base,model:model.trim(),apiKey:key};
  const result=await checkLlm(cfg,request);
  if(result!=="ok"||testOnly)return result;
  return (await save(cfg)).ok?"saved":"storage";
}
