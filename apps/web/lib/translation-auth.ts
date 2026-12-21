const issuer="https://token.actions.githubusercontent.com";
const repository="JoonHoSeong/skpm";
const ref="refs/heads/main";
const workflow=repository+"/.github/workflows/sync-registry.yml@"+ref;
export const audience="https://skillbrew.slothprogrammer.cloud/api/ai/translate";
type SigningKey=JsonWebKey & {kid:string};
let cached:{until:number;keys:SigningKey[]}|undefined;

async function githubKeys(){
  if(cached && cached.until>Date.now())return cached.keys;
  const response=await fetch(issuer+"/.well-known/jwks",{
    headers:{"User-Agent":"Skillbrew-Catalog-Sync/1.0",Accept:"application/json"},
    cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)
  }).catch(()=>{throw Error("jwks-fetch")});
  if(!response.ok)throw Error("jwks-"+response.status);
  const {keys}=await response.json().catch(()=>{throw Error("jwks-json")}) as {keys:SigningKey[]};
  cached={until:Date.now()+300000,keys};
  return keys;
}

export async function authorizedSync(header:string|null,loadKeys=githubKeys){
  if(!header?.startsWith("Bearer ")||header.length>16384)return false;
  const parts=header.slice(7).split(".");
  if(parts.length!==3)return false;
  const [head,body,sig]=parts;
  let h,p;
  try{
    h=JSON.parse(Buffer.from(head,"base64url").toString());
    p=JSON.parse(Buffer.from(body,"base64url").toString());
  }catch{return false;}
  const now=Date.now()/1000;
  if(h?.alg!=="RS256"||typeof h.kid!=="string"||p?.iss!==issuer||p.aud!==audience||
    p.repository!==repository||p.ref!==ref||p.workflow_ref!==workflow||
    !["schedule","workflow_dispatch"].includes(p.event_name)||
    !Number.isFinite(p.exp)||p.exp<=now||!Number.isFinite(p.nbf)||p.nbf>now+30)return false;
  const key=(await loadKeys()).find(k=>k.kid===h.kid&&k.kty==="RSA");
  if(!key)return false;
  const algorithm={name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"};
  const publicKey=await crypto.subtle.importKey("jwk",{kty:"RSA",n:key.n,e:key.e},algorithm,false,["verify"]).catch(()=>{throw Error("jwks-import")});
  return crypto.subtle.verify(algorithm,publicKey,new Uint8Array(Buffer.from(sig,"base64url")),new TextEncoder().encode(head+"."+body));
}
