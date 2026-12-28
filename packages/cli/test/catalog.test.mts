import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { context } from "../src/engine/transaction.ts";
import { sources, syncSource, detach, catalog, materialize, installRoute, updateChannel, registryOrigin, builtins } from "../src/engine/catalog.ts";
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

test("flat skill repositories ignore Python caches and unrelated directories",async t=>{
  const {ctx,root}=setup(t);
  const flat=join(root,"flat");
  fs.mkdirSync(join(flat,"docs"),{recursive:true});
  fs.copyFileSync(join(root,"LICENSE"),join(flat,"LICENSE"));
  fs.renameSync(join(root,"skills/demo"),join(flat,"demo"));
  fs.mkdirSync(join(flat,"demo/__pycache__"));
  fs.writeFileSync(join(flat,"demo/__pycache__/demo.pyc"),Buffer.from([255]));
  const result=await syncSource(ctx,"flat",{path:flat});
  assert.deepEqual(result.added,["flat:skill:demo"]);
  assert.deepEqual(result.skipped,[]);
});

test("local sources reject literal credentials and inconsistent transports and preserve agent restrictions",async t=>{
  const {ctx,root}=setup(t);
  fs.mkdirSync(join(root,"mcp-configs"));
  fs.writeFileSync(join(root,"mcp-configs/mcp-servers.json"),JSON.stringify({mcpServers:{
    secret:{command:"node",env:{API_KEY:"private-value"}},
    mixed:{command:"node",url:"https://example.org"},
    wrong:{type:"sse",command:"node"}
  }}));
  const result=await syncSource(ctx,"external",{path:root});
  assert.equal(result.skipped.length,3);
  assert.doesNotMatch(JSON.stringify(sources(ctx)),/private-value/);
  assert.deepEqual(sources(ctx)[0].entries.find(e=>e.manifest.kind==="agent")?.manifest.targets,["claude"]);
});

test("a hosted release cannot replace a registered source or block unrelated packages",async t=>{
  const {ctx,root}=setup(t);
  await syncSource(ctx,"external",{path:root});
  const local=sources(ctx)[0].entries.find(e=>e.manifest.id==="demo")!.manifest;
  const publish=m=>({...m,channel:"stable",url:"/api/registry/"+m.digest,
    publishedAt:new Date().toISOString(),publisher:"admin",previous:null});
  const hosted=release({...builtins[0],id:"demo",kind:"skill",source:"external",
    files:{"SKILL.md":"---\nname: demo\ndescription: Demo\n---\nHosted"}});
  const other=release({...builtins[0],source:"another"});
  const list=catalog(ctx,"stable",{schemaVersion:2,releases:[publish(hosted),publish(other)],withdrawn:[]});
  const chosen=list.find(c=>keyOf(c.manifest)===keyOf(local))!;
  assert.equal(chosen.manifest.digest,local.digest);
  assert.match((await materialize(ctx,chosen)).files["SKILL.md"],/Guide/);
  assert.ok(list.some(c=>c.published?.digest===other.digest));
});

