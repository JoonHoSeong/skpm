import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Definition } from "@skillbrew/registry/v2";
import { plan,execute,fromDefinition,summary,installed } from "../src/engine/planner.ts";
import { context,rollback } from "../src/engine/transaction.ts";

const raw="---\nname: alpha\ndescription: Alpha\n---\nHello";
const make=(o={})=>Definition.parse({source:"ecc",id:"alpha",kind:"skill",targets:["codex","claude","antigravity"],description:"Skill",author:"Test",license:"MIT",revision:"a".repeat(40),version:"1.0.0",files:{"SKILL.md":raw},...o});
const req=(o={})=>({action:"add",target:"codex",scope:"project",kind:"skill",ref:"alpha",...o});
function setup(t) {
  const tmp=fs.mkdtempSync(join(tmpdir(),"skb-engine-"));
  t.after(()=>fs.rmSync(tmp,{force:true,recursive:true}));
  for(const name of ["home","a","b"]) fs.mkdirSync(join(tmp,name));
  const ctx=context(join(tmp,"a"),join(tmp,"home")), other=context(join(tmp,"b"),ctx.global);
  const build=(ops,def=make(),opts={})=>plan(ctx,ops,async op=>fromDefinition(def,op),opts);
  return {ctx,other,build,file:join(ctx.project,".agents/skills/alpha/SKILL.md")};
}
test("mixed scope, preview, repeated plan, shared ownership, targeted removal and rollback", async t=>{
  const {ctx,other,build,file}=setup(t);
  const ops=[req(),req({target:"antigravity"}),req({scope:"global"})];
  const p=await build(ops);
  assert.equal(summary(p).items.length,3);
  assert.deepEqual(fs.readdirSync(ctx.project),[]);
  assert.deepEqual(fs.readdirSync(ctx.global),[]);
  execute(ctx,p);
  assert.equal(installed(other).length,1);
  assert.equal(installed(ctx).length,3);
  assert.equal((await build(ops)).changes.length,0);
  execute(ctx,await build([req({action:"remove"})]));
  assert.equal(fs.readFileSync(file,"utf8"),raw);
  const tx=execute(ctx,await build([req({action:"remove",target:"antigravity"})]));
  assert.ok(!fs.existsSync(file));
  rollback(ctx,tx);
  assert.equal(fs.readFileSync(file,"utf8"),raw);
  assert.equal(installed(ctx).length,2);
});
test("replaces unchanged files only, repairs missing and preserves modified files", async t=>{
  const {ctx,build,file}=setup(t);
  execute(ctx,await build([req()],make({files:{"SKILL.md":raw,"obsolete.md":"old"}})));
  const up=req({action:"upgrade"});
  const v2=make({version:"1.2.0",files:{"SKILL.md":raw+"2"}});
  fs.writeFileSync(file,"local");
  await assert.rejects(build([up],v2),/modified/i);
  assert.equal(fs.readFileSync(file,"utf8"),"local");
  const tx=execute(ctx,await build([up],v2,{force:true}));
  assert.ok(!fs.existsSync(join(file,"../obsolete.md")));
  rollback(ctx,tx);
  assert.equal(fs.readFileSync(file,"utf8"),"local");
  fs.unlinkSync(file);
  execute(ctx,await build([up],v2));
  assert.equal(fs.readFileSync(file,"utf8"),raw+"2");
  await assert.rejects(build([up]),/downgrade/i);
  await assert.rejects(build([up],make({version:"1.2.0"})),/immutable/i);
});
test("permission and execution trust pinned to plan digest; stale file blocks writes",async t=>{
  const {ctx,build,file}=setup(t);
  const def=make({files:{"SKILL.md":raw,"run.sh":"exit 10"}});
  const p=await build([req()],def,{force:true});
  assert.throws(()=>execute(ctx,p),/trust/i);
  assert.throws(()=>execute(ctx,p,{trust:"other"}));
  assert.ok(!fs.existsSync(file));
  execute(ctx,p,{trust:p.id});
  const upgrade=await build([req({action:"upgrade"})],make({version:"1.1.0",permissions:["network"]}));
  assert.throws(()=>execute(ctx,upgrade));
  fs.writeFileSync(file,"user");
  assert.throws(()=>execute(ctx,upgrade,{trust:upgrade.id}),/changed/i);
});
test("unrelated type or source cannot take ownership, unsupported target and pins are safe",async t=>{
  const {ctx,build}=setup(t);
  execute(ctx,await build([req({pin:"1.0.0"})]));
  await assert.rejects(build([req({ref:"other:skill:alpha"})],make({source:"other"}),{force:true}));
  await assert.rejects(build([req({target:"pi"})]));
  const p=await build([req({action:"upgrade"})],make({version:"2.0.0"}));
  assert.equal(p.changes.length,0);
  assert.match(JSON.stringify(summary(p)),/pinned/i);
  assert.equal(installed(ctx)[0].version,"1.0.0");
});
test("separate identities with the same id, scope and target",async t=>{
  const {ctx,build,file}=setup(t);
  const agent=make({kind:"agent",files:{"AGENT.md":raw}});
  execute(ctx,await build([req()]));
  const agentPlan=await build([req({kind:"agent"})],agent);
  assert.throws(()=>execute(ctx,agentPlan),/trust/i);
  execute(ctx,agentPlan,{trust:agentPlan.id});
  assert.equal(installed(ctx).length,2);
  execute(ctx,await build([req({kind:"agent",action:"remove"})]));
  assert.equal(fs.readFileSync(file,"utf8"),raw);
  assert.equal(installed(ctx)[0].kind,"skill");
});

