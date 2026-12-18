import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { fromFiles,unzip,importGit } from "../lib/imports.ts";

function zip(entries){
  const files=[],dirs=[];let pos=0;
  for(const [file,body,mode=0,method=8] of entries) {
    const name=Buffer.from(file),bytes=Buffer.from(body),packed=method===8?deflateRawSync(bytes):bytes;
    const local=Buffer.alloc(30),central=Buffer.alloc(46);
    let crc=0xffffffff;
    for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^(crc&1?0xedb88320:0)}
    local.writeUInt32LE(0x04034b50);local.writeUInt16LE(method,8);
    local.writeUInt32LE((crc^0xffffffff)>>>0,14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(bytes.length,22);
    local.writeUInt16LE(name.length,26);
    central.writeUInt32LE(0x02014b50);local.copy(central,6,4,30);central.writeUInt32LE(pos,42);central.writeUInt16LE(mode,40);
    files.push(local,name,packed);dirs.push(central,name);pos+=30+name.length+packed.length;
  }
  const index=Buffer.concat(dirs),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(index.length,12);end.writeUInt32LE(pos,16);
  return Buffer.concat([...files,index,end]);
}
const sample="---\nname: review\ndescription: Inspect\ntools: Read\n---\nInspect text.";
test("zip and folder normalization preserve references and split multiple inputs",()=>{
  const input=unzip(zip([["review/AGENT.md",sample],["review/references/list.md","Notes",0,0],["other/SKILL.md",sample.replace("review","other")]]));
  const defs=fromFiles(input,"personal-test","tester");
  assert.equal(defs.length,2);
  assert.equal(defs[0].def.kind,"agent");
  assert.equal(defs[0].def.files["references/list.md"],"Notes");
  assert.equal(defs[1].def.id,"other");
  assert.equal(fromFiles({"demo.md":sample},"personal-test","tester")[0].def.kind,"agent");
});
test("zip refuses links, duplicates, traversal, corruption, bombs and oversized input",()=>{
  for(const entries of [[["../outside","x"]],[["x","x",0xa000]],[["X","x"],["x","y"]],[["x","x".repeat(550000)]],[["x","a",0,77]]])
    assert.throws(()=>unzip(zip(entries)));
  const broken=zip([["a","demo"]]);broken[31]^=1;
  assert.throws(()=>unzip(broken));
  assert.throws(()=>unzip(Buffer.alloc(20)));
  assert.throws(()=>fromFiles({"../bad.md":sample},"me","user"));
});
test("GitHub importer restricts origin, fixed revision, size and subdirectory",async t=>{
  const old=globalThis.fetch;t.after(()=>globalThis.fetch=old);
  const commit="a".repeat(40);
  globalThis.fetch=async url=>{
    const u=new URL(url);
    if(u.host==="api.github.com")return Response.json({sha:commit,truncated:false,tree:[
      {path:"pkg/AGENT.md",mode:"100644",type:"blob",size:sample.length},{path:"sibling/other.md",type:"blob",mode:"100644",size:4}]});
    assert.equal(u.href,"https://raw.githubusercontent.com/demo/repo/"+commit+"/pkg/AGENT.md");return new Response(sample);
  };
  assert.deepEqual(await importGit("demo/repo",commit,"pkg"),{"AGENT.md":sample});
  await assert.rejects(importGit("demo/repo","main","pkg"));
  await assert.rejects(importGit("https://127.0.0.1",commit,"pkg"));
  await assert.rejects(importGit("demo/repo",commit,"../pkg"));
});
