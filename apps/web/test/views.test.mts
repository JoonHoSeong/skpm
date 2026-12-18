import test from "node:test";
import assert from "node:assert/strict";
import { builtins } from "@skillbrew/registry/starter";
import {release,keyOf,withPackageId,render} from "@skillbrew/registry/v2";
import {homeSkills,customCommandDirectory} from "../lib/skill-view.ts";

test("web stable results match CLI identities, withdrawal masks legacy aliases only",()=>{
  const def=builtins.find(d=>d.kind==="skill"),m=release(def);
  const base=[{id:"django-patterns",mappedKey:keyOf(m)},{id:"unrelated"}];
  const published={...m,version:"1.3.0",channel:"stable",description:"Reviewed",publishedAt:new Date().toISOString()};
  const feed={schemaVersion:2,releases:[published,{...published,version:"1.5.0",channel:"beta"}],withdrawn:[]};
  const current=homeSkills(base,[m],feed);
  assert.equal(current.length,2);
  assert.equal(current.find(s=>s.id===keyOf(m))?.version,"1.3.0");
  assert.deepEqual(homeSkills(base,[m],{...feed,releases:[],withdrawn:[{key:keyOf(m),channel:"stable",version:"1.3.0"}]}),[base[1]]);
  assert.equal(homeSkills(base,[m]).find(s=>s.id===keyOf(m)).version,m.version);
});
test("command paths exclude shell fragments and private directories",()=>{
  assert.ok(customCommandDirectory("safe-dir/skills",false));
  assert.ok(customCommandDirectory("~/skills",true));
  for(const dir of ["../outside","foo;echo","$(echo)","alpha && next","--foo",".ssh/keys","foo/.aws","C:/bad","C:\\bad"]){
    assert.equal(customCommandDirectory(dir,false),false,dir);
  }
});
test("private clone preserves restrictions and updates the embedded name",()=>{
  const raw=builtins.find(d=>d.id==="django-reviewer");
  const copy=withPackageId(raw,"dj-review-copy");
  assert.equal(release(copy).agent.name,"dj-review-copy");
  assert.deepEqual(release(copy).agent.tools,release(raw).agent.tools);
  assert.throws(()=>render(copy,"codex","project"));
});
