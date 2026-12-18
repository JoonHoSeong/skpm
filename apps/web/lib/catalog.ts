import { builtins } from "@skillbrew/registry/starter";
import type { D1Database, D1PreparedStatement } from "./db";
import {
  canonical, Channel, compareVersion, Definition, fail, Feed, Hash, Key, keyOf, Manifest, release, sha, Version, z,
  type Published, verifyArtifact,
} from "@skillbrew/registry/v2";
import { canDistribute, compareFiles, reconcile, type DraftRow } from "./publishing";

export const privateSource=(user:string)=>"personal-"+sha(user).slice(0,20);
const userCheck="SELECT username FROM users WHERE username=?";
const adminCheck="SELECT u.username FROM users u JOIN catalog_admins a ON u.username=a.username AND u.created_at=a.created_at WHERE u.username=?";
export async function role(db:D1Database,username:string|null) {
  if(!username)return "guest";
  if(await db.prepare(adminCheck).bind(username).first())return "admin";
  return await db.prepare(userCheck).bind(username).first()?"user":"guest";
}
const inputSchema=z.object({
  action:z.enum(["save","submit","approve","reject","sync","resolve","publish","withdraw","stopPublic","republish","archive","restore","delete","purge","policy"]),
  key:Key.optional(), def:Definition.optional(), base:z.number().int().nonnegative(), digest:Hash.optional(),
  channel:Channel.optional(),version:Version.optional(),patch:Version.optional(),reason:z.string().trim().min(1).max(500),
  policy:z.enum(["follow","maintain","pin"]).optional(), autoPublish:z.boolean().optional(),
  choice:z.enum(["origin","keep","merge"]).optional(),confirm:Key.optional(),
}).strict();
type ReleaseRow={manifest:string;channel:Channel;previous:string|null;publisher:string;updated_at:string};
type VersionRow={manifest:string;digest:string;version:string;created_at:string;publisher:string};
const blocked=["archived","deleted"];
export class Catalog {
  constructor(private db:D1Database) {}
  private q(sql:string,...args:(string|number|null)[]) {
    const stmt=this.db.prepare(sql);
    return args.length?stmt.bind(...args):stmt;
  }
  private async all<T>(sql:string,...args:(string|number|null)[]){
    return (await this.q(sql,...args).all<T>()).results;
  }
  async feed():Promise<Feed>{
    const rows=await this.all<ReleaseRow>(`SELECT v.manifest,c.channel,c.previous,c.publisher,c.updated_at
      FROM catalog_channels c JOIN catalog_versions v ON c.key=v.key AND c.version=v.version
      WHERE c.active=1 ORDER BY c.key,c.channel`);
    const toRelease=(row:ReleaseRow)=>{
      const manifest=Manifest.parse(JSON.parse(row.manifest));
      return {...manifest,channel:row.channel,previous:row.previous,publisher:row.publisher,publishedAt:row.updated_at,
        url:"/api/registry/"+manifest.digest};
    };
    const releases=rows.map(toRelease);
    const past=await this.all<ReleaseRow>(`SELECT v.manifest,p.channel,p.previous,p.publisher,p.updated_at
      FROM catalog_publications p JOIN catalog_versions v ON p.key=v.key AND p.version=v.version
      JOIN catalog_channels c ON c.key=p.key AND c.channel=p.channel AND c.active=1 AND c.version<>p.version
      LEFT JOIN catalog_blocks b ON b.key=p.key AND b.channel=p.channel AND b.version=p.version
      WHERE b.key IS NULL ORDER BY p.key,p.channel,p.updated_at DESC`);
    const withdrawn=await this.all("SELECT key,channel,version FROM catalog_blocks ORDER BY key,channel,version");
    return Feed.parse({schemaVersion:2,releases,withdrawn,...(past.length?{history:past.map(toRelease)}:{})});
  }
  private async object(digest:string) {
    const record=await this.q("SELECT body FROM catalog_objects WHERE digest=?",digest).first<{body:string}>();
    if(!record||sha(record.body)!==digest)fail("VERIFY","Missing or corrupt object");
    return Definition.parse(JSON.parse(record.body));
  }
  async artifact(digest:string) {
    Hash.parse(digest);
    const row=await this.q(`SELECT v.manifest FROM catalog_versions v JOIN catalog_publications p
      ON p.key=v.key AND v.version=p.version JOIN catalog_channels c ON c.key=v.key AND p.channel=c.channel
      LEFT JOIN catalog_blocks b ON b.key=p.key AND b.channel=p.channel AND b.version=p.version
      WHERE v.digest=? AND c.active=1 AND b.key IS NULL LIMIT 1`,digest).first<VersionRow>();
    if(!row)fail("INPUT","Unavailable release");
    return verifyArtifact(Manifest.parse(JSON.parse(row.manifest)),await this.object(digest));
  }
  private async row(key:string) {
    return this.q("SELECT * FROM catalog_drafts WHERE key=?",Key.parse(key)).first<DraftRow>();
  }
  async workspace(username:string|null) {
    const r=await role(this.db,username);
    if(r==="guest")return {role:r,username:null,drafts:[],events:[],personal:null};
    const visible="(owner=? OR (?=1 AND submitted=1))";
    const args=[username!,Number(r==="admin")] as const;
    const drafts=await this.all<DraftRow>("SELECT * FROM catalog_drafts WHERE "+visible+" ORDER BY updated_at DESC",...args);
    const events=await this.all<{key:string;actor:string;action:string;reason:string;event_time:string;rev:number}>(`SELECT key,actor,action,reason,event_time,rev
      FROM catalog_events WHERE key IN (SELECT key FROM catalog_drafts WHERE ${visible}) OR
      (?=1 AND action IN ('publish','republish','withdraw','stopPublic')) ORDER BY id DESC LIMIT 50`,...args,Number(r==="admin"));
    return {role:r,username,personal:privateSource(username!),drafts,events};
  }
  async draft(username:string|null,key:string){
    const r=await role(this.db,username),row=await this.row(key);
    if(!row||r==="guest"||row.owner!==username&&!(r==="admin"&&row.submitted))fail("TRUST","Access denied");
    const def=await this.object(row.digest);
    const origin=row.original?await this.object(row.original):null;
    const pending=row.pending?await this.object(row.pending):null;
    const versions=await this.all<Omit<VersionRow,"manifest">>("SELECT digest,version,publisher,created_at FROM catalog_versions WHERE key=? ORDER BY created_at DESC",key);
    const latest=versions[0]?await this.object(versions[0].digest):null;
    return {...row,def,origin,pending,versions,latest,diff:compareFiles(latest,def),
      conflicts:pending&&origin?reconcile(origin,def,pending).conflicts:[]};
  }

