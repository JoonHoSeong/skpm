import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const cli=fileURLToPath(new URL("../dist/index.js",import.meta.url));
function setup(t){
  const root=fs.mkdtempSync(join(tmpdir(),"skillbrew-e2e-"));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const [a,b,home]=["a","b","home"].map(n=>join(root,n));
  for(const d of [a,b,home])fs.mkdirSync(d);
  const run=(cwd,...args)=>{
    const result=spawnSync(process.execPath,[cli,...args,"--json"],{cwd,encoding:"utf8",env:{...process.env,HOME:home,USERPROFILE:home,SKILLBREW_OFFLINE:"1"}});
    assert.ok(result.stdout.startsWith("{"),result.stderr);
    const data=JSON.parse(result.stdout);
    assert.equal(result.status,data.exitCode,result.stdout);
    assert.equal(data.schemaVersion,2);
    return data;
  };
  return {a,b,home,run};
}
test("project A only, global discovery, verified plan, no fallback for unspecified agent options",t=>{
  const {a,b,home,run}=setup(t);
  const args=["agent","add","review-helper","--target","codex","--project"];
  assert.equal(run(a,"agent","add","review-helper").error.code,"INPUT");
  assert.equal(run(a,"agent","add","review-helper","--global","--project").error.code,"INPUT");
  assert.ok(run(a,"agent","search","django").result.total>=3);
  const eccOnly=run(a,"agent","search","django","--source","ecc").result;
  assert.equal(eccOnly.total,2);
  assert.ok(eccOnly.results.every(r=>r.source==="ecc"));
  assert.equal(run(a,"agent","info","django-reviewer").result.source,"ecc");
  const preview=run(a,...args,"--dry-run").result;
  assert.ok(preview.trust.length);
  assert.deepEqual(fs.readdirSync(a),[]);
  assert.deepEqual(fs.readdirSync(home),[]);
  assert.equal(run(a,"init","--target","codex","--global").ok,true);
  const plan=run(a,...args,"--dry-run").result;
  assert.equal(run(a,...args,"--yes","--force").error.code,"TRUST");
  assert.equal(run(a,...args,"--trust",plan.planId).ok,true);
  assert.ok(fs.existsSync(join(a,".codex/agents/review-helper.toml")));
  assert.equal(run(b,"agent","list").result.length,0);
  assert.equal(run(a,"agent","list").result.length,1);
  assert.equal(run(a,"agent","upgrade","review-helper","--target","codex","--project","--check").result.paths.length,0);
  const tx=run(a,"agent","remove","review-helper","--target","codex","--project").result.transaction;
  assert.equal(run(a,"agent","list").result.length,0);
  assert.equal(run(a,"rollback",tx).ok,true);
  assert.equal(run(a,"agent","list").result.length,1);
  assert.equal(run(b,"init","--target","claude","--project").ok,true);
  const global=["agent","add","review-helper","--target","claude,codex","--global"];
  const preview2=run(b,...global,"--dry-run").result;
  assert.equal(run(b,...global,"--trust",preview2.planId).ok,true);
  assert.equal(run(a,"agent","list").result.length,3);
  assert.equal(run(b,"agent","list").result.length,2);
  assert.equal(run(b,"agent","add","django-reviewer","--target","codex,claude","--global").error.code,"UNSUPPORTED");
  assert.ok(!fs.existsSync(join(home,".claude/agents/django-reviewer.md")));
});
test("bad logs do not become empty state and ambiguous flags never write", t=>{
  const {a,run}=setup(t);
  assert.equal(run(a,"agent","add","x","--not-real").exitCode,2);
  assert.equal(run(a,"add","django-patterns","--target","codex","--project","--global").exitCode,2);
  const f=join(a,".skpm.json");fs.writeFileSync(f,"{");
  assert.equal(run(a,"remove","skillbrew").ok,false);
  assert.equal(fs.readFileSync(f,"utf8"),"{");
});

