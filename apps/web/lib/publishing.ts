import {
  Definition, release, render, Problem, canonical, keyOf, compareVersion, fail, resolveGraph, type Published,
  type Channel, type Scope, type Target, type Manifest, sha, packageProfile,
} from "@skillbrew/registry/v2";

export type Policy="follow"|"maintain"|"pin";
export type Status="draft"|"submitted"|"approved"|"rejected"|"published"|"conflict"|"archived"|"deleted";
export type DraftRow={key:string;owner:string;rev:number;status:Status;digest:string;original:string|null;
  pending:string|null;policy:Policy;auto_publish:number;submitted:number;updated_at:string;reason:string};
export type Draft=DraftRow&{def:Definition;origin:Definition|null;pendingDef:Definition|null};
export type Preview={target:Target;scope:Scope;level:string;files:Record<string,string>;warnings:string[];
  trust:string[];permissions:string[];config?:unknown};
export function preview(input:Definition) {
  const def=Definition.parse(input);
  const manifest=release(def);
  const outputs:Preview[]=[];
  if(def.kind==="profile"||def.kind==="bundle"){
    packageProfile(def);
  }else for(const target of def.targets){
    if(target==="custom")continue;
    let supported=false;
    for(const scope of ["project","global"] as const){
      try{
        const {files,level,warnings,permissions,trust,config}=render(def,target,scope);
        outputs.push({target,scope,level,files,warnings,permissions,trust,config});
        supported=true;
      }catch(err){
        if(!(err instanceof Problem&&err.code==="UNSUPPORTED")) throw err;
        if(def.kind==="agent"){
          try{
            const {files,level,warnings,permissions,trust}=render(def,target,scope,{asSkill:true});
            outputs.push({target,scope,level,files,warnings,permissions,trust:[...trust,"Explicit --as-skill required"]});
            supported=true;
          }catch(fallback){if(!(fallback instanceof Problem&&fallback.code==="UNSUPPORTED"))throw fallback}
        }
      }
    }
    if(!supported)fail("UNSUPPORTED","Review target "+target);
  }
  if(!outputs.length&&!["profile","bundle"].includes(def.kind))fail("UNSUPPORTED","Select a verified host");
  return {manifest,outputs};
}
export function canDistribute(def:Definition,channel:Channel,available:Published[]) {
  if(!/^(MIT|Apache-2\.0|BSD-[23]-Clause|ISC|CC0-1.0|0BSD|Unlicense|MPL-2\.0|GPL-3.0-only|CC-BY-4.0)$/i.test(def.license))
    fail("VERIFY","Redistribution license review required");
  if(def.upstream&&!Object.keys(def.files).some(f=>/^LICENSE(?:\.|$)/i.test(f)))fail("VERIFY","Upstream license notice required");
  const {manifest,outputs}=preview(def);
  const entries=available.filter(a=>a.channel===channel||channel==="beta"&&a.channel==="stable");
  const prior=entries.find(a=>a.channel===channel&&keyOf(a)===keyOf(def));
  if(prior&&compareVersion(def.version,prior.version)<0)fail("CONFLICT","Publish a higher version");
  const graph=resolveGraph<Manifest>([manifest],[...entries.filter(a=>keyOf(a)!==keyOf(def)),manifest]);
  for(const d of graph)if(def.kind!=="profile"&&def.kind!=="bundle"&&def.targets.some(t=>!d.targets.includes(t)))
    fail("UNSUPPORTED","Dependency target mismatch: "+keyOf(d));
  const verification=outputs.map(o=>({target:o.target,scope:o.scope,level:o.level,outputHash:sha(canonical([o.files,o.config])),trust:o.trust.length}));
  return {manifest,verification};
}

export function compareFiles(a:Definition|null,b:Definition) {
  const old=a?.files??{};
  return [...new Set([...Object.keys(old),...Object.keys(b.files)])].sort().flatMap(path=>{
    if(old[path]===b.files[path])return [];
    return [{path,change:!(path in old)?"added":!(path in b.files)?"removed":"modified",
      before:old[path]===undefined?null:sha(old[path]),after:b.files[path]===undefined?null:sha(b.files[path])}];
  });
}

// A changed or deleted instruction is always held if both sides touched it.
export function reconcile(base:Definition,local:Definition,upstream:Definition) {
  const conflicts:string[]=[];
  function pick<T>(name:string,a:T,b:T,c:T):T {
    if(canonical(a)===canonical(c)||canonical(b)===canonical(c))return b;
    if(canonical(a)===canonical(b))return c;
    conflicts.push(name);
    return b;
  }
  const files:Record<string,string>={};
  for(const k of new Set([...Object.keys(base.files),...Object.keys(local.files),...Object.keys(upstream.files)])){
    const next=pick(k,base.files[k],local.files[k],upstream.files[k]);
    if(next!==undefined)files[k]=next;
    if(k in base.files && !(k in upstream.files))conflicts.push(k);
  }
  const merged={...local,revision:upstream.revision,files};
  for(const k of ["description","title","dependencies","requires","notes","overrides","targets","permissions","author","license","upstream","minCli"] as const){
    Object.assign(merged,{[k]:pick(k,base[k],local[k],upstream[k])});
  }
  if(compareVersion(upstream.version,local.version)>0)merged.version=upstream.version;
  if(canonical(upstream.permissions)!==canonical(base.permissions)||canonical(upstream.targets)!==canonical(base.targets)||
    canonical(upstream.overrides)!==canonical(base.overrides)||upstream.license!==base.license||
    ["hook","mcp","agent","command"].includes(upstream.kind)||Object.keys(files).some(f=>/\.(py|sh|exe|js|ts|mjs|ps1)$/i.test(f)))
    conflicts.push("review permissions and executable content");
  return {merged:conflicts.length?local:Definition.parse(merged),conflicts:[...new Set(conflicts)]};
}