  async mutate(username:string|null,input:unknown){
    const r=await role(this.db,username);
    if(!username||r==="guest")fail("TRUST","Login required");
    const admin=r==="admin",x=inputSchema.parse(input),action=x.action;
    const key=Key.parse(x.key??(x.def&&keyOf(x.def)));
    if(key.startsWith("legacy:"))fail("INPUT","Legacy source is reserved for v1 entries");
    if(!x.key&&!x.def)fail("INPUT","Missing identity");
    if(x.def&&keyOf(x.def)!==key)fail("INPUT","Identity mismatch");
    const head=await this.q("SELECT COALESCE(MAX(id),0) AS n FROM catalog_events").first<{n:number}>();
    if(action==="stopPublic"){
      if(!admin||!x.channel||!x.digest)fail("TRUST","Administrator and release digest required");
      const feed=await this.feed();
      const active=feed.releases.find(r=>keyOf(r)===key&&r.digest===x.digest&&r.channel===x.channel);
      if(!active)fail("CONFLICT","Review the current public release");
      if(feed.releases.some(r=>r.dependencies.some(d=>d.startsWith(key+"@"))))fail("CONFLICT","Review dependent releases");
      const guard=this.q(`INSERT INTO catalog_guard VALUES(EXISTS(${adminCheck}) AND
        (SELECT COALESCE(MAX(id),0) FROM catalog_events)=? AND
        EXISTS(SELECT 1 FROM catalog_channels WHERE key=? AND channel=? AND version=? AND active=1))`,
        username,head?.n??0,key,x.channel,active.version);
      const time=new Date().toISOString();
      try{
        await this.db.batch([guard,
          this.q("INSERT OR IGNORE INTO catalog_blocks VALUES(?,?,?)",key,x.channel,active.version),
          this.q("UPDATE catalog_channels SET active=0 WHERE key=? AND channel=?",key,x.channel),
          this.q("INSERT INTO catalog_events(key,actor,action,reason,event_time,rev,detail) VALUES(?,?,?,?,?,0,?)",
            key,username,action,x.reason,time,canonical({channel:x.channel,version:active.version,digest:active.digest})),
          this.q("DELETE FROM catalog_guard")]);
      }catch{fail("CONFLICT","Public release or role changed. Refresh and retry")}
      return {key,status:"withdrawn",digest:active.digest};
    }
    const prev=await this.row(key);
    if(prev&&prev.owner!==username&&!(admin&&prev.submitted))fail("TRUST","Private package");
    if(prev&&prev.owner===username&&!admin&&prev.status==="submitted")fail("TRUST","Under review");
    if(!prev&&(!x.def||!["save","sync"].includes(action)))fail("INPUT","Draft not found");
    if(!admin){
      if(!["save","delete","purge","restore","submit"].includes(action)||x.autoPublish!==undefined||x.policy)
        fail("TRUST","Administrator only");
      if(key.split(":")[0]!==privateSource(username))fail("TRUST","Use personal source");
    }
    if((prev?.rev??0)!==x.base)fail("CONFLICT","Revision changed","Reload the server revision and compare");
    if(prev&&blocked.includes(prev.status)&&!["restore","purge"].includes(action))fail("CONFLICT","Restore before modifying");
    if(prev&&prev.status==="conflict"&&!["resolve","archive","delete","withdraw"].includes(action))fail("CONFLICT","Resolve the upstream conflict");
    const now=new Date().toISOString(),ch=x.channel??"stable";
    const row:DraftRow=prev?{...prev}:{key,owner:username,rev:0,status:"draft",original:null,pending:null,policy:"maintain",
      auto_publish:0,digest:"",submitted:admin&&x.def?.source!==privateSource(username)?1:0,updated_at:now,reason:x.reason};
    row.rev++;row.updated_at=now;row.reason=x.reason;
    let def=prev?await this.object(prev.digest):x.def!;
    const previous=def;
    const ops:D1PreparedStatement[]=[];
    const store=(d:Definition)=>{
      const data=canonical(d),digest=sha(data);
      ops.push(this.q("INSERT OR IGNORE INTO catalog_objects(digest,body) VALUES(?,?)",digest,data));
      ops.push(this.q("INSERT INTO catalog_guard VALUES(EXISTS(SELECT 1 FROM catalog_objects WHERE digest=? AND body=?))",digest,data));
      return digest;
    };
    let publish=false,withdraw=false,purge=false;
    const existing=await this.all<VersionRow>("SELECT version,digest,publisher,created_at FROM catalog_versions WHERE key=?",key);
    const nextStatus=()=>{row.status=admin&&row.owner!==username?"approved":"draft";if(!admin)row.submitted=0};
    switch(action){
      case "save":
        if(!x.def)fail("INPUT","Definition required");
        if(!prev&&admin){
          const starter=builtins.find(d=>keyOf(d)===key);
          if(starter)row.original=store(starter);
        }
        def=x.def;
        if(/^0{64}$/.test(def.revision))def={...def,revision:sha(canonical(def.files))};
        nextStatus();row.policy=x.policy??"maintain";row.auto_publish=0;
        break;
      case "policy":
        if(!x.policy||x.autoPublish&&x.policy!=="follow")fail("INPUT","Invalid tracking policy");
        row.policy=x.policy;row.auto_publish=Number(Boolean(x.autoPublish));break;
      case "sync":{
        if(!x.def)fail("INPUT","Origin required");
        if(await this.q("SELECT key FROM catalog_exclusions WHERE key=?",key).first())fail("CONFLICT","Registration excluded");
        if(prev&&row.policy==="pin")fail("CONFLICT","Pinned revision");
        if(prev&&row.original===sha(canonical(x.def)))return {key,rev:prev.rev,status:prev.status,unchanged:true};
        const base=row.original?await this.object(row.original):previous;
        const {merged,conflicts}=reconcile(base,def,x.def);
        if(prev&&!row.original&&row.policy==="maintain")conflicts.push("Unverified initial origin");
        if(prev&&conflicts.length){
          row.pending=store(x.def);row.status="conflict";
        }else{
          def=prev&&row.policy==="maintain"?merged:x.def;
          row.original=store(x.def);row.pending=null;nextStatus();
          if(!prev)row.policy="follow";
          if(prev&&row.policy==="follow"&&row.auto_publish&&def.kind==="skill"&&
            !previewRisk(def)&&def.author===previous.author&&def.upstream===previous.upstream)publish=true;
        }
        break;
      }
      case "resolve":{
        if(!row.pending||!x.choice)fail("INPUT","No pending update");
        const source=await this.object(row.pending);
        def=x.choice==="origin"?source:x.choice==="merge"?Definition.parse(x.def):def;
        row.original=row.pending;row.pending=null;row.policy=x.choice==="origin"?"follow":"maintain";row.auto_publish=0;
        nextStatus();break;
      }
      case "submit":
        if(row.owner!==username)fail("TRUST","Only owner can submit");
        row.submitted=1;row.status="submitted";break;
      case "approve":case "reject":
        if(row.status!=="submitted")fail("CONFLICT","No review request");
        row.status=action==="approve"?"approved":"rejected";
        if(action==="reject")row.submitted=0;
        break;
      case "publish":
        if(!x.channel||x.digest!==row.digest)fail("CONFLICT","Preview changed");
        if(row.owner!==username&&!["published","approved"].includes(row.status))fail("TRUST","Approve first");
        publish=true;break;
      case "republish":{
        const prior=existing.find(v=>v.version===x.version);
        if(!prior||prior.digest!==x.digest||!x.patch||existing.some(v=>compareVersion(x.patch!,v.version)<=0))fail("CONFLICT","Select a new patch and reviewed version");
        def={...await this.object(prior.digest),version:x.patch,notes:x.reason};publish=true;break;
      }
      case "withdraw":withdraw=true;break;
      case "archive":case "delete":
        if(!admin&&existing.length)fail("TRUST","Public package");
        row.status=action==="archive"||existing.length?"archived":"deleted";
        if(row.original)ops.push(this.q("INSERT OR REPLACE INTO catalog_exclusions VALUES(?,?)",key,now));
        break;
      case "restore":
        if(!blocked.includes(row.status))fail("CONFLICT","Not archived");
        row.status=row.pending?"conflict":"draft";
        ops.push(this.q("DELETE FROM catalog_exclusions WHERE key=?",key));break;
      case "purge":
        if(existing.length||row.status!=="deleted"||x.confirm!==key||row.original)fail("CONFLICT","Permanent removal prohibited");
        purge=true;break;
    }
    row.digest=sha(canonical(def));
    if(existing.some(v=>v.version===def.version&&v.digest!==row.digest))fail("CONFLICT","Immutable version. Choose a new version");
    if(!prev||row.digest!==prev.digest)store(def);
    const feed=await this.feed();
    const before=feed.releases.find(m=>keyOf(m)===key&&m.channel===ch);
    const affected=feed.releases.filter(m=>m.dependencies.some(d=>d.startsWith(key+"@"))&&
      (!publish||m.channel===ch&&!m.dependencies.includes(key+"@"+def.version)));
    if(affected.length&&(blocked.includes(row.status)||purge||publish||withdraw))fail("CONFLICT","Required by "+affected.map(keyOf).join(", "));
    let detail:Record<string,unknown>={channel:ch,previous:before?.version??null,version:def.version,digest:row.digest};
    if(publish){
      if(await this.q("SELECT key FROM catalog_blocks WHERE key=? AND channel=? AND version=?",key,ch,def.version).first())
        fail("CONFLICT","Withdrawn release requires a new version");
      const {manifest,verification}=canDistribute(def,ch,feed.releases);
      if(!existing.some(v=>v.version===def.version))ops.push(this.q("INSERT INTO catalog_versions VALUES(?,?,?,?,?,?)",
        key,def.version,row.digest,canonical(manifest),username,now));
      ops.push(this.q("INSERT OR IGNORE INTO catalog_publications VALUES(?,?,?,?,?,?)",key,ch,def.version,before?.version??null,username,now));
      ops.push(this.q(`INSERT INTO catalog_channels VALUES(?,?,?,?,?,?,1) ON CONFLICT(key,channel)
        DO UPDATE SET version=excluded.version, previous=excluded.previous,publisher=excluded.publisher,updated_at=excluded.updated_at,active=1`,
        key,ch,def.version,before?.version??null,username,now));
      row.status="published";row.submitted=1;detail={...detail,verification};
    }
    if(withdraw||blocked.includes(row.status)){
      if(withdraw&&!before)fail("INPUT","No active channel");
      for(const entry of feed.releases.filter(m=>keyOf(m)===key&&(!withdraw||m.channel===ch))){
        ops.push(this.q("INSERT OR IGNORE INTO catalog_blocks VALUES(?,?,?)",key,entry.channel,entry.version));
        ops.push(this.q("UPDATE catalog_channels SET active=0 WHERE key=? AND channel=?",key,entry.channel));
      }
    }
    if(purge)ops.push(this.q("DELETE FROM catalog_drafts WHERE key=?",key));
    else ops.push(this.q(`INSERT INTO catalog_drafts(key,owner,rev,status,digest,original,pending,policy,auto_publish,submitted,updated_at,reason)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET rev=excluded.rev,status=excluded.status,digest=excluded.digest,
      original=excluded.original,pending=excluded.pending,policy=excluded.policy,auto_publish=excluded.auto_publish,
      submitted=excluded.submitted,updated_at=excluded.updated_at,reason=excluded.reason`,
      key,row.owner,row.rev,row.status,row.digest,row.original,row.pending,row.policy,row.auto_publish,row.submitted,now,row.reason));
    ops.push(this.q("INSERT INTO catalog_events(key,actor,action,reason,event_time,rev,detail) VALUES(?,?,?,?,?,?,?)",
      key,username,action,x.reason,now,row.rev,canonical(detail)));
    if(prev){
      for(const digest of new Set([prev.digest,prev.pending,prev.original].filter((d):d is string=>Boolean(d)))){
        if(!purge&&[row.digest,row.pending,row.original].includes(digest))continue;
        ops.push(this.q(`DELETE FROM catalog_objects WHERE digest=? AND NOT EXISTS(SELECT 1 FROM catalog_versions WHERE digest=?)
          AND NOT EXISTS(SELECT 1 FROM catalog_drafts WHERE digest=? OR original=? OR pending=?)`,digest,digest,digest,digest,digest));
      }
    }
    // Concurrent edits or a revocation invalidate the whole batch before any active pointer moves.
    const guard=this.q(`INSERT INTO catalog_guard VALUES(
      COALESCE((SELECT rev FROM catalog_drafts WHERE key=?),0)=?
      AND EXISTS(${admin?adminCheck:userCheck})
      AND ((SELECT COALESCE(MAX(id),0) FROM catalog_events)=? OR ?=0))`,
      key,x.base,username,head?.n??0,Number(publish||withdraw||purge||blocked.includes(row.status)));
    try{await this.db.batch([guard,...ops,this.q("DELETE FROM catalog_guard")])}
    catch(e){
      if(/constraint|unique/i.test(String(e)))fail("CONFLICT","Concurrent revision, invalid object or changed role","Reload and compare");
      throw e;
    }
    return {key,rev:row.rev,status:purge?"purged":row.status,digest:row.digest};
  }
}
function previewRisk(def:Definition){
  return Object.entries(def.files).some(([k,v])=>!/\.(?:md|txt)$/i.test(k)&&k!=="LICENSE"||/^(?:hooks|allowed-tools|context):/m.test(v))||
    def.permissions.length>0||Object.keys(def.overrides).length>0;
}
