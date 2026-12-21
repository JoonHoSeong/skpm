import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {authorizedSync,audience} from "../lib/translation-auth";
import {translateBatch} from "../lib/translate-batch";

test("only signed sync runs from main can use the translation service",async()=>{
  const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
  const keys=async()=>[{...publicKey.export({format:"jwk"}),kid:"test"}];
  const encode=(obj:unknown)=>Buffer.from(JSON.stringify(obj)).toString("base64url");
  const issue=(changes={})=>{
    const body=encode({alg:"RS256",kid:"test"})+"."+encode({
      iss:"https://token.actions.githubusercontent.com",aud:audience,repository:"JoonHoSeong/skpm",
      ref:"refs/heads/main",workflow_ref:"JoonHoSeong/skpm/.github/workflows/sync-registry.yml@refs/heads/main",
      event_name:"schedule",exp:Date.now()/1000+120,nbf:Date.now()/1000-1,...changes
    });
    return "Bearer "+body+"."+sign("RSA-SHA256",Buffer.from(body),privateKey).toString("base64url");
  };
  assert.ok(await authorizedSync(issue(),keys));
  assert.ok(await authorizedSync(issue({event_name:"workflow_dispatch"}),keys));
  for(const claims of [{aud:"other"},{exp:1},{ref:"refs/heads/test"},{workflow_ref:"other"},{event_name:"pull_request"},{repository:"other"}]){
    assert.equal(await authorizedSync(issue(claims),keys),false);
  }
  assert.equal(await authorizedSync(issue().slice(0,-8),keys),false);
  assert.equal(await authorizedSync(null,keys),false);
});

test("translation accepts only bounded batches and keeps credentials server-side",async()=>{
  const cfg=async()=>({url:"https://example.org/v1",apiKey:"dummy-secret",model:"auto"});
  const body={lang:"ko",batch:["Review code"]};
  const result=await translateBatch(body,cfg,async (url,opts)=>{
    assert.equal(String(url),"https://example.org/v1/chat/completions");
    assert.equal(opts?.redirect,"error");
    assert.equal(new Headers(opts?.headers).get("Authorization"),"Bearer dummy-secret");
    return Response.json({choices:[{message:{content:'["코드 검토"]'}}]});
  });
  assert.deepEqual(await result.json(),["코드 검토"]);
  assert.equal((await translateBatch({...body,batch:Array(11).fill("text")},cfg)).status,400);
  assert.equal((await translateBatch({...body,url:"https://example.com"},cfg)).status,400);
  assert.equal((await translateBatch(body,async()=>null)).status,503);
  const failure=await translateBatch(body,cfg,async()=>new Response("dummy-secret",{status:500}));
  assert.equal(failure.status,502);
  assert.ok(!(await failure.text()).includes("dummy-secret"));
});
