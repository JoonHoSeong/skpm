import { inflateRawSync } from "node:zlib";
import {
  canonical, checkPath, checkPaths, Definition, fail, filesShape, frontMatter, Id, maxFile, maxFiles, maxTotal,
  normalizeId, parseAgent, sha, SUPPORTED_TARGETS, Trust, z, type Kind,
} from "@skillbrew/registry/v2";

const decoder=new TextDecoder("utf-8",{fatal:true});
const crcTable=Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++)n=(n>>>1)^(n&1?0xedb88320:0);
  return n;
});
function crc32(data:Buffer){
  let n=0xffffffff;
  for(const v of data)n=(n>>>8)^crcTable[(n^v)&255];
  return (n^0xffffffff)>>>0;
}

// No disk extraction. Accept single-volume, non-encrypted ZIP32 (store/deflate) only.
export function unzip(data:Buffer){
  const invalid=()=>fail("VERIFY","Invalid or unsafe ZIP");
  if(data.length>maxTotal*2||data.length<22)invalid();
  const u16=(offset:number)=>data.readUInt16LE(offset);
  const u32=(offset:number)=>data.readUInt32LE(offset);
  let end=data.length-22;
  while(end>=0&&u32(end)!==0x06054b50)end--;
  if(end<0||end+22+u16(end+20)!==data.length||u32(end+4)!==0)invalid();
  const count=u16(end+10),central=u32(end+16);
  if(count>maxFiles||count!==u16(end+8)||u32(end+12)+central!==end)invalid();
  const files:Record<string,string>={};
  const names:string[]=[];
  let p=central,total=0;
  for(let i=0;i<count;i++){
    if(p+46>end||u32(p)!==0x02014b50)invalid();
    const mode=u16(p+40)&0xf000,flags=u16(p+8),method=u16(p+10),size=u32(p+24),packed=u32(p+20);
    const nameLen=u16(p+28),local=u32(p+42),checksum=u32(p+16);
    if(![0,0x8000,0x4000].includes(mode)||flags&0x41||![0,8].includes(method)||local+30>central||
       u32(local)!==0x04034b50||u16(local+8)!==method||u16(local+6)!==flags||
       u16(local+26)!==nameLen||size>maxFile||(total+=size)>maxTotal)invalid();
    const path=decoder.decode(data.subarray(p+46,p+46+nameLen));
    if(path!==decoder.decode(data.subarray(local+30,local+30+nameLen)))invalid();
    const start=local+30+nameLen+u16(local+28);
    p+=46+nameLen+u16(p+30)+u16(p+32);
    if(p>end||start+packed>central)invalid();
    if(path.endsWith("/")){checkPath(path.slice(0,-1));continue}
    names.push(checkPath(path));
    let bytes:Buffer=data.subarray(start,start+packed);
    if(method===8)bytes=inflateRawSync(bytes,{maxOutputLength:maxFile});
    if(bytes.length!==size||crc32(bytes)!==checksum)invalid();
    files[path]=decoder.decode(bytes);
  }
  if(p!==end)invalid();
  checkPaths(names);
  return filesShape.parse(files);
}

