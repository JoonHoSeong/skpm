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
  const signal = AbortSignal.timeout(20000);
  try {
    const res = await request(base + "/chat/completions", {
      method: "POST", redirect: "error", signal, cache: "no-store",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.apiKey },
      body: JSON.stringify({
        model: cfg.model, temperature: 0, stream: true,
        messages: [{role:"system",content:"Reply with only OK."},{role:"user",content:"Connection test"}]
      })
    });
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
          const delta = JSON.parse(payload).choices?.[0]?.delta?.content;
          if (typeof delta === "string" && delta.trim()) return "ok";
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
  const {url,model,apiKey,testOnly=false} = input as Record<string,unknown>;
  if(typeof url!=="string"||url.length>2048||typeof model!=="string"||!model.trim()||model.length>250||
    typeof apiKey!=="string"||apiKey.length>8192||typeof testOnly!=="boolean")return "input";
  const base = endpoint(url);
  if(!base)return "url";
  let key=apiKey.trim();
  if(!key){
    const stored=await load();
    // Never send a stored key to an edited endpoint.
    if(!stored || endpoint(stored.url)!==base)return "key";
    key=stored.apiKey;
  }
  const cfg={url:base,model:model.trim(),apiKey:key};
  const result=await checkLlm(cfg,request);
  if(result!=="ok"||testOnly)return result;
  return (await save(cfg)).ok?"saved":"storage";
}
