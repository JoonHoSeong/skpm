import test from "node:test";
import assert from "node:assert/strict";
import {verifyConfig,checkLlm,endpoint} from "../lib/llm-check";

const cfg={url:"https://example.org/v1",model:"test",apiKey:"private"};
const load=async()=>cfg;
const success=async()=>new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n\n');

test("saved credentials stay bound to their endpoint and tests never write",async()=>{
  const input={...cfg,apiKey:"",testOnly:true};
  const fail=async()=>assert.fail("unexpected call");
  assert.equal(await verifyConfig(input,load,fail,async(url,init)=>{
    assert.equal(String(url),cfg.url+"/chat/completions");
    assert.equal(init?.redirect,"error");
    assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer private");
    return success();
  }),"ok");
  assert.equal(await verifyConfig({...input,url:"https://another.example/v1"},load,fail,fail),"key");
  for(const url of ["http://example.org","https://localhost","https://127.0.0.1","https://[::1]","https://name@host.com"])
    assert.equal(endpoint(url),null);
});
test("only working streaming configurations replace the stored key",async()=>{
  let writes=0;
  const save=async()=>{writes++;return {ok:true}};
  for(const [status,expected] of [[401,"auth"],[403,"auth"],[404,"model"],[429,"quota"],[500,"upstream"],[200,"format"]] as const){
    assert.equal(await verifyConfig(cfg,load,save,async()=>new Response("invalid",{status})),expected);
  }
  assert.equal(writes,0);
  assert.equal(await verifyConfig(cfg,load,save,success),"saved");
  assert.equal(writes,1);
});
test("unreachable Tailscale and timeout have distinct messages",async()=>{
  assert.equal(await checkLlm({...cfg,url:"https://nas.example.ts.net"},async()=>{throw Error()}),"tailscale");
  assert.equal(await checkLlm(cfg,async()=>{throw new DOMException("","TimeoutError")}),"timeout");
});