test("registered projects protect exact global dependencies, changed state invalidates plans",async t=>{
  const {ctx,other,build}=setup(t);
  const {register}=await import("../src/engine/projects.ts");
  register(ctx,true);
  execute(ctx,await build([req({scope:"global"})]));
  const consumer=make({id:"consumer",dependencies:["ecc:skill:alpha@1.0.0"],files:{"SKILL.md":raw.replace("alpha","consumer")}});
  const resolve=async op=>fromDefinition(op.ref==="consumer"?consumer:make(),op);
  const rm=[req({scope:"global",action:"remove"})];
  const before=await plan(other,rm,resolve);
  execute(ctx,await plan(ctx,[req({ref:"consumer"})],resolve));
  assert.equal(installed(ctx).length,2);
  assert.throws(()=>execute(other,before),/changed/);
  await assert.rejects(plan(other,rm,resolve),/requires/);
  execute(ctx,await plan(ctx,[req({ref:"consumer",action:"remove"})],resolve));
  execute(other,await plan(other,rm,resolve));
  assert.equal(installed(ctx).length,0);
});
test("config receipts verify individual keys, hook updates retain order and user settings",async t=>{
  const {ctx,build}=setup(t);
  const hook=(id:string)=>make({id,kind:"hook",targets:["claude"],files:{"hook.json":JSON.stringify({command:"node",args:[id+".js"],event:"Stop"})}});
  const op=(id:string)=>req({ref:id,kind:"hook",target:"claude"});
  for(const id of ["first","second"]){
    const p=await build([op(id)],hook(id));
    execute(ctx,p,{trust:p.id});
  }
  const file=join(ctx.project,".claude/settings.local.json");
  const config=JSON.parse(fs.readFileSync(file,"utf8"));
  config.extra=true;
  fs.writeFileSync(file,JSON.stringify(config));
  assert.ok(installed(ctx).every(e=>e.status==="installed"));
  const again=await build([op("first")],hook("first"));
  assert.equal(again.changes.length,0);
  config.hooks.Stop[0].hooks[0].command="changed";
  fs.writeFileSync(file,JSON.stringify(config));
  assert.equal(installed(ctx).find(e=>e.id==="first").status,"check");
  await assert.rejects(build([{...op("first"),action:"remove"}],hook("first")),/changed/);
});
test("shared paths can upgrade as a group, one host alone cannot change the other's bytes",async t=>{
  const {ctx,build,file}=setup(t);
  const ops=[req(),req({target:"antigravity"})];
  execute(ctx,await build(ops));
  const second=make({version:"1.1.0",files:{"SKILL.md":raw+"2"}});
  await assert.rejects(build([req()],second),/shared/i);
  execute(ctx,await build(ops,second));
  assert.equal(fs.readFileSync(file,"utf8"),raw+"2");
  assert.ok(installed(ctx).every(e=>e.status==="installed"&&e.version==="1.1.0"));
});

test("host observations are local, expire with changed bytes and cannot mark a fallback as a native call",async t=>{
  const {ctx,build,file}=setup(t);
  const {observe}=await import("../src/engine/activation.ts");
  execute(ctx,await build([req()]));
  const entry=installed(ctx)[0];
  assert.equal(entry.activation,"needs-restart");
  const before=fs.readFileSync(join(ctx.project,".skpm.json"),"utf8");
  observe(ctx,entry,"recognized","1.2.3",true);
  assert.equal(installed(ctx)[0].activation,"needs-restart");
  observe(ctx,entry,"recognized","1.2.3");
  assert.equal(installed(ctx)[0].activation,"recognized");
  assert.equal(fs.readFileSync(join(ctx.project,".skpm.json"),"utf8"),before);
  fs.writeFileSync(file,"changed");
  assert.equal(installed(ctx)[0].activation,"failed");
  assert.throws(()=>observe(ctx,installed(ctx)[0],"called","1.2.3"));
  const fallback=make({kind:"agent",id:"review",targets:["cursor"],files:{"AGENT.md":raw.replace("alpha","review")}});
  const op=req({ref:"review",kind:"agent",target:"cursor",asSkill:true});
  const p=await build([op],fallback);
  execute(ctx,p,{trust:p.id});
  const copy=installed(ctx).find(e=>e.id==="review");
  assert.equal(copy.effectiveKind,"skill");
  assert.equal(copy.level,"partial");
  assert.throws(()=>observe(ctx,copy,"called","1.2.3"),/independent/);
  assert.equal((await build([{...op,asSkill:undefined,action:"upgrade"}],fallback)).changes.length,0);
});

