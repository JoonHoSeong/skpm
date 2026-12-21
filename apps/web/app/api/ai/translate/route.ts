import {getLlmConfig} from "@/lib/auth";
import {role} from "@/lib/catalog";
import {boundedBody} from "@/lib/catalog-api";
import {getDb} from "@/lib/db";
import {authorizedSync} from "@/lib/translation-auth";
import {translateBatch} from "@/lib/translate-batch";

const owner="joonhoseong";

export async function POST(req:Request){
  let stage="oidc";
  try{
    if(!await authorizedSync(req.headers.get("authorization")))return new Response(null,{status:401});
    stage="role";
    if(await role(await getDb(),owner)!=="admin")return new Response(null,{status:403});
    stage="body";
    const data=await boundedBody(req,160000);
    if(!data)return new Response(null,{status:413});
    stage="config";
    return await translateBatch(JSON.parse(data.toString("utf8")),()=>getLlmConfig(owner));
  }catch(e){
    if(stage==="oidc"&&e instanceof Error)stage=/^jwks-(fetch|json|import|[0-9]{3})$/.test(e.message)?e.message:"oidc-"+e.name;
    return new Response(null,{status:e instanceof SyntaxError?400:503,headers:{"X-Sync-Stage":stage}});
  }
}
