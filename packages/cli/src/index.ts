import { observe } from "./engine/activation.js";
import { list } from "./commands/list.js";
import { registered, register } from "./engine/projects.js";
import { registerSelections } from "./commands/profile.js";
import { localUi } from "./engine/ui.js";
import { Command, Option, CommanderError } from "commander";
import { cliVersion, exitCodes, fail, Problem, z } from "@skillbrew/registry/v2";
import { context, apply, rollback, rollbackPlan, history } from "./engine/transaction.js";
import { sources, syncSource, detach } from "./engine/catalog.js";
import { migration } from "./lib/install-log.js";
import { detect, doctor, matrix } from "./commands/doctor.js";
import { update, formatUpdate } from "./commands/update.js";
import { registerKind, print, flags, isJson, mutate, scoped, writeFlags, scopeOf, targetsOf, io, registerInventory, registerDiscover } from "./interface.js";

const program=new Command().name("skillbrew").description("AI Agent Skill Package Manager").version(cliVersion)
  .option("--json","Machine readable contract v2")
  .option("--dry-run","Plan without writing any file or cache")
  .option("--offline","Use only verified local data")
  .addOption(new Option("--online","Require a fresh hosted index").conflicts("offline"))
  .option("--root <directory>","Project root").option("--channel <name>","stable or beta")
  .showHelpAfterError(!isJson).exitOverride().configureOutput({writeErr:s=>{if(!isJson)process.stderr.write(s)}});
for(const kind of ["skill","agent","rule","command","hook","mcp"] as const)registerKind(program,kind);
writeFlags(scoped(program.command("init")))
  .addOption(new Option("--all","Register all supported hosts").conflicts("target"))
  .action(async(_,c)=>mutate("init","skill",["skillbrew:skill:skillbrew"],flags(c)));
program.command("update").option("--url <url>").option("--hosted-only").option("--legacy-only")
  .action(async(opts,c)=>{
    const o=io(flags(c));
    const res=await update(context(flags(c).root),{...o,...opts});
    print(res,formatUpdate(res,o.dryRun));
  });
scoped(program.command("verify <ref>")).option("--observed <outcome>").option("--host-version <version>")
  .action((ref,{observed,hostVersion},c)=>{
    const o=flags(c),ctx=context(o.root),scope=scopeOf(o),targets=targetsOf(o);
    if(!scope||targets?.length!==1||!ref.includes(":"))fail("INPUT","Specify source:kind:id, one target and one scope");
    const entries=list(ctx,undefined,scope,targets,[ref]);
    if(entries.length!==1)fail("INPUT","Choose exactly one installed package");
    if(!observed)return print(entries[0]);
    if(!hostVersion)fail("INPUT","Provide the tested --host-version");
    print(observe(ctx,entries[0],observed,hostVersion,o.dryRun));
  });
program.command("doctor").action((_,c)=>print(doctor(context(flags(c).root))));
program.command("detect").action((_,c)=>print(detect(context(flags(c).root))));
scoped(program.command("compatibility")).action((_,c)=>{
  const o=flags(c),targets=targetsOf(o);
  print(targets?targets.flatMap(t=>matrix(t,scopeOf(o))):matrix(undefined,scopeOf(o)));
});
program.command("rollback <transaction-id>").option("--expected <digest>").action((id,_,c)=>{
  const ctx=context(flags(c).root);
  const reviewed=rollbackPlan(ctx,id);
  if(!flags(c).dryRun)rollback(ctx,id,flags(c).expected??reviewed.planId);
  print({...reviewed,preview:Boolean(flags(c).dryRun)});
});
program.command("history").action((_,c)=>print(history(context(flags(c).root))));
scoped(program.command("migrate")).option("--adopt","Confirm ownership of reviewed legacy files").action((opts,c)=>{
  const o=flags(c),ctx=context(o.root),m=migration(ctx,scopeOf(o)??"project");
  if(!o.dryRun&&m.unverified.length&&!opts.adopt)fail("TRUST","Inspect migrate --dry-run before --adopt");
  print({unverified:m.unverified,transaction:o.dryRun?undefined:apply(ctx,m.changes)});
});

registerSelections(program);
registerInventory(program);
registerDiscover(program);
const project=program.command("project");
project.command("list").action((_,c)=>print(registered(context(flags(c).root))));
for(const action of ["register","unregister"])
  project.command(action).action((_,c)=>print(register(context(flags(c).root),action==="register",flags(c).dryRun)));
const source=program.command("source");
source.command("list").action((_,c)=>print(sources(context(flags(c).root)).map(({name,updatedAt,entries,skipped})=>({name,updatedAt,count:entries.length,skipped}))));
source.command("add <name>").option("--path <directory>").option("--url <url>").option("--checksum <sha256>")
  .action(async(name,options,c)=>print(await syncSource(context(flags(c).root),name,{...io(flags(c)),...options})));
source.command("sync <name>").action(async(name,_,c)=>print(await syncSource(context(flags(c).root),name,io(flags(c)))));
source.command("remove <name>").action((name,_,c)=>print(detach(context(flags(c).root),name,flags(c).dryRun)));

program.command("ui").option("--project-root <paths...>","Additional authorized projects")
  .action(async(opts,c)=>{
    const o=flags(c);
    if(o.dryRun)return print({host:"127.0.0.1",session:"not started"});
    const ui=await localUi(context(o.root),opts.projectRoot??[],{offline:io(o).offline||!o.online});
    print({origin:ui.origin,credentialFile:ui.file,expiresMinutes:15});
    const stop=()=>{void ui.close()};
    process.once("SIGINT",stop);process.once("SIGTERM",stop);
  });
program.parseAsync(process.argv).catch((e:unknown)=>{
  if(e instanceof CommanderError&&!e.exitCode)return;
  const code=e instanceof Problem?e.code:e instanceof CommanderError||e instanceof z.ZodError?"INPUT":"VERIFY";
  const message=e instanceof z.ZodError?e.issues.slice(0,4).map(i=>i.path.join(".")+" "+i.message).join(", "):
    e instanceof SyntaxError?"Invalid JSON or corrupted state":e instanceof Error?e.message:"Unexpected failure";
  const next=e instanceof Problem?e.next:"Review input and configuration";
  process.exitCode=isJson?exitCodes[code]:1;
  if(isJson)console.log(JSON.stringify({schemaVersion:2,cliVersion,ok:false,exitCode:process.exitCode,error:{code,message,next}}));
  else console.error(code,message,next);
});
