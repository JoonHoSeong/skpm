import { createHash } from "node:crypto";
import { parseDocument } from "yaml";
import { adapterVersion, Definition, fail, Id, Manifest, z } from "./contracts";
export * from "./contracts";

export const sha = (val:string|Uint8Array) => createHash("sha256").update(val).digest("hex");

// Canonical ordering makes the same artifact hash identically after D1 JSON round trips.
export function canonical(value:unknown):string {
  return JSON.stringify(value, (_, v) => v && typeof v==="object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
}
const hashes=(files:Record<string,string>)=>Object.fromEntries(Object.entries(files).map(([k,v])=>[k,sha(v)]));
export function release(input:Definition):Manifest {
  const def=Definition.parse(input);
  const {files,overrides,...meta}=def;
  const variants=Object.fromEntries(Object.entries(overrides).map(([k,v])=>[k,hashes({...files,...v})]));
  let agent;
  if(def.kind==="agent"){
    const {instructions,...summary}=parseAgent(files["AGENT.md"]??"");
    agent=summary;
  }
  return Manifest.parse({...meta,...(agent?{agent}:{}),schemaVersion:2,adapter:adapterVersion,digest:sha(canonical(def)),hashes:hashes(files),variants});
}
export function verifyArtifact(manifest:Manifest, input:unknown) {
  const def=Definition.parse(input);
  const expected=release(def);
  for (const k of Object.keys(expected) as (keyof Manifest)[]) {
    if(canonical(expected[k])!==canonical(manifest[k])) fail("VERIFY","Artifact mismatch: "+k);
  }
  return def;
}
export function frontMatter(raw:string) {
  const match=/^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n([\s\S]*)$/.exec(raw);
  if(!match || match[1].length>16384 || !match[2].trim()) fail("VERIFY","Missing or invalid frontmatter");
  const doc=parseDocument(match[1],{schema:"core",uniqueKeys:true});
  if(doc.errors.length||doc.warnings.length) fail("VERIFY","Invalid YAML frontmatter");
  const fields=z.record(z.unknown()).parse(doc.toJS({maxAliasCount:0}));
  return {fields,body:match[2]};
}
const names = (raw:unknown) => z.array(z.string().trim().min(1).max(150)).max(128)
  .parse(typeof raw==="string"?raw.split(","):raw??[]);
export function parseAgent(raw:string) {
  const {fields,body}=frontMatter(raw);
  const {name,description,model,tools,disallowedTools,skills,...extra}=fields;
  const allowed=names(tools);
  const deny=names(disallowedTools);
  if(allowed.some(v=>deny.includes(v))) fail("VERIFY","Overlapping tool permissions");
  return {name:Id.parse(name),description:z.string().trim().min(1).max(2000).parse(description),
    model:z.string().regex(/^[a-zA-Z0-9._-]{1,100}$/).optional().parse(model),
    instructions:body,tools:allowed,deny,skills:names(skills).map(v=>Id.parse(v)),extra:Object.keys(extra),
    restricted:tools!==undefined || disallowedTools!==undefined};
}
