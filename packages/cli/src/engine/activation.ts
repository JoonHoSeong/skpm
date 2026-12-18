import { canonical, fail, sha, z, type Scope } from "@skillbrew/registry/v2";
import { identity, type Entry } from "./state.js";
import { apply, change, inspect, type Context } from "./transaction.js";

export const Activation=z.enum(["unknown","needs-restart","recognized","called","not-recognized","permission-denied","failed"]);
const Observation=z.object({
  outcome:Activation,observedAt:z.string().datetime(),evidence:z.literal("user"),
  hostVersion:z.string().max(100).regex(/^[a-zA-Z0-9._+ -]+$/),
}).strict();
function pathFor(ctx:Context,scope:Scope,e:Entry) {
  return ".skpm/observations/"+sha(canonical([scope,ctx[scope],identity(e),e.installedAt,e.digest,e.adapter]))+".json";
}
export function activation(ctx:Context,scope:Scope,e:Entry,status:string){
  if(status!=="installed")return {activation:status==="check"?"failed":"unknown"};
  const bytes=inspect(ctx,"global",pathFor(ctx,scope,e));
  if(!bytes)return {activation:e.level==="unknown"||e.adapter==="0.0.0"?"unknown":"needs-restart"};
  const observation=Observation.parse(JSON.parse(bytes.toString()));
  return {activation:observation.outcome,observation};
}
export function observe(ctx:Context,e:Entry&{scope:Scope;status:string},outcome:string,hostVersion:string,dryRun=false){
  if(e.status!=="installed"||!e.owned)fail("VERIFY","Repair installation before recording host recognition");
  if(e.asSkill&&outcome==="called")fail("UNSUPPORTED","Instructions only. No independent agent call.");
  const observation=Observation.parse({outcome,hostVersion,evidence:"user",observedAt:new Date().toISOString()});
  const tx=change(ctx,"global",pathFor(ctx,e.scope,e),JSON.stringify(observation));
  return {observation,transaction:dryRun?undefined:apply(ctx,[tx])};
}
