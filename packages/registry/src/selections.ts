import { Definition, fail, Profile, type Selection } from "./contracts";
import { compatibility } from "./hosts";

export function validateProfile(input:unknown):Profile {
  const profile=Profile.parse(input);
  const selected=new Set<string>();
  for(const {ref,scope,target,mode} of profile.items) {
    const id=[ref,scope,target].join("/");
    if(selected.has(id))fail("CONFLICT","Duplicate selection: "+id);
    selected.add(id);
    const kind=ref.split(":")[1] as Definition["kind"];
    if(kind==="profile"||kind==="bundle")fail("UNSUPPORTED","Nested selections are not supported");
    if(target==="custom"||compatibility(kind,target,scope).level==="unsupported")fail("UNSUPPORTED","Unsupported selection: "+id);
    if(mode!=="manual")fail("UNSUPPORTED","Automatic installation needs an authorized runner");
  }
  return profile;
}
export function packageProfile(def:Definition) {
  if(!["bundle","profile"].includes(def.kind)||Object.keys(def.overrides).length||
    Object.keys(def.files).some(p=>p!=="profile.json"&&!/^(?:LICENSE|NOTICE)(?:\.\w+)?$/.test(p)))
    fail("VERIFY","Expected a single portable profile");
  const profile=validateProfile(JSON.parse(def.files["profile.json"]));
  const refs=new Set(profile.items.map(i=>i.ref+"@"+i.pin));
  if(profile.items.some(i=>!i.pin||!def.targets.includes(i.target))||
    refs.size!==def.dependencies.length||def.dependencies.some(d=>!refs.has(d)))
    fail("VERIFY","Profile targets and pinned dependencies must match the manifest");
  return profile;
}
export function parseSelection(value:string):Selection {
  const [pkg,target,scope,channel,...tail]=value.split(",");
  const [ref,pin,...extra]=pkg.split("@");
  if(tail.length||extra.length)fail("INPUT","Use source:kind:id[@version],target,scope[,channel]");
  return Profile.shape.items.element.parse({ref,target,scope,pin,channel});
}
const preset=(name:string,...args:string[])=>validateProfile({schemaVersion:2,name,items:args.map(parseSelection)});
export const presets=[
  preset("minimal","skillbrew:skill:skillbrew,codex,project"),
  preset("backend","skillbrew:agent:review-helper@1.0.0,codex,global","ecc:skill:django-patterns@1.0.0,codex,project"),
  preset("infrastructure","legacy:skill:terraform-engineer,codex,project","legacy:skill:docker-patterns,codex,project"),
  preset("security","legacy:skill:security-review,codex,project"),
];
