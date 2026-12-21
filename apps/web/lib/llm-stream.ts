import type { LlmConfig } from "./auth";
import { providerFor, type Provider } from "./llm-providers";

export function requestModel(cfg:LlmConfig, system:string, prompt:string, signal:AbortSignal, request=fetch) {
  const {model, apiKey} = cfg;
  const base = cfg.url.replace(/\/+$/, "");
  const headers:Record<string,string> = {"Content-Type":"application/json",Accept:"text/event-stream"};
  let url = base;
  let body:object;
  switch (providerFor(base)) {
    case "codex":
      headers.Authorization = "Bearer " + apiKey;
      body = {model, instructions:system, input:prompt, stream:true, store:false};
      break;
    case "anthropic":
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] = "2023-06-01";
      body = {model, system, messages:[{role:"user",content:prompt}], max_tokens:256, stream:true};
      break;
    case "gemini":
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(model)) throw Error("Invalid model ID");
      url += "/models/" + model + ":streamGenerateContent?alt=sse";
      headers["x-goog-api-key"] = apiKey;
      body = {systemInstruction:{parts:[{text:system}]}, contents:[{role:"user",parts:[{text:prompt}]}]};
      break;
    default:
      url += "/chat/completions";
      headers.Authorization = "Bearer " + apiKey;
      body = {model, stream:true, messages:[{role:"system",content:system},{role:"user",content:prompt}]};
  }
  return request(url,{method:"POST",redirect:"error",signal,cache:"no-store",headers,body:JSON.stringify(body)});
}

export function readDelta(provider:Provider, payload:string):string {
  const data = JSON.parse(payload);
  if(data.error || data.type==="response.failed") throw Error("Model stream failed");
  let text:unknown;
  switch(provider) {
    case "codex":
      text = data.type==="response.output_text.delta" ? data.delta : "";
      break;
    case "anthropic":
      text = data.type==="content_block_delta" && data.delta?.type==="text_delta" ? data.delta.text : "";
      break;
    case "gemini":
      text = data.candidates?.[0]?.content?.parts?.map((p:{thought?:boolean;text?:string})=>p.thought?"":p.text??"").join("");
      break;
    default:
      text = data.choices?.[0]?.delta?.content;
  }
  return typeof text==="string" ? text : "";
}
