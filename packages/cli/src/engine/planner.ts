import { isAbsolute, join, relative, sep } from "node:path";
import {
  adapterVersion, canonical, checkPath, cliVersion, compareVersion, Definition, fail, folded, Id, keyOf, Key,
  mergeConfig, release, render, sha, Version, type Channel, type ConfigPart, type Kind, type Scope, type Target,
} from "@skillbrew/registry/v2";
import { apply, read, effective, hash, inspect, type Change, type Context } from "./transaction.js";
import { activation } from "./activation.js";
import { protectDependencies, stateGuards, type Guard } from "./projects.js";
import { identity, readState, stateChanges, type Entry } from "./state.js";

export type Operation={
  action:"add"|"remove"|"upgrade"|"init"|"disable"|"enable";
  kind:Kind; ref:string; target:Target; scope:Scope; dir?:string; channel?:Channel; pin?:string;
  group?:{digest:string;review?:string};requireDigest?:string;
  unpin?:boolean;asSkill?:boolean;relocate?:boolean; policy?:"manual"|"automatic";
};
type Options={projects?:string[];force?:boolean;trust?:string;expected?:string};
export type Material={
  kind:Kind;id:string;source:string;version:string;digest:string;revision:string;
  dependencies:string[];permissions:string[];base:string;files:Record<string,Buffer>;
  level?:Entry["level"];replaces?:string;config?:ConfigPart;warnings:string[];trust:string[];next:string;publisher?:string;notes:string;
};
export type Resolve=(op:Operation,prior?:Entry)=>Promise<Material>;
export function customBase(ctx:Context,op:Operation) {
  if(op.target!=="custom") {
    if(op.dir)fail("INPUT","--dir requires custom");
    return;
  }
  if(!op.dir)return;
  const dir=op.dir.startsWith("~/")?join(ctx.global,op.dir.slice(2)):op.dir;
  if(op.scope==="global"&&!isAbsolute(dir))fail("INPUT","Global custom requires an absolute directory inside home");
  const rel=checkPath((isAbsolute(dir)?relative(ctx[op.scope],dir):dir).split(sep).join("/"));
  if(/(?:^|\/)(?:\.ssh|\.aws|\.gnupg|\.github\/workflows|\.skpm|\.skpm\.json|\.env|\.npmrc)(?:\/|$)/i.test(rel))
    fail("VERIFY","Protected directory");
  return rel;
}
export function fromDefinition(def:Definition,op:Operation,base?:string,publisher?:string):Material {
  if(compareVersion(def.minCli,cliVersion)>0)fail("UNSUPPORTED","Requires Skillbrew "+def.minCli,"Upgrade CLI");
  if(!/^(?:MIT|Apache-2\.0|BSD-[23]-Clause|ISC|CC0-1.0|0BSD|Unlicense|MPL-2\.0|GPL-3.0-only|CC-BY-4.0|Proprietary)$/i.test(def.license))
    fail("VERIFY","Unreviewed license: "+def.license);
  const output=render(def,op.target,op.scope,{dir:op.dir,asSkill:op.asSkill,base});
  const m=release(def);
  return {...output,kind:def.kind,source:def.source,id:def.id,revision:def.revision,digest:m.digest,version:def.version,
    dependencies:def.dependencies,files:Object.fromEntries(Object.entries(output.files).map(([k,v])=>[k,Buffer.from(v)])),
    publisher,notes:def.notes};
}
function verifiedHash(e:Entry,file:string,bytes:Buffer|null){
  const managed=managedPart(e,file);
  if(!bytes||!managed)return hash(bytes);
  try{
    mergeConfig(bytes.toString(),managed.part,managed.digest,true);
    return managed.digest;
  }catch{return "modified"}
}
export function installed(ctx:Context) {
  return (["project","global"] as const).flatMap(scope=>readState(ctx,scope).entries.map(e=>{
    const files=e.files.map(file=>{
      const current=verifiedHash(e,file,inspect(ctx,scope,file));
      return {file,state:current===null?"missing":e.hashes[file]===current?"verified":"modified"};
    });
    const status=!e.owned?"unverified":e.disabled?"disabled":files.some(f=>f.state!=="verified")?"check":"installed";
    return {...e,scope,status,effectiveKind:e.asSkill?"skill":e.kind,format:e.adapter==="0.0.0"||e.source==="legacy"?"unknown":status==="installed"?"verified":status,
      ...activation(ctx,scope,e,status),checks:files,shadowed:false};
  })).map((e,_,all)=>({...e,shadowed:all.some(o=>e.scope!==o.scope&&o.id===e.id&&e.target===o.target&&e.effectiveKind===o.effectiveKind)}));
}
type Item={level?:Entry["level"];effectiveKind?:Kind;ref:string;action:string;scope:Scope;target:Target;from?:string;version?:string;digest?:string;
  files:string[];warnings:string[];next:string;permissions?:string[];notes?:string;status:string};
