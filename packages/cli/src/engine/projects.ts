import { isAbsolute } from "node:path";
import { fail, keyOf, type Scope, z } from "@skillbrew/registry/v2";
import { apply, change, context, hash, inspect, type Context } from "./transaction.js";
import { readState, identity, logName, receiptName, type Entry } from "./state.js";

const path=".skpm/projects.json";
export function registered(ctx:Context) {
  const bytes=inspect(ctx,"global",path);
  return bytes?z.array(z.string().max(4096).refine(isAbsolute)).max(512).parse(JSON.parse(bytes.toString())):[];
}
export function register(ctx:Context,add:boolean,dry=false) {
  const roots=new Set(registered(ctx));
  if(add)roots.add(ctx.project);else roots.delete(ctx.project);
  if(roots.size>512)fail("INPUT","Too many registered projects");
  const projects=[...roots].sort();
  const transaction=dry?undefined:apply(ctx,[change(ctx,"global",path,JSON.stringify(projects,null,2)+"\n")]);
  return {projects,transaction};
}
export type Guard={root:string;path:string;digest:string|null};
export function stateGuards(ctx:Context,scope:Scope,raw:Buffer|null,receipt:Buffer|null):Guard[]{
  return [{root:ctx[scope],path:logName(scope),digest:hash(raw)},{root:ctx.global,path:receiptName(ctx,scope),digest:hash(receipt)}];
}
export function protectDependencies(ctx:Context,globals:Entry[],changed:Set<string>,approved?:string[]) {
  const guards:Guard[]=[];
  if(!approved) guards.push({root:ctx.global,path,digest:hash(inspect(ctx,"global",path))});
  for(const project of new Set(approved??registered(ctx))){
    if(project===ctx.project)continue;
    let other:Context;
    try{other=context(project,ctx.global)}catch{fail("CONFLICT","A registered project is missing. Check skillbrew project list.")}
    if(other.project!==project)fail("VERIFY","Registered project path changed");
    const state=readState(other,"project");
    guards.push(...stateGuards(other,"project",state.raw,state.receipt));
    for(const e of state.entries)for(const ref of e.dependencies){
      const [k,v]=ref.split("@");
      if(!changed.has(e.target+":"+k))continue;
      const match=(d:Entry)=>d.target===e.target&&keyOf(d)===k;
      const dep=state.entries.find(match)??globals.find(match);
      if(!dep?.owned||dep.disabled||dep.version!==v)
        fail("CONFLICT","Registered project: "+identity(e)+" requires "+ref);
    }
  }
  return guards;
}
