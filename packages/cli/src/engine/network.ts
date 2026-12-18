import { fail } from "@skillbrew/registry/v2";
export const registryOrigin="https://skillbrew.slothprogrammer.cloud";
export const github="https://raw.githubusercontent.com";
export async function requestBytes(url:string,limit:number) {
  const parsed=new URL(url);
  if(![registryOrigin,github].includes(parsed.origin)||parsed.username||parsed.password||parsed.search||parsed.hash)
    fail("TRUST","Unapproved HTTPS source");
  let response:Response;
  try{response=await fetch(parsed,{redirect:"error",signal:AbortSignal.timeout(20000)})}
  catch{fail("OFFLINE","Registry unavailable","Check connectivity or use --offline")}
  if(!response.ok||!response.body)fail("OFFLINE","HTTP "+response.status);
  if(Number(response.headers.get("content-length"))>limit)fail("VERIFY","Download limit exceeded");
  const reader=response.body.getReader();
  const chunks:Uint8Array[]=[];
  let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if((size+=value.byteLength)>limit){await reader.cancel();fail("VERIFY","Download limit exceeded")}
      chunks.push(value);
    }
  }finally{reader.releaseLock()}
  return Buffer.concat(chunks,size);
}
