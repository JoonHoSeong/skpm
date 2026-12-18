import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./database.mts";
import { builtins } from "@skillbrew/registry/starter";
import { keyOf, release, sha } from "@skillbrew/registry/v2";
import { Catalog } from "../lib/catalog.ts";
import { context } from "../../../packages/cli/src/engine/transaction.ts";
import { applySelection } from "../../../packages/cli/src/commands/upgrade.ts";
import { createResolver, bundledMeta } from "../../../packages/cli/src/engine/resolver.ts";
import { installed } from "../../../packages/cli/src/engine/planner.ts";
import { update } from "../../../packages/cli/src/commands/update.ts";
import { cachedFeed } from "../../../packages/cli/src/engine/catalog.ts";
import { join } from "node:path";
import { tmpdir } from "node:os";
import fs from "node:fs";

function setup(t) {
  const {db,sql}=database(t);
  const tmp=fs.mkdtempSync(join(tmpdir(),"skb-delivery-"));
  const orig=globalThis.fetch;
  t.after(()=>{globalThis.fetch=orig;fs.rmSync(tmp,{recursive:true,force:true})});
  const [a,b,home,preview]=["a","b","home","preview"].map(n=>join(tmp,n));
  for(const d of [a,b,home,preview])fs.mkdirSync(d);
  let broken=false;
  const service=new Catalog(db);
  globalThis.fetch=async url=>{
    const u=new URL(url);
    assert.equal(u.origin,"https://skillbrew.slothprogrammer.cloud");
    if(u.pathname==="/api/registry")return Response.json(await new Catalog(db).feed());
    return Response.json(broken?{}:await new Catalog(db).artifact(u.pathname.split("/").pop()));
  };
  const admin=(action,args)=>service.mutate("joonhoseong",{action,...args,reason:"integration"});
  const publish=async (def,base,channel="stable")=>{
    await admin("save",{base,def});
    return admin("publish",{key:keyOf(def),base:base+1,digest:release(def).digest,channel});
  };
  const apply=async(ctx,op,extra={},trust=true)=>{
    const task={action:"add",target:"codex",scope:"project",kind:"skill",ref:"ecc:skill:django-patterns",...op};
    const dry=await applySelection(ctx,[task],createResolver(ctx,{dryRun:true}).resolve,{dryRun:true});
    return applySelection(ctx,[task],createResolver(ctx).resolve,{expected:dry.planId,trust:trust?dry.planId:undefined,...extra});
  };
  return {sql,service,admin,publish,apply,A:context(a,home),B:context(b,home),P:context(preview,home),breakArtifact:()=>{broken=true}};
}
test("D1 to CLI, stable vs beta, user pin, metadata-only update, stable upgrade equals clean install",async t=>{
  const {service,admin,publish,apply,A,B,P,breakArtifact}=setup(t);
  const v1=builtins.find(p=>p.kind==="skill");
  const path=".agents/skills/django-patterns/SKILL.md";
  const get=(ctx,scope="project")=>fs.readFileSync(join(ctx[scope],path),"utf8");
  const v2={...v1,version:"1.1.0",notes:"added review checklist",files:{...v1.files,
    "SKILL.md":v1.files["SKILL.md"]+"\nRead references/check.md","references/check.md":"Check migrations."}};
  await publish(v1,0);
  await apply(A,{});
  await apply(A,{scope:"global",pin:"1.0.0"});
  const current=get(A);
  await publish(v2,2,"beta");
  await apply(P,{channel:"beta"});
  assert.equal(get(P),v2.files["SKILL.md"]);
  assert.equal(get(A),current);
  assert.equal((await apply(A,{action:"upgrade"},{check:true})).paths.length,0);
  await admin("publish",{key:keyOf(v2),base:4,digest:release(v2).digest,channel:"stable"});
  await update(A,{hostedOnly:true});
  assert.equal(cachedFeed(A).releases.find(r=>r.channel==="stable").version,"1.1.0");
  assert.equal(get(A),current);
  assert.equal((await apply(A,{action:"upgrade",scope:"global"})).items[0].status,"pinned");
  await apply(A,{action:"upgrade"});
  await apply(B,{});
  assert.equal(get(A),get(B));
  assert.equal(get(A,"global"),current);
  assert.deepEqual(installed(A).find(e=>e.scope==="project").hashes,installed(B).find(e=>e.scope==="project").hashes);
  await admin("sync",{def:{...v1,revision:"c".repeat(64),version:"1.3.0",files:{...v1.files,"SKILL.md":"incoming"}},base:5});
  assert.equal((await service.draft("joonhoseong",keyOf(v1))).status,"conflict");
  assert.equal((await service.feed()).releases.find(r=>r.channel==="stable").version,"1.1.0");
  await admin("resolve",{key:keyOf(v1),base:6,choice:"keep"});
  await publish({...v2,version:"1.2.0"},7);
  breakArtifact();
  await assert.rejects(apply(A,{action:"upgrade"}));
  assert.equal(get(A),get(B));
});
test("published agent and meta-skill survive reinitialization; blocked versions cannot fall back",async t=>{
  const {publish,admin,apply,A}=setup(t);
  const def={...builtins[0],version:"1.1.0"};
  await publish(def,0);
  await apply(A,{ref:def.id,kind:"agent"});
  const meta=bundledMeta();
  const patched={...meta,version:"0.4.0",files:{"SKILL.md":meta.files["SKILL.md"]+"\\nApproved revision"}};
  await publish(patched,0);
  const op={ref:keyOf(meta),action:"init"};
  await apply(A,op);
  assert.equal((await apply(A,op)).paths.length,0);
  assert.equal(fs.readFileSync(join(A.project,".agents/skills/skillbrew/SKILL.md"),"utf8"),patched.files["SKILL.md"]);
  await admin("withdraw",{key:keyOf(meta),base:2,channel:"stable"});
  await assert.rejects(apply(A,op),/stopped/);
});
test("corrupt objects and failed batches never replace working release",async t=>{
  const {publish,admin,service,sql}=setup(t),d=builtins[0];
  await publish(d,0);
  const def={...d,version:"1.2.0"};
  await admin("save",{def,base:2});
  const digest=release(def).digest,key=keyOf(def);
  sql.exec("CREATE TRIGGER interrupted BEFORE UPDATE ON catalog_channels BEGIN SELECT RAISE(ABORT,'simulated failure'); END");
  await assert.rejects(admin("publish",{key,base:3,digest,channel:"stable"}));
  assert.equal((await service.feed()).releases[0].version,d.version);
  assert.equal((await service.draft("joonhoseong",key)).versions.length,1);
  sql.exec("DROP TRIGGER interrupted");
  sql.prepare("UPDATE catalog_objects SET body='{}' WHERE digest=?").run(digest);
  await assert.rejects(admin("publish",{key,base:3,digest,channel:"stable"}));
  assert.equal((await service.feed()).releases[0].version,d.version);
});

