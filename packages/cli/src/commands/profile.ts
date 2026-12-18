import type { Command } from "commander";
import { Channel, keyOf, parseSelection, Scope } from "@skillbrew/registry/v2";
import { profileByRef, readProfile, saveProfile, savedProfiles, transfer } from "../engine/profiles.js";
import { context } from "../engine/transaction.js";
import { createResolver } from "../engine/resolver.js";
import { flags, io, print, targetsOf, writeFlags, discovery } from "../interface.js";
import { applySelection } from "./upgrade.js";
import { recommend } from "./recommend.js";

export function registerSelections(root:Command){
  root.command("recommend").action(async(_,c)=>print(await recommend(context(flags(c).root))));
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