export type Plan={id:string;items:Item[];changes:Change[];trust:string[];warnings:string[];guards:Change[];stateChecks:Guard[]};
export function summary(p:Plan) {
  return {planId:p.id,items:p.items,trust:p.trust,warnings:p.warnings,
    paths:p.changes.map(c=>({scope:c.scope,path:c.path,action:c.data===null?"delete":c.before?"replace":"create"}))};
}
function findPrevious(entries:Entry[],op:Operation,dir?:string) {
  const found=entries.filter(e=>e.kind===op.kind&&e.target===op.target&&
    (op.ref===keyOf(e)||op.ref===e.id)&&(!dir||dir===e.base));
  if(found.length>1)fail("INPUT","Choose a source and root: "+found.map(identity).join(", "));
  const prior=found[0];
  if(prior&&!prior.owned)fail("VERIFY","Missing local proof: "+identity(prior),"Review skillbrew migrate --dry-run");
  return prior;
}
function checkIdentity(op:Operation) {
  if(op.ref.includes(":")){
    if(Key.parse(op.ref).split(":")[1]!==op.kind)fail("INPUT","Package type mismatch");
  }else Id.parse(op.ref);
  if(op.action==="init"&&(op.ref!=="skillbrew:skill:skillbrew"||op.kind!=="skill"))fail("INPUT","Invalid meta skill");
  if(op.pin)Version.parse(op.pin);
  if(op.unpin&&op.pin)fail("INPUT","Cannot pin and unpin");
}
function managedPart(e:Entry,file:string) {
  const part=e.managedKeys[file];
  if(!part)return;
  const [group,key,digest]=part.split(":");
  if(!key||!digest||!["hooks","mcpServers","mcp","mcp_servers"].includes(group))fail("VERIFY","Invalid managed key");
  return {part:{key,group,value:null} as ConfigPart,digest};
}