test("bundled meta skill examples parse with no local writes and no ECC checkout",t=>{
  const {a,home,run}=setup(t);
  const text=fs.readFileSync(new URL("../dist/SKILL.md",import.meta.url),"utf8");
  assert.equal(text,fs.readFileSync(new URL("../../meta-skill/SKILL.md",import.meta.url),"utf8"));
  const yaml=JSON.parse(spawnSync(process.execPath,["--import","tsx","--input-type=module","-e",`import {frontMatter} from "@skillbrew/registry/v2";import fs from "node:fs";console.log(JSON.stringify(frontMatter(fs.readFileSync("dist/SKILL.md","utf8")).fields))`],{cwd:new URL("../",import.meta.url),encoding:"utf8"}).stdout);
  assert.deepEqual(Object.keys(yaml).sort(),["description","name"]);
  assert.equal(yaml.name,"skillbrew");
  assert.ok(yaml.description.length>0&&yaml.description.length<=1024&&!/[<>]/.test(yaml.description));
  const commands=[...text.matchAll(/^skillbrew (.+)$/gm)].map(m=>m[1].split(" "));
  assert.ok(commands.length>=6);
  for(const command of commands){
    const args=command.filter(s=>s!=="--json");
    const result=run(a,...args);
    assert.equal(result.ok,true,JSON.stringify(result).slice(0,300));
  }
  assert.deepEqual(fs.readdirSync(a),[]);
  assert.deepEqual(fs.readdirSync(home),[]);
});

test("portable profiles, pinned bundles and directional transfer share the planner",t=>{
  const {a,b,home,run}=setup(t);
  const items=["--item","skillbrew:agent:review-helper@1.0.0,codex,global","--item","ecc:skill:django-patterns@1.0.0,codex,project"];
  assert.equal(run(a,"profile","create","team",...items,"--dry-run").ok,true);
  assert.deepEqual(fs.readdirSync(home),[]);
  assert.equal(run(a,"profile","create","team",...items).ok,true);
  const exp=run(a,"profile","export","team").result;
  assert.equal(exp.items.length,2);
  assert.ok(!JSON.stringify(exp).includes(home));
  fs.writeFileSync(join(b,"copy.json"),JSON.stringify({...exp,name:"copy"}));
  assert.equal(run(b,"profile","import","copy.json").ok,true);
  assert.equal(run(b,"profile","import","../copy.json").ok,false);
  const preview=run(a,"profile","apply","team","--dry-run").result;
  assert.equal(preview.items.length,2);
  assert.equal(run(a,"profile","apply","team","--trust",preview.planId).ok,true);
  assert.equal(run(b,"list").result.length,1);
  assert.equal(run(a,"list").result.length,2);
  assert.equal(run(a,"profile","apply","team","--dry-run").result.paths.length,0);
  const bundle=run(a,"bundle","apply","skillbrew:bundle:django","--dry-run").result;
  assert.deepEqual(bundle.items.map(i=>i.ref),exp.items.map(i=>i.ref));
  const args=["sync","ecc:skill:django-patterns","--target","codex","--from","project","--to","global"];
  assert.equal(run(a,...args,"--dry-run").result.items.length,1);
  assert.equal(run(a,...args).ok,true);
  assert.equal(run(a,"list").result.length,3);
  assert.equal(run(a,...args,"--move").ok,true);
  assert.equal(run(a,"list").result.length,2);
  assert.equal(run(b,"list").result.length,2);
  assert.equal(run(a,"profile","create","invalid","--item","x:skill:alpha@main,codex,project").ok,false);
  fs.writeFileSync(join(b,"copy.json"),JSON.stringify({...exp,name:"bad",extra:"../"}));
  assert.equal(run(b,"profile","import","copy.json").ok,false);
});
test("recommend uses registered metadata and local signals without writes or manifest disclosure",t=>{
  const {a,home,run}=setup(t);
  fs.writeFileSync(join(a,"requirements.txt"),"Django>=4.2\nprivate-token=hidden-value");
  fs.writeFileSync(join(a,"main.tf"),"");
  const before=fs.readdirSync(a);
  const data=run(a,"recommend").result;
  assert.ok(data.some(s=>s.ref==="ecc:skill:django-patterns"));
  assert.ok(data.some(s=>s.ref==="legacy:skill:terraform-engineer"));
  assert.ok(!JSON.stringify(data).includes("hidden-value"));
  assert.deepEqual(fs.readdirSync(a),before);
  assert.deepEqual(fs.readdirSync(home),[]);
});