test("catalog skill requires a current feed, verified files and approval",async t=>{
  const {ctx}=setup(t);
  const {createResolver}=await import("../src/engine/resolver.ts");
  const {applySelection}=await import("../src/commands/upgrade.ts");
  const ref="hashicorp-agent-skills:skill:terraform-test";
  const op={action:"add",kind:"skill",ref,target:"codex",scope:"project"};
  const candidate=catalog(ctx,"stable").find(x=>keyOf(x.manifest)===ref);
  const feed={schemaVersion:2,releases:[],withdrawn:[]};
  const files={"SKILL.md":"---\nname: terraform-test\ndescription: Test\n---\nInstructions",LICENSE:"MPL-2.0"};
  for(const name of Object.keys(candidate.manifest.hashes)){
    if(name.startsWith("references/"))files[name]="guide";
  }
  assert.equal(Object.keys(files).length,5);
  const {Metadata}=await import("@skillbrew/registry/v2");
  const def={...Metadata.strip().parse(candidate.manifest),files,overrides:{}};
  const manifest=release(def);
  const resolver=createResolver(ctx,{feed,dryRun:true});
  const list=await resolver.list();
  Object.assign(list.find(x=>keyOf(x.manifest)===ref),{manifest});
  const calls:string[]=[];
  let corrupt=true;
  t.mock.method(globalThis,"fetch",async (input:URL)=>{
    const url=String(input);
    calls.push(url);
    const path=url.split("/terraform-test/").at(-1);
    if(url.endsWith("/LICENSE"))return new Response(files.LICENSE);
    return new Response(corrupt && path==="references/CI_CD.md"?"changed":files[path]);
  });
  await assert.rejects(resolver.resolve(op),/mismatch/);
  corrupt=false;
  const preview=await applySelection(ctx,[op],resolver.resolve,{dryRun:true});
  assert.ok(preview.trust.some(x=>x.includes("github.com/hashicorp/agent-skills")));
  const revision=manifest.upstream.split("/blob/")[1].split("/")[0];
  assert.match(revision,/^[a-f0-9]{40}$/);
  const base="https://raw.githubusercontent.com/hashicorp/agent-skills/"+revision+"/";
  assert.ok(calls.includes(base+"LICENSE"));
  assert.ok(calls.includes(base+"plugins/terraform/skills/terraform-test/references/CI_CD.md"));
  assert.equal(preview.items[0].files.length,5);
  assert.deepEqual(fs.readdirSync(ctx.global),[]);
  await assert.rejects(applySelection(ctx,[op],resolver.resolve,{}),/Review trust/);
  assert.deepEqual(fs.readdirSync(ctx.project),[]);
  // Warnings or executable trust entries must still require explicit --trust even with --yes.
  const riskyResolve=async(o:any)=>{
    const mat=await resolver.resolve(o);
    return {...mat,warnings:["Review upstream instructions: EVAL_USAGE"]};
  };
  await assert.rejects(applySelection(ctx,[op],riskyResolve,{yes:true}),/Review trust/);
  assert.deepEqual(fs.readdirSync(ctx.project),[]);
  // Safe pinned doc-only skill allows explicit --yes one-line install.
  const oneLine=await applySelection(ctx,[op],resolver.resolve,{yes:true});
  assert.ok(oneLine.transaction);
  assert.equal(oneLine.items[0].status,"planned");
  const blocked=createResolver(ctx,{feed:{...feed,withdrawn:[{key:ref,version:manifest.version,channel:"stable"}]}});
  await assert.rejects(blocked.resolve(op),/Distribution stopped/);
  await assert.rejects(materialize(ctx,candidate,{offline:true}),/Uncached/);
  await assert.rejects(materialize(ctx,candidate),/revalidate/);
});

test("a stale search cache cannot replace a pinned route or nominate a new GitHub source",t=>{
  const {ctx}=setup(t);
  const key="hashicorp-agent-skills:skill:terraform-test";
  const original=catalog(ctx,"stable").find(x=>keyOf(x.manifest)===key);
  const cache=join(ctx.global,".skpm/cache");
  fs.mkdirSync(cache,{recursive:true});
  const stale={...original.manifest,version:"1.0.0",digest:"0".repeat(64)};
  const injected={...original.manifest,id:"unknown-skill"};
  fs.writeFileSync(join(cache,"catalog.json"),JSON.stringify({items:[stale,injected]}));
  const items=catalog(ctx,"stable");
  assert.deepEqual(items.find(x=>keyOf(x.manifest)===key).githubFiles,original.githubFiles);
  assert.equal(items.find(x=>x.manifest.id===injected.id).githubFiles,undefined);
});

test("pinned MCP candidates expose github route and verify normalized mcp.json hash",async t=>{
  const {ctx}=setup(t);
  const candidate=catalog(ctx,"stable").find(x=>x.manifest.kind==="mcp" && x.manifest.id==="cloudflare" && x.githubFiles);
  assert.ok(candidate,"expected pinned cloudflare MCP candidate with github route");
  assert.equal(installRoute(candidate),"github");
  await assert.rejects(()=>materialize(ctx,candidate,{feedVerified:false}),/Cannot revalidate/);
});