test("only versions approved on the selected channel remain available for new pins",async t=>{
  const {service,publish,admin,apply,A,B,P}=setup(t);
  const one={...builtins.find(d=>d.kind==="skill"),source:"team"};
  const two={...one,version:"1.2.0",notes:"beta only"};
  const three={...one,version:"1.3.0",notes:"stable release"};
  const ref=keyOf(one);
  await publish(one,0);
  await publish(two,2,"beta");
  await publish(three,4);
  await apply(A,{ref,pin:"1.0.0"});
  assert.equal(installed(A)[0].version,"1.0.0");
  await assert.rejects(apply(P,{ref,pin:"1.2.0"}),/pin/i);
  await apply(B,{ref,channel:"beta",pin:"1.2.0"});
  assert.equal(installed(B)[0].version,"1.2.0");
  await admin("withdraw",{key:ref,base:6,channel:"stable"});
  await assert.rejects(service.artifact(release(one).digest));
  await assert.rejects(apply(P,{ref,pin:"1.0.0"}),/stopped/);
  assert.equal(installed(A)[0].status,"installed");
});

test("migrated ECC installs map by original tree and publisher, block silent or withdrawn replacements",async t=>{
  const {publish,apply,A,admin}=setup(t);
  const {migration}=await import("../../../packages/cli/src/engine/state.ts");
  const {apply:write}=await import("../../../packages/cli/src/engine/transaction.ts");
  const rel=".codex/skills/django-patterns/SKILL.md";
  fs.mkdirSync(join(A.project,".codex/skills/django-patterns"),{recursive:true});
  fs.copyFileSync(new URL("../../../packages/registry/skills/django-patterns/SKILL.md",import.meta.url),join(A.project,rel));
  fs.writeFileSync(join(A.project,".skpm.json"),JSON.stringify({skills:[{id:"django-patterns",version:"0.1.0",target:"codex",files:[rel],installedAt:new Date().toISOString()}]}));
  write(A,migration(A,"project").changes);
  const def=builtins.find(d=>d.kind==="skill");
  const request={action:"upgrade",ref:"legacy:skill:django-patterns"};
  await publish(def,0);
  await assert.rejects(apply(A,request,{},false),/trust/i);
  const result=await apply(A,request);
  assert.equal(result.items[0].ref,"ecc:skill:django-patterns");
  assert.equal(installed(A)[0].source,"ecc");
  assert.equal(fs.readFileSync(join(A.project,rel),"utf8"),def.files["SKILL.md"]);
  await admin("withdraw",{key:keyOf(def),base:2,channel:"stable"});
  const resolver=createResolver(A,{dryRun:true});
  await assert.rejects(resolver.resolve({...request,action:"add",kind:"skill",target:"codex",scope:"project"}),/stopped/);
});

