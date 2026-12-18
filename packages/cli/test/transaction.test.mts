import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, symlinkSync, rmSync, statSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { context, change, apply, rollback, pending, inspect } from "../src/engine/transaction.ts";
import { readState, migration } from "../src/engine/state.ts";

function setup(t) {
  const dir=mkdtempSync(join(tmpdir(),"skb-tx-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const home=join(dir,"home"),project=join(dir,"project");
  mkdirSync(home); mkdirSync(project);
  return context(project,home);
}
test("refuses corrupt logs, path escape and symlinks",t=>{
  const ctx=setup(t), log=join(ctx.project,".skpm.json");
  for(const input of ["{","{}",JSON.stringify({skills:[{id:"review",version:"1.0.0",target:"codex",files:["../outside"],installedAt:new Date().toISOString()}]})]){
    writeFileSync(log,input);
    assert.throws(()=>readState(ctx,"project"));
    assert.equal(readFileSync(log,"utf8"),input);
  }
  symlinkSync(ctx.global,join(ctx.project,".claude"),"dir");
  for(const p of ["../bad","/outside",".claude/file","C:\\Windows\\file"]) assert.throws(()=>change(ctx,"project",p,"new"));
  assert.throws(()=>inspect(ctx,"global",".skpm/../foo"));
});
test("migration is explicit, deterministic, backed up and reversible",t=>{
  const ctx=setup(t), f=".codex/skills/old/SKILL.md", file=join(ctx.project,f), log=join(ctx.project,".skpm.json");
  mkdirSync(join(ctx.project,".codex/skills/old"),{recursive:true}); writeFileSync(file,"old");
  const raw=JSON.stringify({skills:[{id:"old",version:"0.1.0",target:"codex",files:[f],installedAt:new Date().toISOString()}],keep:true});
  writeFileSync(log,raw);
  const m=migration(ctx,"project");
  assert.equal(readFileSync(log,"utf8"),raw);
  assert.equal(m.unverified.length,1);
  const id=apply(ctx,m.changes);
  assert.equal(migration(ctx,"project").changes.length,0);
  const data=JSON.parse(readFileSync(log,"utf8"));
  assert.equal(data.keep,true);
  assert.equal(data.skills[0].files[0],f);
  assert.ok(!JSON.stringify(data).includes(ctx.project));
  assert.equal(readState(ctx,"project").entries[0].owned,true);
  rollback(ctx,id);
  assert.equal(readFileSync(log,"utf8"),raw);
  assert.equal(readFileSync(file,"utf8"),"old");
});
test("second write failure recovers previous bytes and disallows races",t=>{
  const ctx=setup(t);
  const old=join(ctx.project,"a");writeFileSync(old,"before");
  const mutations=[change(ctx,"project","a","after"),change(ctx,"global","sub/b","new")];
  assert.throws(()=>apply(ctx,mutations,i=>{if(i===1)throw Error("stop")}),/stop/);
  assert.equal(readFileSync(old,"utf8"),"before");
  assert.ok(!existsSync(join(ctx.global,"sub/b")));
  assert.deepEqual(pending(ctx),[]);
  writeFileSync(old,"edit");
  assert.throws(()=>apply(ctx,mutations));
  assert.equal(readFileSync(old,"utf8"),"edit");
});
test("interrupted process leaves a recoverable journal, no later edits are lost",t=>{
  const ctx=setup(t);
  const child=spawnSync(process.execPath,["--import","tsx","--input-type=module","-e",`
    import {apply,change} from "./src/engine/transaction.ts";
    const ctx=JSON.parse(process.argv[1]);
    apply(ctx,[change(ctx,"project","first","a"),change(ctx,"global","second","b")],i=>{if(i===1)process.exit(30)});
  `,JSON.stringify(ctx)],{encoding:"utf8",cwd:new URL("../",import.meta.url)});
  assert.equal(child.status,30,child.stderr);
  const [id]=pending(ctx); assert.ok(id);
  const j=join(ctx.global,".skpm/transactions",id+".json");
  if(process.platform!=="win32")assert.equal(statSync(j).mode&0o777,0o600);
  assert.throws(()=>apply(ctx,[change(ctx,"project","next","x")]));
  const f=join(ctx.project,"first");
  writeFileSync(f,"user");
  assert.throws(()=>rollback(ctx,id));
  assert.equal(readFileSync(f,"utf8"),"user");
  writeFileSync(f,"a");
  rollback(ctx,id);
  assert.deepEqual(pending(ctx),[]);
  assert.deepEqual(readdirSync(ctx.project),[]);
});
test("lock contention, duplicate paths, user edits and rollback guards",t=>{
  const ctx=setup(t), a=change(ctx,"project","alpha","x");
  assert.throws(()=>apply(ctx,[a,change(ctx,"project","Alpha","y")]));
  const id=apply(ctx,[a],()=>assert.throws(()=>apply(ctx,[a]),/lock/i));
  assert.throws(()=>rollback(ctx,"../x"));
  const other=join(ctx.global,"other");mkdirSync(other);
  assert.throws(()=>rollback(context(other,ctx.global),id));
  writeFileSync(join(ctx.project,"alpha"),"local");
  assert.throws(()=>rollback(ctx,id));
});
