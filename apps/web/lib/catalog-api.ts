import { builtins } from "@skillbrew/registry/starter";
import { fail, keyOf, Problem, release, z } from "@skillbrew/registry/v2";
import { privateSource, type Catalog } from "./catalog";
import { fromFiles, importGit, unzip } from "./imports";
import { preview } from "./publishing";

const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers});
function error(e:unknown){
  if(e instanceof Problem)return json({error:e.message,code:e.code,next:e.next},
    e.code==="CONFLICT"?409:e.code==="TRUST"?403:e.code==="OFFLINE"?503:400);
  if(e instanceof z.ZodError)return json({error:e.issues.slice(0,4).map(i=>i.path.join(".")+" "+i.message).join(", ")},400);
  if(e instanceof SyntaxError)return json({error:"Malformed JSON"},400);
  return json({error:"Catalog temporarily unavailable"},503);
}
export async function publicRegistry(service:Catalog,digest?:string){
  try {
    if(digest)return json(await service.artifact(digest));
    return json(await service.feed());
  } catch(e){
    if(digest&&(e instanceof z.ZodError||e instanceof Problem&&e.code==="INPUT"))return json({error:"Not found"},404);
    return error(e);
  }
}
export async function boundedBody(req:Request,limit=1550000) {
  if(!req.body||Number(req.headers.get("content-length"))>limit)return null;
  const reader=req.body.getReader();
  let size=0;
  const bytes:Uint8Array[]=[];
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    if((size+=value.byteLength)>limit){await reader.cancel();return null}
    bytes.push(value);
  }
  return Buffer.concat(bytes);
}
export async function handleCatalog(req:Request,service:Catalog,username:string|null) {
  try {
    const url=new URL(req.url);
    if(req.method==="GET"){
      const key=url.searchParams.get("key");
      if(key)return json(await service.draft(username,key));
      const starter=url.searchParams.get("starter");
      if(starter){
        const def=builtins.find(d=>keyOf(d)===starter);
        if(!def)fail("INPUT","Unavailable starter");
        const feed=await service.feed();
        if(feed.withdrawn.some(w=>w.key===starter&&w.channel==="stable")||feed.releases.some(r=>keyOf(r)===starter&&r.channel==="stable"))fail("INPUT","Use the hosted release");
        return json(def);
      }
      const workspace=await service.workspace(username);
      return json({...workspace,feed:await service.feed(),bundled:builtins.map(release)});
    }
    if(req.method!=="POST")return json({error:"Method not allowed"},405);
    if(!username)return json({error:"Login required"},401);
    if(req.headers.get("origin")!==url.origin||req.headers.get("sec-fetch-site")==="cross-site"||
      req.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return json({error:"Same-origin JSON only"},403);
    const data=await boundedBody(req);
    if(!data)return json({error:"Body too large"},413);
    const body=JSON.parse(data.toString("utf8"));
    if(body?.action==="preview")return json(preview(body.def));
    if(body?.action==="import"){
      const workspace=await service.workspace(username);
      if(workspace.role==="guest")return json({error:"Login required"},401);
      const source=workspace.role==="admin"?body.source??"community":privateSource(username);
      const git=body.git?z.object({repo:z.string(),commit:z.string(),path:z.string()}).strict().parse(body.git):null;
      const files=git?await importGit(git.repo,git.commit,git.path):body.zip?unzip(Buffer.from(body.zip,"base64")):body.files;
      return json(fromFiles(files,source,username,git??undefined));
    }
    return json(await service.mutate(username,body));
  }catch(e){return error(e)}
}
