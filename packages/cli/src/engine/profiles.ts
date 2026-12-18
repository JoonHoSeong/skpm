import { existsSync, readdirSync } from "node:fs";
import {
  canonical, cliVersion, compareVersion, fail, Id, keyOf, packageProfile, presets, selectPackage, sha,
  validateProfile, type Profile, type Channel, type Kind, type Scope, type Target,
} from "@skillbrew/registry/v2";
import { apply, checked, change, read, type Context } from "./transaction.js";
import { installed, type Operation } from "./planner.js";
import { materialize } from "./catalog.js";
import { createResolver, type ResolveOptions } from "./resolver.js";

const folder=".skpm/profiles";
const pathFor=(name:string)=>folder+"/"+Id.parse(name)+".json";
export function savedProfiles(ctx:Context) {
  const dir=checked(ctx.global,folder,true);
  const local=existsSync(dir)?readdirSync(dir).filter(f=>f.endsWith(".json")).map(f=>readProfile(ctx,"global",folder+"/"+f)):[];
  return [...presets,...local];
}
export function readProfile(ctx:Context,scope:Scope,path:string) {
  const bytes=read(ctx[scope],path,128*1024);
  if(!bytes)fail("INPUT","No profile at "+path);
  const profile=validateProfile(JSON.parse(bytes.toString()));
  if(scope==="global"&&path!==pathFor(profile.name))fail("VERIFY","Profile name does not match its file");
  return profile;
}
export function saveProfile(ctx:Context,input:unknown,opts:{dryRun?:boolean;force?:boolean}) {
  const profile=validateProfile(input);
  if(presets.some(p=>p.name===profile.name))fail("CONFLICT","Choose a name other than a built-in profile");
  const path=pathFor(profile.name);
  const next=change(ctx,"global",path,JSON.stringify(profile,null,2)+"\n");
  if(next.before&&next.before!==sha(next.data!)&&!opts.force)fail("CONFLICT","Existing profile. Review --force.");
  return {profile,path,transaction:opts.dryRun?undefined:apply(ctx,[next])};
}
export function profileOps(input:unknown,binding?:{digest:string;review?:string}):Operation[]{
  const {items}=validateProfile(input);
  return items.map(({ref,target,scope,channel,pin,mode})=>({
    action:"add",kind:ref.split(":")[1] as Kind,ref,target,scope,channel,pin,policy:mode,
    group:binding,
  }));
}
export async function profileByRef(ctx:Context,kind:"bundle"|"profile",ref:string,channel:Channel,opts:ResolveOptions){
  const local=kind==="profile"?savedProfiles(ctx).find(p=>p.name===ref):undefined;
  if(local)return {profile:local,ops:profileOps(local)};
  const candidates=await createResolver(ctx,opts).list(channel);
  const m=selectPackage(candidates.map(c=>c.manifest),ref,kind);
  const selected=candidates.find(c=>c.manifest===m)!;
  if(compareVersion(m.minCli,cliVersion)>0)fail("UNSUPPORTED","Requires Skillbrew "+m.minCli);
  const def=await materialize(ctx,selected,opts);
  const profile=packageProfile(def);
  const review=selected.builtin?undefined:"Review all targets and scopes from "+keyOf(m)+"@"+m.version;
  return {profile,ops:profileOps(profile,{digest:m.digest,review})};
}
export function transfer(ctx:Context,refs:string[],targets:Target[],from:Scope,to:Scope,move=false) {
  if(from===to||!targets.length)fail("INPUT","Specify --target and distinct --from and --to");
  const inventory=installed(ctx).filter(e=>targets.includes(e.target));
  const source=inventory.filter(e=>e.scope===from&&(!refs.length||refs.includes(keyOf(e))));
  if(!source.length||refs.some(ref=>!source.some(e=>keyOf(e)===ref)))fail("INPUT","Choose installed source:kind:id values");
  const extra=inventory.filter(e=>e.scope===to&&!source.some(s=>s.target===e.target&&keyOf(e)===keyOf(s))).map(keyOf);
  const ops:Operation[]=[],deletes:Operation[]=[];
  for(const entry of source){
    const {kind,target,channel,pin,digest}=entry,ref=keyOf(entry);
    if(entry.status!=="installed"||target==="custom"||entry.adapter==="0.0.0")
      fail("CONFLICT","Review or repair before transfer: "+ref);
    const dest=inventory.find(e=>e.scope===to&&e.target===target&&keyOf(e)===ref);
    if(dest&&(dest.digest!==digest||dest.pin!==pin||dest.channel!==channel||dest.status!=="installed"))
      fail("CONFLICT","Different version or policy in "+to+": "+ref);
    ops.push({action:"add",ref,target,scope:to,kind,channel,pin,asSkill:entry.asSkill,requireDigest:digest});
    if(move)deletes.push({action:"remove",ref,target,scope:from,kind});
  }
  return {from,to,keptAtDestination:extra,ops:[...ops,...deletes]};
}
