import type { LlmConfig } from "./auth";
import { providerFor, type Provider } from "./llm-providers";

export interface ChatTurn { role: "user" | "assistant"; content: string; }

/** 멀티턴 대화 요청 (헬프 어시스턴트 등) */
export function requestChat(cfg:LlmConfig, system:string, turns:ChatTurn[], signal:AbortSignal, request=fetch) {
  const {model, apiKey} = cfg;
  const base = cfg.url.replace(/\/+$/, "");
  const headers:Record<string,string> = {"Content-Type":"application/json",Accept:"text/event-stream"};
  let url = base;
  let body:object;
  switch (providerFor(base)) {
    case "codex":
      headers.Authorization = "Bearer " + apiKey;
      body = {model, instructions:system, input:turns.map(t=>({role:t.role, content:t.content})), stream:true, store:false};
      break;
    case "anthropic":
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] = "2023-06-01";
      body = {model, system, messages:turns, max_tokens:1024, stream:true};
      break;
    case "gemini":
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(model)) throw Error("Invalid model ID");
      url += "/models/" + model + ":streamGenerateContent?alt=sse";
      headers["x-goog-api-key"] = apiKey;
      body = {systemInstruction:{parts:[{text:system}]}, contents:turns.map(t=>({role:t.role==="assistant"?"model":"user",parts:[{text:t.content}]}))};
      break;
    default:
      url += "/chat/completions";
      headers.Authorization = "Bearer " + apiKey;
      body = {model, stream:true, messages:[{role:"system",content:system},...turns]};
  }
  return request(url,{method:"POST",redirect:"error",signal,cache:"no-store",headers,body:JSON.stringify(body)});
}

export function requestModel(cfg:LlmConfig, system:string, prompt:string, signal:AbortSignal, request=fetch) {
  return requestChat(cfg, system, [{role:"user", content:prompt}], signal, request);
}

/** 스트림 청크 하나에서 본문/추론 텍스트를 추출 */
export function readDelta(provider:Provider, payload:string):{ text:string; reasoning:string } {
  const data = JSON.parse(payload);
  if(data.error || data.type==="response.failed") throw Error("Model stream failed");
  let text:unknown;
  let reasoning:unknown = "";
  switch(provider) {
    case "codex":
      text = data.type==="response.output_text.delta" ? data.delta : "";
      break;
    case "anthropic":
      if(data.type==="content_block_delta" && data.delta?.type==="thinking_delta") reasoning = data.delta.thinking ?? "";
      text = data.type==="content_block_delta" && data.delta?.type==="text_delta" ? data.delta.text : "";
      break;
    case "gemini":
      text = data.candidates?.[0]?.content?.parts?.map((p:{thought?:boolean;text?:string})=>p.thought?"":p.text??"").join("");
      reasoning = data.candidates?.[0]?.content?.parts?.map((p:{thought?:boolean;text?:string})=>p.thought?(p.text??""):"").join("");
      break;
    default: // OpenAI 호환 (NVIDIA 등 — 추론 모델은 delta.reasoning_content 사용)
      text = data.choices?.[0]?.delta?.content;
      reasoning = data.choices?.[0]?.delta?.reasoning_content;
  }
  return {
    text: typeof text==="string" ? text : "",
    reasoning: typeof reasoning==="string" ? reasoning : "",
  };
}
