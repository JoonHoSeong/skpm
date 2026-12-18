import { Command, Option } from "commander";
import { canonicalTarget, Channel, cliVersion, fail, Id, keyOf, type Kind, type Scope, type Target, TargetSchema } from "@skillbrew/registry/v2";
import { context } from "./engine/transaction.js";
import { createResolver } from "./engine/resolver.js";
import { list } from "./commands/list.js";
import { selected } from "./commands/remove.js";
import { asSkill, search, type SearchOptions } from "./commands/search.js";
import { infoText } from "./commands/info.js";
import { detectAgents, hostNames } from "./commands/init.js";
import { applySelection, type ApplyOptions } from "./commands/upgrade.js";
import type { Operation } from "./engine/planner.js";

export type Flags=ApplyOptions&SearchOptions&{
  root?:string;project?:boolean;global?:boolean;target?:string;dir?:string;channel?:string;pin?:string;unpin?:boolean;
  relocate?:boolean;json?:boolean;offline?:boolean;asSkill?:boolean;online?:boolean;yes?:boolean;
};
export const isJson=process.argv.slice(2).includes("--json");
export const flags=(c:Command)=>c.optsWithGlobals() as Flags;
export function io(o:Flags){
  return {dryRun:Boolean(o.dryRun||o.check),offline:o.offline||process.env.SKILLBREW_OFFLINE==="1",online:o.online};
}
export function print(result:unknown,text?:string){
  if(isJson)console.log(JSON.stringify({schemaVersion:2,cliVersion,ok:true,exitCode:0,result}));
  else console.log((text??JSON.stringify(result,null,2)).replace(/[\x00-\x08\x0b-\x1f\x7f]/g,""));
}
export function scoped(c:Command){
  return c.option("-t, --target <targets>","Host names separated by commas")
    .addOption(new Option("--project","Use the project root").conflicts("global"))
    .option("-g, --global","Use the local user scope");
}
export function writeFlags(c:Command){
  return c.option("-f, --force","Back up and replace explicitly reviewed files")
    .option("--trust <digest>","Approve specific reviewed permissions or executable code")
    .option("--expected <digest>","Require matching plan")
    .option("-y, --yes","Non-interactive, no safety bypass");
}
export const targetsOf=(opts:Flags)=>opts.target===undefined?undefined:
  [...new Set(opts.target.split(",").map(t=>TargetSchema.parse(canonicalTarget(t.trim()))))];
export const scopeOf=(o:Flags):Scope|undefined=>o.global?"global":o.project?"project":undefined;

export async function mutate(action:Operation["action"],kind:Kind,ids:string[],o:Flags) {
  const ctx=context(o.root),scope=scopeOf(o)??"project", channel=o.channel?Channel.parse(o.channel):undefined;
  const resolver=createResolver(ctx,io(o));
  const explicit=targetsOf(o);
  if(kind!=="skill"&&(!explicit||!scopeOf(o)))fail("INPUT","Specify --target and --project or --global");
  if(isJson && (action==="add"||action==="init") && (!explicit&&!o.all||!scopeOf(o)))
    fail("INPUT","Automation requires explicit target and scope");
  if(o.dir&&(explicit?.length!==1||explicit[0]!=="custom"))fail("INPUT","--dir requires only --target custom");
  let ops:Operation[]=[];
  let notice="";
  if(action==="add"||action==="init"){
    let targets=explicit??(o.all?hostNames.filter(n=>scope==="global"||n!=="hermes"):detectAgents(ctx[scope],scope==="global"));
    if(!targets.length&&action==="init"&&scope==="project")targets=detectAgents(ctx.global);
    if(!targets.length&&action==="add")targets=["claude"];
    if(!targets.length)fail("INPUT","No agent detected. Specify --target");
    if(!explicit)notice="자동 감지된 타깃: "+targets.join(", ")+"\n";
    for(const target of targets)for(const ref of ids)ops.push({ref,target,scope,action,kind});
  }else ops=selected(ctx,action,ids,kind,scope,explicit);
  if(!ops.length)return print({items:[],paths:[],warnings:["No installed packages"]});
  ops=ops.map(op=>({...op,channel,pin:o.pin,unpin:o.unpin,dir:o.dir,asSkill:o.asSkill,relocate:o.relocate}));
  const result=await applySelection(ctx,ops,resolver.resolve,o);
  const lines=result.items.map(i=>[i.scope,i.target,i.ref,i.from&&i.version?i.from+" → "+i.version:i.version??"",i.status,...i.warnings,i.next].join(" "));
  print(result,notice+lines.join("\n")+"\n"+JSON.stringify({paths:result.paths,trust:result.trust,planId:result.planId,transaction:result.transaction},null,2));
}
export function discovery(group:Command,kind:Kind) {
  group.command("search <keywords...>").option("-l, --limit <n>").option("-p, --page <n>").option("-a, --all").option("--lang <locale>").option("--source <name>","Filter by source (e.g. ecc, mcp-official, voltagent-subagents)")
    .action(async(words:string[],_,c:Command)=>{
      const o=flags(c),resolver=createResolver(context(o.root),{...io(o),dryRun:true});
      const packages=(await resolver.list(Channel.parse(o.channel??"stable"))).filter(x=>x.manifest.kind===kind).map(x=>asSkill(x.manifest));
      if(kind==="skill"){
        packages.push(...await resolver.visibleLegacy(Channel.parse(o.channel??"stable")));
      }
      const result=search(words,packages,kind,o);
      print(result.data,result.text);
    });
  group.command("info <ref>").option("--lang <locale>").action(async(ref:string,_,c:Command)=>{
    const o=flags(c),resolver=createResolver(context(o.root),{...io(o),dryRun:true});
    const items=(await resolver.list(Channel.parse(o.channel??"stable"))).filter(x=>x.manifest.kind===kind&&(x.manifest.id===ref||keyOf(x.manifest)===ref));
    if(items.length>1)fail("INPUT","Choose: "+items.map(i=>keyOf(i.manifest)).join(", "));
    if(items.length)return print(items[0].manifest);
    if(kind==="skill"){
      const skill=(await resolver.visibleLegacy(Channel.parse(o.channel??"stable"))).find(s=>s.id===ref.replace(/^legacy:skill:/,""));
      if(skill)return print(skill,infoText(skill,o.lang));
    }
    fail("INPUT","Not found: "+ref);
  });
}

export function registerKind(root:Command,kind:Kind) {
  const group=kind==="skill"?root:root.command(kind).description(kind+" packages");
  discovery(group,kind);
  scoped(group.command("list")).action((_,c:Command)=>{
    const o=flags(c);
    print(list(context(o.root),kind==="skill"?undefined:kind,scopeOf(o),targetsOf(o)));
  });
  for(const action of ["add","upgrade","remove","disable","enable"] as const){
    const cmd=scoped(group.command(action+(action==="upgrade"?" [ids...]":" <ids...>")));
    if(action==="add"||action==="upgrade"){
      writeFlags(cmd).option("--pin <version>").option("--unpin").option("--relocate","Move to the current host path");
      if(kind==="skill")cmd.option("--dir <path>");
      if(kind==="agent")cmd.option("--as-skill","Instructions only");
    }
    if(action!=="add"&&action!=="upgrade")cmd.option("--expected <digest>","Require matching plan");
    if(action==="upgrade")cmd.option("--check");
    cmd.action(async(ids:string[],_,c:Command)=>mutate(action,kind,ids,flags(c)));
  }
}
