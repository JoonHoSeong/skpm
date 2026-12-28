import { fail } from "@skillbrew/registry/v2";
export const registryOrigin="https://skillbrew.slothprogrammer.cloud";
export const github="https://raw.githubusercontent.com";
export const registryV3Origin="https://skillbrew.slothprogrammer.cloud/api/v3";

export interface V3Page<T> {
  snapshotId: string;
  items: T[];
  nextCursor: string | null;
  total: number;
}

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

export async function requestBytesConditional(
  url: string,
  limit: number,
  etag?: string,
): Promise<{ notModified: true; etag?: string } | { notModified: false; data: Buffer; etag?: string }> {
  const parsed = new URL(url);
  if (![registryOrigin, github].includes(parsed.origin) || parsed.username || parsed.password || parsed.search || parsed.hash)
    fail("TRUST", "Unapproved HTTPS source");
  const headers: Record<string, string> = {};
  if (etag) headers["If-None-Match"] = etag;
  let response: Response;
  try {
    response = await fetch(parsed, { headers, redirect: "error", signal: AbortSignal.timeout(20000) });
  } catch {
    fail("OFFLINE", "Registry unavailable", "Check connectivity or use --offline");
  }
  const responseEtag = response.headers.get("etag") ?? etag;
  if (response.status === 304) {
    return { notModified: true, etag: responseEtag };
  }
  if (!response.ok || !response.body) fail("OFFLINE", "HTTP " + response.status);
  if (Number(response.headers.get("content-length")) > limit) fail("VERIFY", "Download limit exceeded");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.byteLength) > limit) {
        await reader.cancel();
        fail("VERIFY", "Download limit exceeded");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return { notModified: false, data: Buffer.concat(chunks, size), etag: responseEtag };
}

export async function requestV3Page<T>(endpoint:string,params:Record<string,string>,limit:number):Promise<{items:T[];nextCursor:string|null;snapshotId:string}> {
  const url=new URL(registryV3Origin+endpoint);
  Object.entries(params).forEach(([k,v])=>url.searchParams.set(k,v));
  const data=await requestBytes(url.toString(),limit);
  const page=JSON.parse(data.toString()) as {snapshotId:string;items:T[];nextCursor:string|null;total:number};
  return {items:page.items,nextCursor:page.nextCursor,snapshotId:page.snapshotId};
}

export async function fetchAllV3Pages<T>(endpoint:string,baseParams:Record<string,string>,limit:number,maxItems=Infinity):Promise<T[]> {
  const allItems:T[]=[];
  let cursor:string|null=null;
  let snapshotId="";
  let firstPage=true;
  while(true){
    const params={...baseParams};
    if(cursor)params.cursor=cursor;
    const {items,nextCursor,snapshotId:pageSnapshotId}=await requestV3Page<T>(endpoint,params,limit);
    if(firstPage){
      snapshotId=pageSnapshotId;
      firstPage=false;
    }else if(pageSnapshotId!==snapshotId){
      fail("VERIFY","Catalog snapshot changed during pagination");
    }
    allItems.push(...items);
    if(allItems.length>=maxItems||!nextCursor)break;
    cursor=nextCursor;
  }
  return allItems.slice(0,maxItems);
}