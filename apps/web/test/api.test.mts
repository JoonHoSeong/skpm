import test from "node:test";
import assert from "node:assert/strict";
import { database } from "./database.mts";
import { Catalog } from "../lib/catalog.ts";
import { handleCatalog, publicRegistry } from "../lib/catalog-api.ts";
import { builtins } from "@skillbrew/registry/starter";
import { keyOf,release } from "@skillbrew/registry/v2";

test("API: no anonymous writes, CSRF, forged role or private draft access",async t=>{
  const {db}=database(t),service=new Catalog(db);
  const origin="https://example.org",url=origin+"/api/catalog",def=builtins[0],key=keyOf(def);
  const request=(username,data,source=origin)=>handleCatalog(new Request(url,{method:"POST",headers:{origin:source,"content-type":"application/json"},body:JSON.stringify(data)}),service,username);
  const save={action:"save",def,base:0,reason:"test"};
  assert.equal((await request(null,save)).status,401);
  assert.equal((await request("joonhoseong",save,"https://malicious.example")).status,403);
  assert.equal((await request("tester",save)).status,403);
  assert.equal((await request("joonhoseong",{...save,payload:"a".repeat(1600000)})).status,413);
  assert.equal((await request("joonhoseong",save)).status,200);
  assert.equal((await request("joonhoseong",save)).status,409);
  assert.equal((await handleCatalog(new Request(url+"?key="+key),service,"tester")).status,403);
  for(const action of ["publish","delete","withdraw","archive","approve","sync"]){
    assert.equal((await request("tester",{key,action,base:1,reason:"x"})).status,403);
  }
  const before=await publicRegistry(service);
  assert.deepEqual((await before.json()).releases,[]);
  const digest=release(def).digest;
  assert.equal((await publicRegistry(service,digest)).status,404);
  const preview=await request("joonhoseong",{action:"preview",def});
  assert.equal((await preview.json()).outputs.length,6);
  const publish=await request("joonhoseong",{action:"publish",key,base:1,channel:"stable",digest,reason:"approved"});
  assert.equal(publish.status,200);
  const artifact=await publicRegistry(service,digest);
  assert.equal(artifact.status,200);
  assert.equal((await artifact.json()).id,def.id);
  assert.ok(artifact.headers.get("cache-control").includes("no-store"));
});