export async function plan(ctx:Context,ops:Operation[],resolve:Resolve,options:Options={}):Promise<Plan> {
  if(!ops.length)fail("INPUT","Nothing selected");
  const states={project:readState(ctx,"project"),global:readState(ctx,"global")};
  const changedGlobals=new Set<string>();
  const stateChecks=Object.values(states).flatMap(s=>stateGuards(ctx,s.scope,s.raw,s.receipt));
  const shared=new Map<string,{scope:Scope;path:string;digest:string}>();
  const touched=new Set<Scope>(), active=new Set<string>(), done=new Map<string,string>();
  const staged=new Map<string,Change>(), items:Item[]=[],trust=new Set<string>(),warnings:string[]=[];
  const key=(scope:Scope,path:string)=>folded(join(ctx[scope],checkPath(path)));
  function current(scope:Scope,path:string) {
    const k=key(scope,path);
    const c=staged.get(k);
    if(c){
      if(c.path!==path||c.scope!==scope)fail("CONFLICT","Path aliases: "+path);
      return c;
    }
    const data=inspect(ctx,scope,path);
    const value={path,scope,data,before:hash(data)};
    staged.set(k,value);
    return value;
  }
  const otherOwner=(scope:Scope,file:string,old?:Entry)=>Object.values(states).flatMap(s=>s.entries.filter(e=>e!==old&&e.files.some(f=>key(s.scope,f)===key(scope,file))));
  async function visit(request:Operation,depth=0,required?:string):Promise<void>{
    if(depth>40||items.length>=500)fail("INPUT","Dependency limit exceeded");
    checkIdentity(request);
    const {scope,kind,target,action}=request;
    const state=states[scope];
    const dir=customBase(ctx,request);
    const old=findPrevious(state.entries,request,dir);
    if(scope==="global"&&old)changedGlobals.add(target+":"+keyOf(old));
    if(!old&&["remove","upgrade","disable","enable"].includes(action))fail("INPUT","Not installed: "+request.ref+" "+target+" "+scope);
    const op={...request,asSkill:request.asSkill??old?.asSkill,dir:dir??(target==="custom"?old?.base:undefined),channel:request.channel??old?.channel??"stable",
      pin:request.unpin?undefined:request.pin??old?.pin};
    const item:Item={ref:old?keyOf(old):op.ref,scope,target,action,from:old?.version,files:[],warnings:[],next:"Restart the host and check recognition",status:"planned"};
    const drop=(e:Entry,file:string,remove:boolean)=>{
      const c=current(scope,file);
      const ownership=managedPart(e,file);
      if(ownership) {
        const result=mergeConfig(c.data?.toString()??"",ownership.part,ownership.digest,true);
        c.data=Buffer.from(result.text);
      }else if(otherOwner(scope,file,e).length){
        item.warnings.push("Shared path retained: "+file);
      }else if(c.data && hash(c.data)!==e.hashes[file]){
        if(!remove)fail("CONFLICT","Modified file: "+file);
        item.warnings.push("Local edits retained: "+file);
      }else c.data=null;
    };
    if(action==="remove"&&old){
      item.files=old.files;
      for(const file of old.files)drop(old,file,true);
      state.entries.splice(state.entries.indexOf(old),1);touched.add(scope);
      if(scope==="global")item.warnings.push("Checked current and registered projects only. Other project dependencies may exist.");
      items.push(item);return;
    }
    if((action==="disable"||action==="enable")&&old){
      if(!["agent","skill","command","rule"].includes(kind)||Object.keys(old.managedKeys).length)fail("UNSUPPORTED","No verified disable strategy");
      if(old.disabled===(action==="disable")){item.status="unchanged";items.push(item);return}
      const prefix=".skpm/disabled/"+sha(identity(old))+"/";
      const nextFiles:string[]=[],hashes:Entry["hashes"]={};
      for(const file of old.files){
        const source=current(scope,file),dest=action==="disable"?prefix+file:file.slice(prefix.length);
        if(!source.data||hash(source.data)!==old.hashes[file]||otherOwner(scope,file,old).length||
          action==="enable"&&!file.startsWith(prefix)||current(scope,dest).data)fail("CONFLICT","Cannot relocate "+file);
        current(scope,dest).data=source.data;
        hashes[dest]=old.hashes[file];nextFiles.push(dest);source.data=null;
      }
      Object.assign(old,{files:nextFiles,hashes,disabled:action==="disable"});
      item.files=nextFiles;touched.add(scope);items.push(item);return;
    }
    if(old?.disabled)fail("CONFLICT","Enable the installation first");
    const pkg=await resolve(op,old);
    const ref=keyOf(pkg);
    if(op.group?.review)trust.add(op.group.review);
    if(op.requireDigest&&op.requireDigest!==pkg.digest)fail("CONFLICT","Source bytes differ from the offered version: "+ref);
    if(pkg.kind!==kind||op.ref!==ref&&op.ref!==pkg.id&&pkg.replaces!==op.ref)fail("VERIFY","Package identity mismatch: "+ref);
    if(required&&pkg.version!==required)fail("CONFLICT","Requires "+ref+"@"+required);
    if(old&&keyOf(old)!==ref) {
      trust.add("Publisher mapping: "+keyOf(old)+" -> "+ref);
    }
    const selection=[scope,target,ref,pkg.base].join("/");
    if(active.has(selection))fail("CONFLICT","Dependency cycle: "+ref);
    const signature=canonical([pkg.version,pkg.digest,op.channel,op.pin,op.asSkill]);
    if(done.has(selection)){
      if(done.get(selection)!==signature)fail("CONFLICT","Conflicting versions or policies: "+ref);
      return;
    }
    if(op.pin&&op.pin!==pkg.version) {
      if(!old||old.version!==op.pin||required)fail("CONFLICT","Unavailable pin: "+op.pin);
      item.warnings.push("Pinned to "+op.pin+", offered "+pkg.version);
      item.status="pinned";items.push(item);return;
    }
    active.add(selection);
    for(const d of pkg.dependencies) {
      const [name,version]=d.split("@");
      const depKind=Key.parse(name).split(":")[1] as Kind;
      const matches=(e:Entry)=>e.target===target&&keyOf(e)===name;
      const global=scope==="project"&&!state.entries.some(matches)&&states.global.entries.find(matches);
      if(global&&global.version===version&&global.owned&&!global.disabled&&global.files.every(f=>
        verifiedHash(global,f,current("global",f).data)===global.hashes[f])){
        item.warnings.push("Using verified global dependency: "+d);
      }else await visit({ref:name,kind:depKind,action:"add",target,scope,channel:op.channel,dir:request.dir,pin:version},depth+1,version);
    }
    active.delete(selection);done.set(selection,signature);
    const priorPermissions=old?.permissions??[];
    const elevated=pkg.permissions.filter(p=>!priorPermissions.includes(p));
    if(elevated.length||old?.permissions.some(p=>p.startsWith("deny:")&&!pkg.permissions.includes(p)))
      trust.add(ref+" permissions: "+canonical([priorPermissions,pkg.permissions]));
    if(old){
      if(old.publisher!==pkg.publisher)trust.add("Publisher change: "+(old.publisher??old.source)+" -> "+(pkg.publisher??pkg.source));
      const delta=compareVersion(pkg.version,old.version);
      if(delta<0)fail("CONFLICT","Downgrade blocked: "+old.version+" -> "+pkg.version);
      if(delta===0&&old.digest!==pkg.digest&&old.adapter!=="0.0.0")fail("VERIFY","Immutable version changed: "+ref);
      if(old.base!==pkg.base&&!op.relocate)fail("CONFLICT","Location changed: "+old.base+" -> "+pkg.base,"Review --relocate");
    }
    for(const t of pkg.trust)trust.add(ref+" "+t);
    const hashes:Entry["hashes"]={}, managedKeys:Entry["managedKeys"]={};
    const files=Object.keys(pkg.files);
    if(pkg.config)files.push(pkg.base);
    if(!files.length)fail("VERIFY","Empty package");
    item.files=files;
    item.level=pkg.level;item.effectiveKind=op.asSkill?"skill":kind;
    if(op.asSkill)trust.add(ref+" instructions only, without an independent context or agent controls");
    item.ref=ref;item.version=pkg.version;item.digest=pkg.digest;item.notes=pkg.notes;
    item.permissions=pkg.permissions;item.next=pkg.next;item.warnings.push(...pkg.warnings);
    for(const file of old?.files??[])if(!files.includes(file))drop(old!,file,true);
    for(const file of files){
      const c=current(scope,file);
      const owners=otherOwner(scope,file,old);
      if(pkg.config){
        const managed=old&&managedPart(old,file);
        if(managed&&managed.part.key!==pkg.config.key)fail("CONFLICT","Changed hook event requires removal");
        if(owners.some(e=>!e.managedKeys[file]||!e.owned))fail("CONFLICT","Unmanaged config");
        const next=mergeConfig(c.data?.toString()??"",pkg.config,managed?.digest);
        managedKeys[file]=[pkg.config.group,pkg.config.key,next.hash].join(":");
        c.data=Buffer.from(next.text);
        hashes[file]=next.hash;
        continue;
      }
      const data=pkg.files[file];
      const digest=sha(data);
      if(owners.some(e=>!e.owned||keyOf(e)!==ref||!e.files.includes(file)))fail("CONFLICT","Shared path conflict: "+file);
      if(owners.length){
        const k=key(scope,file);
        if(shared.has(k)&&shared.get(k)!.digest!==digest)fail("CONFLICT","Shared output differs: "+file);
        if(!old&&c.before&&owners.some(e=>e.hashes[file]!==c.before&&e.hashes[file]!==digest))
          fail("CONFLICT","Modified shared file: "+file);
        shared.set(k,{scope,path:file,digest});
      }
      if(c.data && !old?.files.includes(file)&&!owners.length){
        if(!options.force) fail("CONFLICT","Unmanaged file: "+file,"Review --force");
        item.warnings.push("Backing up unmanaged file: "+file);
      }
      if(c.before!==null && old?.files.includes(file) && c.before!==old.hashes[file]){
        if(!options.force)fail("CONFLICT","Locally modified: "+file,"Merge manually or review --force");
        item.warnings.push("Backing up modified file: "+file);
      }
      c.data=data;hashes[file]=digest;
    }
    const entry:Entry={
      kind,asSkill:op.asSkill,level:pkg.level,source:pkg.source,id:pkg.id,version:pkg.version,target,files,hashes,managedKeys,base:pkg.base,
      digest:pkg.digest,revision:pkg.revision,channel:op.channel,pin:op.pin,adapter:adapterVersion,
      dependencies:pkg.dependencies,permissions:pkg.permissions,publisher:pkg.publisher,
      installedAt:old?.installedAt??new Date().toISOString(),policy:op.policy??old?.policy??"manual",owned:true,disabled:false,
    };
    if(old && canonical(old)===canonical(entry)){
      item.status=files.some(f=>{const c=current(scope,f);return c.before!==hash(c.data)})?"repair":"unchanged";
    }else{
      entry.installedAt=new Date().toISOString();
      if(old)state.entries[state.entries.indexOf(old)]=entry;else state.entries.push(entry);
      touched.add(scope);
    }
    items.push(item);
  }
  for(const op of ops)await visit(op);
  for(const {scope,path,digest} of shared.values()){
    if(otherOwner(scope,path).some(e=>e.hashes[path]!==digest))fail("CONFLICT","Shared path conflict: "+path,"Upgrade all shared owners together");
  }
  if(changedGlobals.size&&touched.has("global"))
    stateChecks.push(...protectDependencies(ctx,states.global.entries,changedGlobals,options.projects));
  for(const state of Object.values(states))for(const e of state.entries)for(const dep of e.dependencies){
    const matching=state.entries.find(v=>v.target===e.target&&keyOf(v)===dep.split("@")[0])
      ??(state.scope==="project"?states.global.entries.find(v=>v.target===e.target&&keyOf(v)===dep.split("@")[0]):undefined);
    if(!matching||matching.disabled||!matching.owned||matching.version!==dep.split("@")[1])fail("CONFLICT",identity(e)+" requires "+dep);
  }
  const guards=[...staged.values()];
  const changes=effective(guards);
  const id=sha(canonical({roots:ctx,ops,force:!!options.force,items,trust:[...trust],state:stateChecks,
    paths:guards.map(c=>[c.path,c.scope,c.before,hash(c.data)])}));
  for(const scope of touched)changes.push(...stateChanges(ctx,states[scope]));
  return {id,changes,items,guards,stateChecks,trust:[...trust],warnings};
}

export function execute(ctx:Context,p:Plan,options:Options={}) {
  if(options.expected&&options.expected!==p.id)fail("CONFLICT","Plan changed","Review --dry-run");
  if(p.trust.length && p.changes.length && options.trust!==p.id)
    fail("TRUST","Review trust: "+p.trust.join(", "),"Review --dry-run, then --trust "+p.id);
  const verify=()=>{
    for(const c of p.guards)if(hash(inspect(ctx,c.scope,c.path))!==c.before)fail("CONFLICT","State changed: "+c.path);
    for(const g of p.stateChecks)if(hash(read(g.root,g.path))!==g.digest)fail("CONFLICT","Installation state changed: "+g.path);
  };
  if(!p.changes.length)verify();
  return apply(ctx,p.changes,undefined,verify);
}
