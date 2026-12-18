import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { context } from "../src/engine/transaction.ts";
import { sources, syncSource, detach, catalog, materialize, updateChannel, registryOrigin, builtins } from "../src/engine/catalog.ts";
import { release, sha, keyOf } from "@skillbrew/registry/v2";
import { requestBytes } from "../src/engine/network.ts";

function setup(t) {
  const tmp=fs.mkdtempSync(join(tmpdir(),"skb-source-"));
  t.after(()=>fs.rmSync(tmp,{force:true,recursive:true}));
  for(const dir of ["home","project","ecc/agents","ecc/.claude/agents","ecc/skills/demo"])fs.mkdirSync(join(tmp,dir),{recursive:true});
  const root=join(tmp,"ecc"),file=join(root,"agents/reader.md");
  fs.writeFileSync(file,"---\nname: reader\ndescription: Read source\ntools: Read, Grep\nmodel: sonnet\n---\nStay read only.");
  fs.writeFileSync(join(root,".claude/agents/copy.md"),"ignored");
  fs.writeFileSync(join(root,"LICENSE"),"MIT License\nCopyright Test\nPermission is hereby granted, free of charge");
  fs.writeFileSync(join(root,"skills/demo/SKILL.md"),"---\nname: demo\ndescription: Demo\n---\nGuide");
  return {ctx:context(join(tmp,"project"),join(tmp,"home")),root,file};
}
test("ECC root scanning deduplicates platform copies, pins selected files and detaches without deleting installations",async t=>{
  const {ctx,root,file}=setup(t);
  assert.equal(sources(ctx).length,0);
  assert.equal((await syncSource(ctx,"external",{path:root,dryRun:true})).added.length,2);
  assert.deepEqual(fs.readdirSync(ctx.global),[]);
  await syncSource(ctx,"external",{path:root});
  const v=await syncSource(ctx,"external");
  assert.equal(v.unchanged.length,2);
  assert.equal(v.added.length,0);
  const items=catalog(ctx,"stable").filter(x=>x.manifest.source==="external");
  assert.equal(items.length,2);
  const pkg=items.find(x=>x.manifest.id==="reader");
  assert.match((await materialize(ctx,pkg)).files["AGENT.md"],/Stay read/);
  fs.appendFileSync(file," modified");
  await assert.rejects(materialize(ctx,pkg),/mismatch|changed/);
  assert.equal((await syncSource(ctx,"external")).changed.length,1);
  detach(ctx,"external");
  assert.equal(sources(ctx).length,0);
  assert.ok(fs.existsSync(file));
});
test("hosted manifest, channel selection, cache, withdrawal, content integrity",async t=>{
  const {ctx}=setup(t);
  const old=globalThis.fetch;t.after(()=>{globalThis.fetch=old});
  const original=builtins.find(x=>x.kind==="agent");
  const def={...original,version:"2.1.0"};
  const m=release(def);
  const published={...m,channel:"beta",url:"/api/registry/"+m.digest,publishedAt:new Date().toISOString(),publisher:"admin",previous:null};
  const feed={schemaVersion:2,releases:[published],withdrawn:[]};
  let calls=0,bad=true;
  globalThis.fetch=async url=>{
    assert.equal(new URL(url).origin,registryOrigin);
    calls++;
    return Response.json(String(url).endsWith(m.digest)?(bad?original:def):feed);
  };
  await updateChannel(ctx);
  assert.equal(calls,1);
  const find=(channel)=>catalog(ctx,channel).find(x=>keyOf(x.manifest)===keyOf(def));
  assert.equal(find("stable").manifest.version,original.version);
  await assert.rejects(materialize(ctx,find("beta")),/mismatch/);
  bad=false;
  assert.deepEqual(await materialize(ctx,find("beta")),def);
  assert.deepEqual(await materialize(ctx,find("beta"),{offline:true}),def);
  assert.equal(calls,3);
  feed.releases=[];feed.withdrawn=[{key:keyOf(def),channel:"beta",version:def.version}];
  await updateChannel(ctx);
  assert.equal(find("beta"),undefined);
});
test("network rejects untrusted and oversized responses before caching",async t=>{
  for(const url of ["http://example.org","https://evil.test","https://127.0.0.1","https://a:b@raw.githubusercontent.com","https://raw.githubusercontent.com:5000/x"])
    await assert.rejects(requestBytes(url,100),/HTTPS|source|origin/);
  const orig=globalThis.fetch;t.after(()=>{globalThis.fetch=orig});
  globalThis.fetch=async ()=>new Response("too big");
  await assert.rejects(requestBytes(registryOrigin+"/api/registry",2),/limit/i);
  globalThis.fetch=async ()=>new Response("bad",{status:302});
  await assert.rejects(requestBytes(registryOrigin+"/api/registry",5),/302/);
});
