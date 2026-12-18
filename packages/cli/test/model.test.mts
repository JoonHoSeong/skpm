import test from "node:test";
import assert from "node:assert/strict";
import { keyOf, release, compareVersion, Definition, resolveGraph, checkPath, selectPackage, verifyArtifact, normalizeId, parseAgent } from "@skillbrew/registry/v2";

const base = { source: "ecc", kind: "skill", id: "alpha", version: "1.2.0", author: "Tester", license: "MIT", description: "A tool", targets: ["codex"], revision: "a".repeat(40), files: { "SKILL.md": "---\nname: alpha\ndescription: A tool\n---\nRead the diff." } };
const make = (fields = {}) => Definition.parse({ ...base, ...fields });
test("type + source + id, ambiguity and immutable content", () => {
  const a = make(), b = make({source:"other"});
  assert.equal(keyOf(a), "ecc:skill:alpha");
  assert.throws(() => selectPackage([a,b],"alpha","skill"),/ecc:skill:alpha/);
  assert.equal(selectPackage([a,b],"other:skill:alpha","skill"),b);
  assert.throws(() => selectPackage([a],"alpha","agent"));
  const r = release(a);
  assert.deepEqual(verifyArtifact(r, a),a);
  assert.throws(() => verifyArtifact(r, {...a, files:{"SKILL.md":"bad"}}));
  assert.equal(compareVersion("1.10.0","1.9.22"),1);
  assert.equal(compareVersion("1.9.11","1.10.0"),-1);
  assert.throws(() => make({version:"1.01.0"}));
  assert.throws(() => make({id:"abc;echo"}));
  assert.equal(normalizeId("Django_REVIEWER.md"),"django-reviewer");
});
test("portable path guard rejects ambiguous Windows and POSIX paths", () => {
  for (const p of ["", ".","..","a/../b","a/.","//host", "/x","C:/bad","NUL.txt","con","x:secret","a\\b","x//y","abc.","x ","__proto__",".git/config","a/\0b"]) assert.throws(()=>checkPath(p), p);
  assert.throws(()=>make({files:{"SKILL.md":"a","Skill.md":"b"}}));
  assert.throws(()=>make({files:{"SKILL.md":"a","A":"b","a/x":"c"}}));
  assert.throws(()=>make({files:{"SKILL.md":"x".repeat(1024*1024+1)}}));
  assert.equal(checkPath("references/test-1.md"),"references/test-1.md");
});
test("exact dependency order, missing, version conflict and cycle", () => {
  const a = make(), b = make({id:"beta", dependencies:["ecc:skill:alpha@1.2.0"]});
  assert.deepEqual(resolveGraph([b],[a,b]).map(keyOf),[keyOf(a),keyOf(b)]);
  assert.throws(()=>resolveGraph([b],[b]), /alpha/);
  assert.throws(()=>resolveGraph([b],[b,{...a,version:"1.3.0"}]),/1.2.0/);
  assert.throws(()=>resolveGraph([b],[b,{...a,dependencies:["ecc:skill:beta@1.2.0"]}]), /cycle/);
});
test("agent parser preserves model, read tools and original-only constraints",()=>{
  const a = parseAgent("---\nname: review\ndescription: Review code\nmodel: sonnet\ntools: Read, Grep\ndisallowedTools: Write\ncolor: red\n---\nUse evidence.");
  assert.equal(a.model,"sonnet");
  assert.deepEqual(a.tools,["Read","Grep"]);
  assert.deepEqual(a.deny,["Write"]);
  assert.deepEqual(a.extra,["color"]);
  assert.throws(()=>parseAgent("---\nname: bad\nname: duplicate\n---\nX"));
});
