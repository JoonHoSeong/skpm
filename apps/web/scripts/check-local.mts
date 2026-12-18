import assert from "node:assert/strict";
import fs from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Feed,keyOf,verifyArtifact} from "@skillbrew/registry/v2";
import {context} from "../../../packages/cli/src/engine/transaction.ts";
import {registryOrigin} from "../../../packages/cli/src/engine/network.ts";
import {bundledMeta,createResolver} from "../../../packages/cli/src/engine/resolver.ts";
import {plan,execute,installed} from "../../../packages/cli/src/engine/planner.ts";

const port=Number(process.argv[2]??18789);
assert.ok(Number.isInteger(port)&&port>1023&&port<65536);
const base="http://127.0.0.1:"+port;
const fetchLocal=globalThis.fetch;
async function get(path:string){
  const r=await fetchLocal(base+path,{redirect:"error",signal:AbortSignal.timeout(15000)});
  assert.equal(r.status,200,path+" "+r.status);
  return r;
}
for(const path of ["/","/catalog","/settings","/guide","/robots.txt","/sitemap.xml","/skillbrew.svg"]){
  const r=await get(path);
  assert.ok((await r.text()).length>20,path);
}
const {skills,meta}=await (await get("/api/library")).json();
assert.ok(skills.length>0);
assert.deepEqual(verifyArtifact(meta,await (await get("/api/meta")).json()),bundledMeta());
const ws=await (await get("/api/catalog")).json();
assert.equal(ws.role,"guest");
assert.deepEqual(ws.drafts,[]);
const feed=Feed.parse(await (await get("/api/registry")).json());
assert.deepEqual(ws.feed,feed);
const temp=fs.mkdtempSync(join(tmpdir(),"skb-web-e2e-"));
try{
  const ctx=context(fs.mkdirSync(join(temp,"project"),{recursive:true}),fs.mkdirSync(join(temp,"home"),{recursive:true}));
  globalThis.fetch=async url=>{
    const parsed=new URL(String(url));
    assert.equal(parsed.origin,registryOrigin);
    assert.match(parsed.pathname,/^\/api\/registry(?:\/[a-f0-9]{64})?$/);
    return get(parsed.pathname);
  };
  const resolver=createResolver(ctx,{online:true,dryRun:true});
  for(const m of feed.releases){
    assert.equal(verifyArtifact(m,await (await get(m.url)).json()).version,m.version);
    if(m.kind!=="agent"||!m.targets.includes("codex"))continue;
    const p=await plan(ctx,[{ref:keyOf(m),kind:m.kind,target:"codex",scope:"project",action:"add",channel:m.channel}],resolver.resolve);
    assert.equal(p.items.at(-1)?.digest,m.digest);
    if(m.id==="review-helper-copy"&&m.source.startsWith("personal-")&&!m.dependencies.length){
      execute(ctx,p,{expected:p.id,trust:p.id});
      assert.ok(installed(ctx).some(i=>i.status==="installed"&&i.digest===m.digest));
    }
  }
  console.log(JSON.stringify({skills:skills.length,releases:feed.releases.length,verifiedTestInstalls:installed(ctx).length,meta:meta.version}));
}finally{globalThis.fetch=fetchLocal;fs.rmSync(temp,{recursive:true,force:true})}
