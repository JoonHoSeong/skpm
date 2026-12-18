import { isAbsolute, relative, sep } from "node:path";
import {
  Channel, checkPaths, checkPath, fail, Hash, Id, Kind, Scope, TargetSchema, Version, z, sha,
  GLOBAL_TARGET_PATHS, TARGET_PATHS, canonical, keyOf, Dependency, type Target,
} from "@skillbrew/registry/v2";
import { change, effective, inspect, hash, type Context } from "./transaction.js";

const legacy=z.object({
  id:Id,version:Version,target:TargetSchema,files:z.array(z.string().min(1)).min(1).max(128),
  installedAt:z.string().max(50).refine(s=>Number.isFinite(Date.parse(s))),
});
const entrySchema=legacy.extend({
  asSkill:z.boolean().optional(),level:z.enum(["native","converted","partial","unknown"]).optional(),
  source:Id,kind:Kind,base:z.string(),channel:Channel,pin:Version.optional(),
  digest:Hash,adapter:Version,revision:z.string().max(128),dependencies:z.array(Dependency),
  hashes:z.record(Hash.nullable()), permissions:z.array(z.string().max(256)),
  managedKeys:z.record(z.string()).default({}), disabled:z.boolean().default(false),
  publisher:z.string().max(150).optional(), policy:z.enum(["manual","automatic"]).default("manual"),
});
export type Entry=z.infer<typeof entrySchema>&{owned:boolean};
export type State={scope:Scope;entries:Entry[];extra:Record<string,unknown>;raw:Buffer|null;receipt:Buffer|null};
export const logName=(scope:Scope)=>scope==="project"?".skpm.json":".skpm/installed.json";
export const receiptName=(ctx:Context,scope:Scope)=>".skpm/receipts/"+sha(scope+"\\n"+ctx[scope])+".json";
export const identity=(e:Entry)=>[keyOf(e),e.target,e.base].join(":");
export const oldBases=(target:Target,scope:Scope)=>target==="custom"?[]:[(scope==="global"?GLOBAL_TARGET_PATHS:TARGET_PATHS)[target]];
import { skillBase } from "@skillbrew/registry/v2";
function localPath(ctx:Context,scope:Scope,f:string) {
  if(isAbsolute(f)&&scope==="project") fail("VERIFY","Absolute project path");
  const rel=isAbsolute(f)?relative(ctx.global,f):f;
  return checkPath(rel.split(sep).join("/"));
}
function derive(ctx:Context,scope:Scope,input:unknown):Entry {
  const e=legacy.parse(input);
  const files=e.files.map(f=>localPath(ctx,scope,f));
  const marker="/"+e.id+"/";
  const pos=files[0].lastIndexOf(marker);
  if(pos<1)fail("VERIFY","Invalid installation root: "+files[0]);
  const base=checkPath(files[0].slice(0,pos));
  const allowed=[skillBase(e.target,scope),...oldBases(e.target,scope)];
  if((e.target!=="custom"&&!allowed.includes(base))||files.some(f=>!f.startsWith(base+marker)))fail("VERIFY","Invalid legacy ownership");
  const hashes=Object.fromEntries(files.map(f=>[f,hash(inspect(ctx,scope,f))]));
  return {...e,kind:"skill",source:e.id==="skillbrew"?"skillbrew":"legacy",files,base,
    channel:"stable",hashes,permissions:[],dependencies:[],policy:"manual",disabled:false,managedKeys:{},
    digest:sha(canonical(hashes)),adapter:"0.0.0",revision:"unknown",owned:false};
}
function proof(entry:Entry) {
  const {owned,...data}=entry;
  return sha(canonical(data));
}
export function readState(ctx:Context,scope:Scope):State {
  const raw=inspect(ctx,scope,logName(scope));
  const receipt=inspect(ctx,"global",receiptName(ctx,scope));
  const proofs=receipt?z.record(Hash).parse(JSON.parse(receipt.toString())):{};
  const parsed=z.object({skills:z.array(z.unknown()),packages:z.array(z.unknown()).optional(),schemaVersion:z.literal(2).optional()}).passthrough()
    .parse(raw?JSON.parse(raw.toString()):{skills:[]});
  const {skills,packages,schemaVersion,...extra}=parsed;
  const entries=[...skills,...(packages??[])].map((record,index)=>{
    const r=z.record(z.unknown()).parse(record);
    if(!("kind" in r)) {
      if(index>=skills.length)fail("VERIFY","Invalid package record");
      return derive(ctx,scope,r);
    }
    const data=entrySchema.parse(r);
    if((index<skills.length)!==(data.kind==="skill"))fail("VERIFY","Incorrect package type");
    const files=data.files.map(f=>localPath(ctx,scope,f));
    checkPath(data.base);checkPaths(files);
    if(files.some(f=>!Object.hasOwn(data.hashes,f)))fail("VERIFY","Missing receipt hash");
    const entry:Entry={...data,files,owned:false};
    entry.owned=proofs[identity(entry)]===proof(entry);
    return entry;
  });
  if(new Set(entries.map(identity)).size!==entries.length)fail("CONFLICT","Duplicate installation receipt");
  return {entries,extra,scope,raw,receipt};
}
export function stateChanges(ctx:Context,state:State) {
  const {scope,entries,extra}=state;
  const proofs=Object.fromEntries(entries.filter(e=>e.owned).map(e=>[identity(e),proof(e)]));
  const records=entries.map(({owned,...record})=>record);
  const json=(v:unknown)=>JSON.stringify(v,null,2)+"\n";
  const log={...extra,schemaVersion:2,skills:records.filter(e=>e.kind==="skill"),packages:records.filter(e=>e.kind!=="skill")};
  const output=[change(ctx,scope,logName(scope),json(log)),change(ctx,"global",receiptName(ctx,scope),json(proofs))];
  if(output[0].before!==hash(state.raw)||output[1].before!==hash(state.receipt))fail("CONFLICT","Installation state changed");
  return effective(output);
}
export function migration(ctx:Context,scope:Scope) {
  const state=readState(ctx,scope);
  const unverified=state.entries.filter(e=>!e.owned);
  for(const e of unverified){
    if(e.adapter!=="0.0.0"||e.kind!=="skill"||e.target==="custom")fail("VERIFY","Untrusted record: "+identity(e));
    const original=derive(ctx,scope,e);
    if(proof(original)!==proof(e))fail("VERIFY","Invalid migration data");
    e.owned=true;
  }
  return {unverified:unverified.map(e=>({key:identity(e),files:e.files})),changes:unverified.length?stateChanges(ctx,state):[]};
}