export type ImportItem={name:string;def:Definition}|{name:string;error:string};
export function fromFiles(input:Record<string,string>,source:string,user:string,origin?:{repo:string;commit:string}) {
  const files=filesShape.parse(input);Id.parse(source);
  const paths=Object.keys(files);
  let roots=paths.filter(f=>/(^|\/)(SKILL\.md|AGENT\.md|RULE\.md|COMMAND\.md|hook\.json|mcp\.json|profile\.json|skillbrew\.json)$/i.test(f));
  if(!roots.length)roots=paths.filter(p=>/\.(md|json)$/i.test(p));
  if(!roots.length)fail("INPUT","No package entry file");
  const seen=new Set<string>();
  return roots.map((name):ImportItem=>{
    try{
      const file=files[name],directory=name.slice(0,name.lastIndexOf("/")+1);
      if(/\.json$/i.test(name)&&!/(^|\/)(mcp|hook|profile)\.json$/i.test(name)){
        const def=Definition.parse(JSON.parse(file));
        return {name,def:{...def,source}};
      }
      const fields=file.startsWith("---")?frontMatter(file).fields:{};
      const leaf=name.slice(directory.length).toLowerCase();
      const type:Kind=leaf==="skill.md"?"skill":leaf==="agent.md"?"agent":
        leaf==="rule.md"?"rule":leaf==="command.md"?"command":
        leaf==="mcp.json"?"mcp":leaf==="hook.json"?"hook":leaf==="profile.json"?"profile":
        ("tools" in fields||"model" in fields)?"agent":"skill";
      const id=normalizeId(String(fields.name??(directory?directory.split("/").at(-2):leaf)));
      const key=type+":"+id;
      if(seen.has(key))fail("CONFLICT","Duplicate "+key);
      if(type==="agent")parseAgent(file);
      if(type==="hook"||type==="mcp")Trust.parse(JSON.parse(file));
      const main=["hook","mcp","profile"].includes(type)?type+".json":type.toUpperCase()+".md";
      const selected:Record<string,string>={[main]:file};
      for(const path of paths) {
        if(!path.startsWith(directory)||roots.includes(path)||
          roots.some(other=>other!==name&&other.indexOf("/")>=0&&other.lastIndexOf("/")+1>directory.length&&path.startsWith(other.slice(0,other.lastIndexOf("/")+1))))continue;
        const rel=path.slice(directory.length);
        if(rel.startsWith(".")||/(?:^|\/)(?:\.env|\.ssh|\.aws|\.git|node_modules)(?:\/|\.|$)|\.(?:pem|key|p12)$/i.test(rel))fail("VERIFY","Remove private files");
        selected[rel]=files[path];
      }
      if(files.LICENSE)selected.LICENSE=files.LICENSE;
      const def=Definition.parse({kind:type,source,id,version:fields.version??"1.0.0",
        description:fields.description??file.match(/^# (.+)$/m)?.[1]??id,
        license:fields.license??(/MIT License/.test(selected.LICENSE??"")?"MIT":"UNREVIEWED"),
        author:fields.author??origin?.repo.split("/")[0]??user,
        upstream:origin?"https://github.com/"+origin.repo:undefined,
        revision:origin?.commit??sha(canonical(selected)),
        targets:type==="skill"?["codex","claude"]:["claude"],files:selected});
      seen.add(key);
      return {name,def};
    }catch(e){return {name,error:e instanceof z.ZodError?"Review metadata and license":String(e).slice(0,200)}}
  });
}
async function safeFetch(url:string,limit:number) {
  const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(10000),headers:{"User-Agent":"Skillbrew-import"}});
  if(!response.ok||!response.body)fail("OFFLINE","GitHub "+response.status);
  const chunks:Uint8Array[]=[];
  const stream=response.body.getReader();
  let size=0;
  for(;;){
    const {value,done}=await stream.read();
    if(done)break;
    if((size+=value.byteLength)>limit){await stream.cancel();fail("VERIFY","Import limit")}
    chunks.push(value);
  }
  return decoder.decode(Buffer.concat(chunks,size));
}
export async function importGit(repo:string,commit:string,subdir:string) {
  z.string().regex(/^[A-Za-z0-9_-]+\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/).max(160).parse(repo);
  z.string().regex(/^[a-f0-9]{40}$/).parse(commit);
  const prefix=subdir?checkPath(subdir)+"/":"";
  const tree=z.object({truncated:z.literal(false),tree:z.array(z.object({path:z.string(),type:z.string(),mode:z.string(),size:z.number().optional()}))})
    .parse(JSON.parse(await safeFetch("https://api.github.com/repos/"+repo+"/git/trees/"+commit+"?recursive=1",3000000)));
  const items=tree.tree.filter(x=>x.type!=="tree"&&(x.path.startsWith(prefix)||x.path==="LICENSE"));
  if(!items.length||items.length>40||items.some(i=>i.type!=="blob"||!["100644","100755"].includes(i.mode)||!Number.isSafeInteger(i.size)||(i.size??0)>maxFile)||
      items.reduce((s,f)=>s+(f.size??0),0)>maxTotal)fail("VERIFY","Choose a smaller text-only GitHub subdirectory without links");
  const names=items.map(x=>x.path==="LICENSE"?x.path:x.path.slice(prefix.length));
  checkPaths(names);
  const result:Record<string,string>={};
  let left=maxTotal;
  for(const [i,x] of items.entries()){
    const path=x.path.split("/").map(encodeURIComponent).join("/");
    const text=await safeFetch("https://raw.githubusercontent.com/"+repo+"/"+commit+"/"+path,Math.min(maxFile,left));
    left-=Buffer.byteLength(text);
    result[names[i]]=text;
  }
  return filesShape.parse(result);
}
