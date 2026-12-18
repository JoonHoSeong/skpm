import {
  closeSync, existsSync, fchmodSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync,
  readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { canonical, checkPath, checkPaths, fail, folded, Hash, safeName, Scope, sha, z } from "@skillbrew/registry/v2";

export type Context = Record<Scope,string>;
export function context(project=process.cwd(),home=homedir()):Context {
  return {project:realpathSync(resolve(project)),global:realpathSync(resolve(home))};
}
const stat=(p:string)=>lstatSync(p,{throwIfNoEntry:false});
export function checked(root:string,rel:string,directory=false) {
  let path=root;
  const base=stat(root);
  if(!base?.isDirectory() || base.isSymbolicLink() || realpathSync(root)!==root) fail("VERIFY","Invalid root "+root);
  const parts=checkPath(rel).split("/");
  for(const [i,part] of parts.entries()) {
    const parent=path;
    path=join(path,part);
    const found=stat(path);
    const dir=directory || i<parts.length-1;
    if(found && (found.isSymbolicLink() || (dir ? !found.isDirectory() : !found.isFile() || found.nlink>1))) fail("VERIFY","Unsafe path: "+path);
    if(existsSync(parent)&&readdirSync(parent).some(n=>folded(n)===folded(part)&&n.normalize()!==part.normalize())) fail("CONFLICT","Case conflict: "+path);
  }
  return path;
}
export function read(root:string,rel:string,limit=2*1024*1024) {
  const path=checked(root,rel);
  const s=stat(path);
  if(!s) return null;
  if(s.size>limit) fail("VERIFY","File too large: "+rel);
  return readFileSync(path);
}
export const inspect=(ctx:Context,scope:Scope,path:string)=>read(ctx[scope],path);
export const hash=(v:Buffer|null)=>v===null?null:sha(v);
export type Change={scope:Scope;path:string;before:string|null;data:Buffer|null};
export function change(ctx:Context,scope:Scope,path:string,data:string|Buffer|null):Change {
  return {scope,path,before:hash(inspect(ctx,scope,path)),data:data===null?null:Buffer.from(data)};
}
export function effective(items:Change[]) {
  return items.filter(c=>hash(c.data)!==c.before);
}
export function atomic(root:string,rel:string,bytes:Buffer|string|null,expected?:string|null,mode=0o600) {
  const path=checked(root,rel);
  if(bytes!==null) mkdirSync(dirname(path),{recursive:true,mode:0o700});
  checked(root,rel);
  const verify=()=>{
    checked(root,rel);
    if(expected!==undefined && hash(read(root,rel))!==expected) fail("CONFLICT","State changed: "+rel,"Re-plan before applying");
  };
  if(bytes===null) {verify(); if(stat(path))unlinkSync(path); return}
  const tmp=join(dirname(path),".skillbrew-"+randomUUID());
  const fd=openSync(tmp,"wx",0o600);
  try {
    try {
      writeFileSync(fd,bytes);
      if(process.platform!=="win32" && mode!==0o600) fchmodSync(fd,mode&0o777);
      fsyncSync(fd);
    } finally {closeSync(fd)}
    verify();
    renameSync(tmp,path);
  } finally {if(stat(tmp))unlinkSync(tmp)}
}
const lockPath=".skpm/operation.lock";
function locked<T>(ctx:Context,cb:()=>T) {
  const p=checked(ctx.global,lockPath);
  mkdirSync(dirname(p),{recursive:true,mode:0o700});
  const old=read(ctx.global,lockPath,128);
  if(old) {
    const pid=Number(old.toString());
    if(!Number.isSafeInteger(pid)||pid<1)fail("LOCKED","Unreadable lock "+p);
    try {process.kill(pid,0);fail("LOCKED","Operation locked: "+pid)}
    catch(e){if((e as NodeJS.ErrnoException).code!=="ESRCH")throw e}
    if(!read(ctx.global,lockPath)?.equals(old))fail("LOCKED","Lock changed");
    unlinkSync(p);
  }
  try{writeFileSync(p,String(process.pid),{flag:"wx",mode:0o600})}
  catch{fail("LOCKED","Operation lock unavailable")}
  try{return cb()}finally{unlinkSync(p)}
}

const Entry=z.object({scope:Scope,path:safeName,old:z.string().nullable(),next:Hash.nullable(),mode:z.number().int().min(0).max(511)});
const Journal=z.object({
  project:z.string(),id:z.string().uuid(),time:z.string(),
  status:z.enum(["pending","applied","reverted"]),entries:z.array(Entry),
});
type Journal=z.infer<typeof Journal>;
const txDir=".skpm/transactions";
function journalPath(id:string) {return txDir+"/"+z.string().uuid().parse(id)+".json"}
function save(ctx:Context,j:Journal) {
  atomic(ctx.global,journalPath(j.id),JSON.stringify(j));
}
function load(ctx:Context,id:string) {
  const b=read(ctx.global,journalPath(id),64*1024*1024);
  if(!b)fail("INPUT","Unknown transaction: "+id);
  const j=Journal.parse(JSON.parse(b.toString()));
  if(j.id!==id) fail("VERIFY","Transaction id mismatch");
  return j;
}
export function history(ctx:Context,onlyPending=false) {
  const dir=checked(ctx.global,txDir,true);
  if(!stat(dir))return [];
  return readdirSync(dir).filter(f=>f.endsWith(".json")).map(f=>{
    const {id,time,status,project}=load(ctx,f.slice(0,-5));
    return {id,time,status,project};
  }).filter(j=>onlyPending?j.status==="pending":j.project===ctx.project).sort((a,b)=>b.time.localeCompare(a.time));
}
export const pending=(ctx:Context)=>history(ctx,true).map(j=>j.id);
function restoreEntries(ctx:Context,j:Journal) {
  if(j.project!==ctx.project)fail("CONFLICT","Use original project root: "+j.project);
  if(j.status==="reverted")return [];
  return j.entries.map(e=>{
    const old=e.old===null?null:Buffer.from(e.old,"base64");
    const current=hash(inspect(ctx,e.scope,e.path));
    if(current!==hash(old)&&current!==e.next)fail("CONFLICT","Preserve local edits: "+e.path,"Review local edits, then retry rollback "+j.id);
    return {...e,old,current};
  });
}

function describeRestore(ctx:Context,j:Journal,entries:ReturnType<typeof restoreEntries>){
  const paths=entries.map(e=>({scope:e.scope,path:e.path,before:e.current,after:hash(e.old),
    action:e.current===hash(e.old)?"unchanged":e.old===null?"delete":"restore"}));
  return {id:j.id,status:j.status,paths,planId:sha(canonical([ctx,j.id,j.status,paths]))};
}
export function rollbackPlan(ctx:Context,id:string){
  const journal=load(ctx,id);
  return describeRestore(ctx,journal,restoreEntries(ctx,journal));
}
function restore(ctx:Context,j:Journal,expected?:string) {
  const restorePlan=restoreEntries(ctx,j);
  if(expected&&expected!==describeRestore(ctx,j,restorePlan).planId)fail("CONFLICT","Rollback plan changed");
  if(j.status==="reverted")return;
  save(ctx,{...j,status:"pending"});
  for(const e of restorePlan.reverse()) {
    if(e.current!==hash(e.old)) atomic(ctx[e.scope],e.path,e.old,e.current,e.mode);
  }
  save(ctx,{...j,status:"reverted"});
}
export function rollback(ctx:Context,id:string,expected?:string) {
  return locked(ctx,()=>restore(ctx,load(ctx,id),expected));
}
export function apply(ctx:Context,changes:Change[],beforeWrite?:(index:number)=>void,verify?:()=>void):string {
  const items=effective(changes);
  if(!items.length)return "";
  const byRoot=new Map<string,string[]>();
  for(const c of items){
    const root=ctx[c.scope];
    const paths=byRoot.get(root)??[];
    paths.push(c.path);byRoot.set(root,paths);
  }
  for(const paths of byRoot.values())checkPaths(paths);
  if(items.length>5000||items.reduce((n,c)=>n+(c.data?.length??0),0)>32*1024*1024)fail("INPUT","Split this operation into smaller batches");
  return locked(ctx,()=>{
    verify?.();
    const interrupted=pending(ctx);
    if(interrupted.length)fail("LOCKED","Interrupted transaction","skillbrew rollback "+interrupted[0]);
    let size=0;
    const entries=items.map(c=>{
      const old=inspect(ctx,c.scope,c.path);
      if(hash(old)!==c.before)fail("CONFLICT","State changed: "+c.path,"Re-plan");
      if((size+=old?.length??0)>32*1024*1024)fail("VERIFY","Backup too large");
      return {path:c.path,scope:c.scope,old:old?.toString("base64")??null,next:hash(c.data),
        mode:(stat(checked(ctx[c.scope],c.path))?.mode??0o600)&0o777};
    });
    const j:Journal={id:randomUUID(),project:ctx.project,status:"pending",time:new Date().toISOString(),entries};
    save(ctx,j);
    try {
      for(const [i,c] of items.entries()){
        beforeWrite?.(i);
        atomic(ctx[c.scope],c.path,c.data,c.before);
        if(hash(inspect(ctx,c.scope,c.path))!==entries[i].next)fail("VERIFY","Write failed: "+c.path);
      }
      save(ctx,{...j,status:"applied"});
      return j.id;
    }catch(error){
      try{restore(ctx,j)}
      catch(e){fail("CONFLICT",String(e),"skillbrew rollback "+j.id)}
      throw error;
    }
  });
}
