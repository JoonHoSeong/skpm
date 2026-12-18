import { existsSync } from "node:fs";
import { join, delimiter, dirname } from "node:path";
import { SUPPORTED_TARGETS, compatibility, kinds, type Target, type Scope } from "@skillbrew/registry/v2";
import { detectAgents } from "./init.js";
import { installed } from "../engine/planner.js";
import { type Context, pending } from "../engine/transaction.js";
import { cachedRegistryInfo } from "../lib/remote.js";
import { catalog } from "../engine/catalog.js";
import { bundledMeta } from "../engine/resolver.js";

const commands:Partial<Record<Target,string>>={cursor:"cursor-agent",antigravity:"agy",kiro:"kiro-cli",copilot:"copilot"};
export function detect(ctx:Context) {
  const markers=[".git","pnpm-workspace.yaml","package.json","pyproject.toml","go.mod","Cargo.toml"];
  const projects:string[]=[];
  for(let dir=ctx.project;dirname(dir)!==dir;dir=dirname(dir))
    if(markers.some(m=>existsSync(join(dir,m))))projects.push(dir);
  const binaries=SUPPORTED_TARGETS.filter(t=>!["custom","harness"].includes(t)&&(process.env.PATH??"").split(delimiter).filter(Boolean)
    .some(d=>(process.platform==="win32"?[".exe",".cmd"]:[""]).some(ext=>existsSync(join(d,(commands[t]??t)+ext)))));
  return {project:detectAgents(ctx.project),global:detectAgents(ctx.global,true),binaries,projects};
}
export function matrix(target?:Target,scope?:Scope) {
  return (target?[target]:SUPPORTED_TARGETS).flatMap(t=>(scope?[scope]:["project","global"] as Scope[])
    .flatMap(s=>kinds.map(k=>compatibility(k,t,s))));
}
export function doctor(ctx:Context) {
  const hosts=detect(ctx),entries=installed(ctx);
  const meta=entries.filter(e=>e.kind==="skill"&&e.id==="skillbrew").map(e=>{
    const active=catalog(ctx,e.channel).find(x=>x.manifest.kind==="skill"&&x.manifest.id==="skillbrew");
    const expected=active?.manifest.version??bundledMeta().version;
    return {target:e.target,scope:e.scope,current:e.version,expected,status:e.status,
      note:e.version===expected&&e.status==="installed"?"최신":"갱신 필요 · review skillbrew init --force --target "+e.target+" --"+e.scope};
  });
  return {hosts,meta,entries,interrupted:pending(ctx),cache:cachedRegistryInfo()};
}
