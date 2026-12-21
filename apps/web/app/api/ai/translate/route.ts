import {getLlmConfig} from "@/lib/auth";
import {role} from "@/lib/catalog";
import {boundedBody} from "@/lib/catalog-api";
import {getDb} from "@/lib/db";
import {authorizedSync} from "@/lib/translation-auth";
import {translateBatch} from "@/lib/translate-batch";

const owner="joonhoseong";

export async function POST(req:Request){
  try{
    if(!await authorizedSync(req.headers.get("authorization")))return new Response(null,{status:401});
    if(await role(await getDb(),owner)!=="admin")return new Response(null,{status:403});
    const data=await boundedBody(req,160000);
    if(!data)return new Response(null,{status:413});
    return await translateBatch(JSON.parse(data.toString("utf8")),()=>getLlmConfig(owner));
  }catch(e){
    return new Response(null,{status:e instanceof SyntaxError?400:503});
  }
}
