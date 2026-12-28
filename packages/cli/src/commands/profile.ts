import type { Command } from "commander";
import { Channel, fail, keyOf, parseSelection, Scope, type Kind } from "@skillbrew/registry/v2";
import { profileByRef, readProfile, saveProfile, savedProfiles, transfer } from "../engine/profiles.js";
import { context } from "../engine/transaction.js";
import { createResolver } from "../engine/resolver.js";
import { flags, io, print, scoped, targetsOf, writeFlags, discovery } from "../interface.js";
import { applySelection } from "./upgrade.js";
import { recommend } from "./recommend.js";
import { autoSetup, formatAutoSummary } from "./auto.js";

const validAutoKinds: Kind[] = ["skill", "agent", "mcp", "rule", "command", "hook"];

export function registerSelections(root:Command){
  root.command("recommend").option("--project","Use project root (default)").option("--global","Use global root").action(async(_,c)=>{
    const o=flags(c);
    print(await recommend(context(o.root), { project: o.project, global: o.global }));
  });
  writeFlags(scoped(root.command("auto")))
    .description("Detect project stack, preview or apply verified skills/MCPs, and check stable upgrades without searching")
    .option("--apply", "Apply the verified plan (default is preview only)")
    .option("--kinds <list>", "Comma-separated kinds (default: skill,agent,mcp)")
    .option("-l, --limit <n>", "Maximum recommended items", "10")
    .option("--no-upgrade", "Skip checking installed packages for stable upgrades")
    .option("--no-recommend", "Skip recommending new packages for the project")
    .action(async (_, c) => {
      const o = flags(c) as ReturnType<typeof flags> & {
        apply?: boolean;
        kinds?: string;
        limit?: string;
        upgrade?: boolean;
        recommend?: boolean;
      };
      const kinds = o.kinds
        ? [...new Set(o.kinds.split(",").map(k => {
            const trimmed = k.trim() as Kind;
            if (!validAutoKinds.includes(trimmed)) fail("INPUT", `Unknown kind: ${trimmed}`);
            return trimmed;
          }))]
        : undefined;
      const limit = o.limit ? Number.parseInt(o.limit, 10) : 10;
      const res = await autoSetup(context(o.root), {
        ...o,
        ...io(o),
        targets: targetsOf(o),
        kinds,
        limit,
      });
      print(res, formatAutoSummary(res));
    });
  for(const kind of ["bundle","profile"] as const){
    const group=root.command(kind);
    discovery(group,kind);
    group.command("list").action(async(_,c)=>{
      const o=flags(c),ctx=context(o.root);
      const entries=await createResolver(ctx,{...io(o),dryRun:true}).list(Channel.parse(o.channel??"stable"));
      print({local:kind==="profile"?savedProfiles(ctx):[],catalog:entries.filter(e=>e.manifest.kind===kind).map(e=>({ref:keyOf(e.manifest),version:e.manifest.version}))});
    });
    writeFlags(group.command("apply <name>")).option("--check").action(async(name,_,c)=>{
      const o=flags(c),ctx=context(o.root),channel=Channel.parse(o.channel??"stable");
      const {ops}=await profileByRef(ctx,kind,name,channel,io(o));
      print(await applySelection(ctx,ops,createResolver(ctx,io(o)).resolve,o));
    });
    group.command("export <name>").action(async(name,_,c)=>{
      const o=flags(c);
      const result=await profileByRef(context(o.root),kind,name,Channel.parse(o.channel??"stable"),{...io(o),dryRun:true});
      print(result.profile);
    });
    if(kind!=="profile")continue;
    group.command("create <name>").requiredOption("--item <spec>","source:kind:id[@version],target,scope[,channel]",(v:string,items:string[])=>[...items,v],[] as string[])
      .option("--force").action((name,{item},c)=>{
        const o=flags(c);
        print(saveProfile(context(o.root),{schemaVersion:2,name,items:item.map(parseSelection)},o));
      });
    group.command("import <file>").option("--force").action((file,_,c)=>{
      const o=flags(c),ctx=context(o.root);
      print(saveProfile(ctx,readProfile(ctx,"project",file),o));
    });
  }
  writeFlags(root.command("sync [refs...]")).requiredOption("--target <targets>").requiredOption("--from <scope>")
    .requiredOption("--to <scope>").option("--move","Remove sources only after validating destination")
    .action(async(refs,{from,to,move},c)=>{
      const o=flags(c),ctx=context(o.root);
      const {ops,...direction}=transfer(ctx,refs,targetsOf(o)!,Scope.parse(from),Scope.parse(to),move);
      print({...direction,...await applySelection(ctx,ops,createResolver(ctx,io(o)).resolve,o)});
    });
}
