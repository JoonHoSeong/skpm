import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { Channel, Hash, Kind, Problem, Scope, TargetSchema, Version, z, keyOf } from "@skillbrew/registry/v2";
import { installed, plan, execute, summary } from "./planner.js";
import { atomic, context, history, pending, rollback, rollbackPlan, checked, type Context } from "./transaction.js";
import { detect } from "../commands/doctor.js";
import { savedProfiles, profileByRef } from "./profiles.js";
import { recommend } from "../commands/recommend.js";
import { sources } from "./catalog.js";
import { createResolver } from "./resolver.js";

const request=z.object({
  project:z.number().int().nonnegative().default(0), action:z.enum(["state","plan","apply","rollback-plan","rollback","end"]),
  expected:Hash.optional(), trust:Hash.optional(),force:z.boolean().optional(),id:z.string().uuid().optional(),
  group:z.object({ref:z.string().min(1).max(260),kind:z.enum(["profile","bundle"]),channel:Channel.default("stable")}).strict().optional(),
  ops:z.array(z.object({
    action:z.enum(["init","add","upgrade","remove","enable","disable"]),kind:Kind,scope:Scope,target:TargetSchema,
    ref:z.string().min(1).max(260),channel:Channel.optional(),pin:Version.optional(),unpin:z.boolean().optional(),asSkill:z.boolean().optional(),
  }).strict()).min(1).max(50).optional(),
}).strict();

function send(res:ServerResponse,status:number,obj:unknown){
  res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});
  res.end(JSON.stringify(obj));
}
export async function localUi(ctx:Context,projects:string[]=[],options:{offline?:boolean}={}){
  const roots=[...new Set([ctx.project,...projects.map(d=>context(d,ctx.global).project)])];
  const token=randomBytes(32).toString("hex");
  const credential=".skpm/sessions/"+randomUUID()+".txt";
  const file=checked(ctx.global,credential);
  const html=readFileSync(new URL(import.meta.url.endsWith(".ts")?"../../ui/index.html":"./ui.html",import.meta.url),"utf8");
  const expires=Date.now()+15*60000;
  const issued=new Set<string>();
  let ended=false,origin="",host="";
  async function handler(req:IncomingMessage,res:ServerResponse){
    const nonce=randomBytes(20).toString("base64");
    res.setHeader("Cache-Control","no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("Content-Security-Policy","default-src 'none'; connect-src 'self'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    if(ended||Date.now()>=expires||req.headers.host!==host||req.socket.remoteAddress!=="127.0.0.1")
      return send(res,403,{error:"Invalid session or host"});
    if(req.method==="GET"&&req.url==="/"){
      res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});
      res.end(html.replaceAll("__NONCE__",nonce));return;
    }
    const secret=Buffer.from(String(req.headers["x-skillbrew-session"]??""));
    if(req.method!=="POST"||req.url!=="/api"||req.headers.origin!==origin||req.headers["content-type"]!=="application/json"||
      secret.length!==token.length||!timingSafeEqual(secret,Buffer.from(token)))return send(res,403,{error:"Forbidden"});
    const chunks:Buffer[]=[];
    let n=0;
    for await(const chunk of req){
      n+=chunk.length;
      if(n>65536)return send(res,413,{error:"Request limit"});
      chunks.push(chunk);
    }
    const body=request.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    if(body.action==="end"){send(res,200,{closed:true});void close();return}
    if(body.project>=roots.length)return send(res,400,{error:"Unknown project"});
    const local=context(roots[body.project],ctx.global);
    if(local.project!==roots[body.project])return send(res,403,{error:"Project changed"});
    if(body.action==="state"){
      const resolver=createResolver(local,{offline:options.offline,dryRun:true});
      const records=await resolver.list();
      const packs=records.map(({manifest:m})=>({ref:keyOf(m),version:m.version,targets:m.targets}));
      const groups=records.filter(c=>["profile","bundle"].includes(c.manifest.kind))
        .map(({manifest:m})=>({ref:keyOf(m),kind:m.kind,dependencies:m.dependencies}));
      const profiles=[...savedProfiles(local).map(p=>({ref:p.name,kind:"profile",items:p.items})),...groups];
      const entries=installed(local).map(e=>{
        const offer=packs.find(p=>p.ref===keyOf(e));
        return {...e,stable:offer?.version};
      });
      const legacy=(await resolver.visibleLegacy("stable")).map(s=>({ref:"legacy:skill:"+s.id,version:s.version,targets:s.targets}));
      return send(res,200,{roots,expires,offline:!!options.offline,packages:[...packs,...legacy],profiles,detected:detect(local),entries,
        recommendations:await recommend(local),history:history(local),pending:pending(local),
        sources:sources(local).map(s=>({name:s.name,count:s.entries.length,updatedAt:s.updatedAt,skipped:s.skipped}))});
    }
    if(body.action==="rollback-plan"&&body.id){
      const preview=rollbackPlan(local,body.id);
      if(issued.size>=64)issued.clear();
      issued.add(preview.planId);return send(res,200,preview);
    }
    if(body.action==="rollback"&&body.id){
      if(!body.expected||!issued.delete(body.expected))return send(res,409,{error:"Preview the restoration first"});
      rollback(local,body.id,body.expected);return send(res,200,{restored:body.id});
    }
    if(Boolean(body.ops)===Boolean(body.group)||!["plan","apply"].includes(body.action))return send(res,400,{error:"Choose operations or a profile"});
    if(body.action==="apply"&&(!body.expected||!issued.has(body.expected)))return send(res,409,{error:"Preview this plan before applying"});
    const io={dryRun:true,offline:options.offline};
    const resolver=createResolver(local,io);
    const ops=body.group?(await profileByRef(local,body.group.kind,body.group.ref,body.group.channel,io)).ops:body.ops!;
    const p=await plan(local,ops,resolver.resolve,{force:body.force,projects:roots});
    if(body.action==="plan"){
      if(issued.size>=64)issued.clear();
      issued.add(p.id);
      return send(res,200,summary(p));
    }
    if(!body.expected||p.id!==body.expected||!issued.delete(p.id)||ended||Date.now()>=expires)return send(res,409,{error:"Review the plan first"});
    const transaction=execute(local,p,{expected:body.expected,trust:body.trust});
    return send(res,200,{...summary(p),transaction});
  }
  const server=createServer({requestTimeout:15000,headersTimeout:5000},(req,res)=>{
    void handler(req,res).catch(err=>{
      if(res.headersSent){res.end();return}
      send(res,err instanceof Problem?409:400,{error:err instanceof Problem?err.message:"Invalid request or installation state",
        next:err instanceof Problem?err.next:undefined});
    });
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const address=server.address();
  if(!address||typeof address==="string")throw Error("No TCP address");
  host="127.0.0.1:"+address.port;origin="http://"+host;
  try{atomic(ctx.global,credential,token,null)}
  catch(e){server.close();throw e}
  const timer=setTimeout(()=>void close(),expires-Date.now());
  async function close(){
    if(ended)return;
    ended=true;clearTimeout(timer);
    server.close();server.closeIdleConnections();
    atomic(ctx.global,credential,null);
  }
  return {file,origin,close,server};
}
