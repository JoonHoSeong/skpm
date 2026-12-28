import { test } from "node:test";
import assert from "node:assert/strict";
import { searchCatalogItems } from "../lib/v3-search";

test("v3 search returns ranked matches without missing D1 tables", async () => {
  const res = await searchCatalogItems({ q: "terraform", limit: "5" });
  assert.equal(res.ok, true);
  assert.ok(res.total > 0);
  assert.ok(res.results.length <= 5);
  assert.ok(res.results[0].id.toLowerCase().includes("terraform"));
});

test("v3 search returns empty results cleanly for unknown query", async () => {
  const res = await searchCatalogItems({ q: "zzz-no-such-skill-998877", limit: "5" });
  assert.equal(res.ok, true);
  assert.equal(res.total, 0);
  assert.deepEqual(res.results, []);
});

test("v3 search supports partial matching for multi-word English holdout queries", async () => {
  for (const q of [
    "stripe payment webhook",
    "cloudflare workers kv",
    "supabase row level security",
    "how to harden postgres row level security policies in production",
    "debug flaky playwright e2e browser tests in ci",
    "optimize multi stage dockerfile image size for node",
  ]) {
    const res = await searchCatalogItems({ q, limit: "5" });
    assert.equal(res.ok, true);
    assert.ok(res.total > 0, `expected results for "${q}"`);
  }
});

test("v3 search filters by kind and source accurately", async () => {
  const res = await searchCatalogItems({ q: "terraform", kind: "skill", source: "hashicorp-agent-skills", limit: "10" });
  assert.equal(res.ok, true);
  assert.ok(res.total > 0);
  for (const item of res.results) {
    assert.equal(item.kind, "skill");
    assert.equal(item.source, "hashicorp-agent-skills");
  }
});

test("v3 search compact mode bounds descriptions and omits heavy metadata", async () => {
  const res = await searchCatalogItems({ q: "terraform", compact: "1", limit: "3" });
  assert.equal(res.ok, true);
  assert.ok(res.results.length > 0);
  for (const item of res.results as Array<Record<string, unknown>>) {
    assert.ok(typeof item.description === "string" && item.description.length <= 80);
    assert.equal(item.quality, undefined);
    assert.equal(item.targets, undefined);
  }
});
