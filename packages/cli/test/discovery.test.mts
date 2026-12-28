import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { search } from "../src/commands/search.js";
import type { Skill } from "@skillbrew/registry";

const cli=fileURLToPath(new URL("../dist/index.js",import.meta.url));
function fixture(t:any) {
  const cwd=mkdtempSync(join(tmpdir(),"skillbrew-search-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const run=(...args:string[])=>JSON.parse(execFileSync(process.execPath,[cli,...args,"--offline","--json"],
    {cwd,encoding:"utf8",env:{...process.env,HOME:cwd,CODEX_HOME:join(cwd,".codex")}})).result;
  return {cwd,run};
}
test("quoted queries, translated terms and explicit references",t=>{
  const {run}=fixture(t);
  const top=(...words:string[])=>run("search",...words,"--compact","--limit","1").results[0];
  assert.deepEqual(top("django security"),top("django","security"));
  assert.equal(top("장고 보안").id,"django-security");
  assert.equal(top("파이썬 테스트").id,"python-testing");
  assert.equal(top("웹 테스트").id,"webapp-testing");
  const hit=top("playwright");
  assert.match(hit.installRef,/^[^:]+:skill:playwright$/);
  assert.equal(run("info",hit.installRef).id,hit.id);
  const terraform=top("terraform-test");
  assert.equal(terraform.installRoute,"github");
  assert.equal(terraform.catalogOnly,undefined);
  const info=run("info",terraform.installRef);
  assert.equal(info.installRoute,terraform.installRoute);
  assert.equal(info.installRef,terraform.installRef);
  assert.equal(top("skillbrew").installRoute,"builtin");
  assert.equal(top("skillbrew").catalogOnly,undefined);
  assert.equal(run("search","no-such-skill-871623").total,0);
});
test("recommend uses dependencies instead of incidental prose",t=>{
  const {cwd,run}=fixture(t);
  writeFileSync(join(cwd,"package.json"),JSON.stringify({description:"next react",devDependencies:{vitest:"*"}}));
  const items=run("recommend");
  assert.ok(items.every((i:any)=>i.ref===i.installRef && i.installRoute && i.installRoute!=="catalog"));
  assert.ok(items.some((i:any)=>i.ref.endsWith(":vitest-skill")));
  assert.ok(!items.some((i:any)=>i.reasons.some((r:string)=>/React|Next/.test(r))));
});
test("stars do not count as installations",()=>{
  const skill={id:"example",name:"example",tags:[],stars:5000,description:"",targets:[]} as unknown as Skill;
  const count=(s:Skill)=>search(["example"],[s],"skill",{compact:true,minInstalls:"5"}).data.total;
  assert.equal(count(skill),0);
  assert.equal(count({...skill,installs:5}),1);
});

test("batch returns independent, ordered compact results",t=>{
  const {run}=fixture(t);
  const {queries}=run("search","--batch","장고 보안","missing-123456abc","도커","--limit","1");
  assert.equal(queries[0].results[0].id,"django-security");
  assert.equal(queries[1].total,0);
  assert.equal(queries[2].results.length,1);
  assert.match(queries[2].results[0].id,/docker/);
});

test("compact metadata preserves zero stars and bounds translated text",()=>{
  const item={id:"example",name:"example",tags:[],description:"English"} as Skill;
  const compact=(skill:Skill,lang?:string)=>JSON.parse(JSON.stringify(search(["example"],[skill],"skill",{compact:true,lang}).data.results[0]));
  assert.deepEqual(compact(item),{id:"example",installRef:"legacy:skill:example",installRoute:"legacy",description:"English"});
  const defaultCompact=compact({...item,description:"E".repeat(120),descriptionKo:"가".repeat(150),stars:0});
  assert.equal(defaultCompact.description,"E".repeat(80));
  assert.equal(defaultCompact.descriptionKo,undefined);
  assert.equal(defaultCompact.stars,0);
  const koCompact=compact({...item,descriptionKo:"가".repeat(150),stars:0},"ko");
  assert.equal(koCompact.descriptionKo,"가".repeat(80));
  assert.equal(koCompact.stars,0);
});

test("route filtering runs before compact pagination",()=>{
  const item={id:"sample",name:"sample",tags:[],description:"Example"} as Skill;
  const items=[{...item,catalogOnly:true},{...item,id:"sample-next"}];
  const result=search(["sample"],items,"skill",{withRoute:true,compact:true,limit:"1"}).data;
  assert.equal(result.total,1);
  assert.equal(result.results[0].id,"sample-next");
});

test("expanded Korean synonyms match commit, refactoring, and auth skills",t=>{
  const {run}=fixture(t);
  for(const query of ["커밋","리팩토링","인증"]){
    const res=run("search",query,"--compact","--limit","3");
    assert.ok(res.total>0,`expected results for ${query}`);
  }
});

test("non-compact text output includes installRef, route tag, and distinguishes zero stars",()=>{
  const base={id:"alpha",name:"alpha",kind:"skill",version:"1.0.0",source:"ecc",tags:["skill"],description:"Example",targets:["codex"]} as unknown as Skill;
  const catalogOnlyOut=search(["alpha"],[{...base,catalogOnly:true,installRoute:"catalog"}],"skill",{verifyQuality:true});
  assert.match(catalogOnlyOut.text,/Install: ecc:skill:alpha/);
  assert.match(catalogOnlyOut.text,/\[catalog-only\]/);
  assert.doesNotMatch(catalogOnlyOut.text,/stars/);

  const zeroStarsOut=search(["alpha"],[{...base,stars:0,installRoute:"published"}],"skill",{verifyQuality:true});
  assert.match(zeroStarsOut.text,/\[published\]/);
  assert.match(zeroStarsOut.text,/0 stars/);
});

test("discover and search return partial matches for multi-word English holdout queries",t=>{
  const {run}=fixture(t);
  for(const query of [
    "stripe payment webhook",
    "cloudflare workers kv",
    "supabase row level security",
    "how to harden postgres row level security policies in production",
    "debug flaky playwright e2e browser tests in ci",
    "optimize multi stage dockerfile image size for node",
  ]){
    const res=run("search",query,"--compact","--limit","5");
    assert.ok(res.total>0,`expected results for "${query}"`);
  }
});

test("recommend discovers installable skills dynamically for dependencies outside static rules",t=>{
  const {cwd,run}=fixture(t);
  writeFileSync(join(cwd,"package.json"),JSON.stringify({
    dependencies:{stripe:"^17.0.0",tailwindcss:"^4.0.0"},
  }));
  const items=run("recommend");
  assert.ok(items.some((i:any)=>i.reasons.some((r:string)=>r.startsWith("Dynamic: "))),
    "expected at least one dynamic stack recommendation");
  assert.ok(items.every((i:any)=>i.installRoute && i.installRoute!=="catalog"));
});

test("intuitive command aliases work for find, install, ls, and rm",t=>{
  const {run}=fixture(t);
  const found=run("find","terraform","--compact","--limit","1");
  assert.ok(found.total>0);
  const preview=run("install","skillbrew:skill:skillbrew","--project","--target","codex","--dry-run");
  assert.ok(preview.planId);
  const added=run("i","skillbrew:skill:skillbrew","--project","--target","codex","--expected",preview.planId,"--yes");
  assert.ok(added.transaction);
  assert.equal(run("ls","--project","--target","codex").length,1);
  run("rm","skillbrew:skill:skillbrew","--project","--target","codex");
  assert.equal(run("ls","--project","--target","codex").length,0);
});
