import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {database} from "./database.mts";
import {liteBase,providerFor,providers,providerIds} from "../lib/llm-providers";
import {verifyConfig} from "../lib/llm-check";
import {readDelta} from "../lib/llm-stream";

for(const id of providerIds){
  test("provider request and text stream: "+id,async()=>{
    const preset=providers[id];
    const url=preset.url||(id==="litellm"?"https://example.org/litellm/v1":"https://example.org/v1");
    const input={provider:id,url,model:preset.models[0]??"test",apiKey:"secret",testOnly:true};
    const fail=async()=>assert.fail("unexpected database access");
    let called=false;
    const status=await verifyConfig(input,fail,fail,async (path,opts)=>{
      called=true;
      const headers=new Headers(opts?.headers);
      const body=JSON.parse(String(opts?.body));
      assert.equal(opts?.redirect,"error");
      assert.equal(providerFor(url),id);
      assert.ok(!String(path).includes(input.apiKey));
      let delta:unknown;
      if(id==="gemini"){
        assert.equal(path,url+"/models/"+input.model+":streamGenerateContent?alt=sse");
        assert.equal(headers.get("x-goog-api-key"),input.apiKey);
        assert.ok(body.contents[0].parts[0].text);
        delta={candidates:[{content:{parts:[{thought:true,text:"hidden"},{text:"OK"}]}}]};
      }else if(id==="anthropic"){
        assert.equal(path,url);
        assert.equal(headers.get("x-api-key"),input.apiKey);
        assert.ok(body.max_tokens);
        delta={type:"content_block_delta",delta:{type:"text_delta",text:"OK"}};
      }else{
        assert.equal(headers.get("authorization"),"Bearer secret");
        if(id==="codex"){
          assert.equal(path,url);
          assert.equal(body.store,false);
          assert.ok(body.input);
          delta={type:"response.output_text.delta",delta:"OK"};
        }else{
          assert.equal(path,url+"/chat/completions");
          assert.equal(body.model,input.model);
          delta={choices:[{delta:{content:"OK"}}]};
        }
      }
      assert.equal(readDelta(id,JSON.stringify(delta)).text,"OK");
      return new Response("data: "+JSON.stringify(delta)+"\n\n");
    });
    assert.ok(called);
    assert.equal(status,"ok");
  });
}

test("LiteLLM base URLs and provider substitution",async()=>{
  assert.equal(liteBase("gateway.example.org"),"https://gateway.example.org/v1");
  assert.equal(liteBase("https://gateway.example.org/proxy/v1/chat/completions"),"https://gateway.example.org/proxy/v1");
  const fail=async()=>assert.fail("unexpected access");
  assert.equal(await verifyConfig({provider:"nvidia",url:"https://example.org/v1",model:"test",apiKey:"secret"},fail,fail,fail),"url");
});

test("provider migration preserves legacy configurations and cascades deletes",t=>{
  const {sql}=database(t);
  sql.exec("INSERT INTO llm_configs VALUES ('tester','https://example.org/v1','m','encrypted','now')");
  const migration=readFileSync(new URL("../migrations/0004_llm_providers.sql",import.meta.url),"utf8");
  sql.exec(migration);
  sql.exec(migration);
  assert.equal(sql.prepare("SELECT provider FROM llm_configs LEFT JOIN llm_providers USING(username)").get()?.provider,null);
  sql.exec("INSERT INTO llm_providers VALUES ('tester','litellm');DELETE FROM llm_configs WHERE username='tester'");
  assert.equal(sql.prepare("SELECT * FROM llm_providers").get(),undefined);
});
