import assert from "node:assert/strict";
import test from "node:test";
import {coverage,descriptions,seed,usable} from "../src/descriptions";
import {readDescription} from "./frontmatter.mts";

test("coverage excludes fallback and never rounds incomplete coverage to 100%",()=>{
  assert.equal(coverage(0,0),"0%");
  assert.equal(coverage(1,3),"33.33%");
  assert.equal(coverage(99999,100000),"99.99%");
  assert.equal(coverage(5,5),"100%");
  assert.equal(descriptions("Review code",{}).ko,undefined);
  assert.equal(descriptions("코드 리뷰",{}).en,undefined);
});
test("reuse translations only for matching source text",()=>{
  const cache=seed(Object.create(null),[{description:"Review code",descriptionKo:"코드 리뷰"}]);
  assert.equal(descriptions("Review code",cache).ko,"코드 리뷰");
  assert.equal(descriptions("Review diffs",cache).ko,undefined);
  assert.equal(descriptions("Remote MCP server: Demo",cache).ko,"원격 MCP 서버: Demo");
  assert.equal(Object.keys(descriptions("MCP server: Demo",cache)).length,4);
});
test("extract folded YAML and reject metadata placeholders",()=>{
  assert.equal(readDescription("---\nname: demo\ndescription: >-\n  Review\n  code\n---\nbody"),"Review code");
  for(const s of [">-","|","name: demo"," "]) assert.equal(usable(s),false);
});
