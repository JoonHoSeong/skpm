import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeInventory,
  formatInventoryTable,
  printInventorySummary,
  type InventoryResult,
  type InventorySummary,
} from "../src/inventory.js";

// Helper to create a manifest
function m(overrides: Partial<{
  source: string; kind: string; id: string; version: string; digest: string;
  targets: string[]; revision: string; upstream: string;
}> = {}) {
  return {
    schemaVersion: 2,
    source: "test",
    kind: "skill",
    id: "test-skill",
    version: "1.0.0",
    revision: "a".repeat(40),
    description: "Test skill",
    author: "Test",
    license: "MIT",
    upstream: "https://example.com",
    targets: ["claude"],
    dependencies: [],
    minCli: "0.3.6",
    notes: "",
    permissions: [],
    requires: [],
    digest: "d".repeat(64),
    adapter: "1.0.0",
    hashes: { "SKILL.md": "h".repeat(64) },
    variants: {},
    ...overrides,
  };
}

function r(overrides: Partial<{
  source: string; kind: string; id: string; version: string; digest: string;
  channel: string; url: string; publisher: string; publishedAt: string;
}> = {}) {
  return {
    schemaVersion: 2,
    source: "test",
    kind: "skill",
    id: "test-skill",
    version: "1.0.0",
    revision: "a".repeat(40),
    description: "Test skill",
    author: "Test",
    license: "MIT",
    upstream: "https://example.com",
    targets: ["claude"],
    dependencies: [],
    minCli: "0.3.6",
    notes: "",
    permissions: [],
    requires: [],
    digest: "d".repeat(64),
    adapter: "1.0.0",
    hashes: { "SKILL.md": "h".repeat(64) },
    variants: {},
    channel: "stable",
    url: "/api/registry/abc",
    publisher: "test",
    publishedAt: new Date().toISOString(),
    previous: null,
    ...overrides,
  };
}

test("computeInventory: exact match -> published", () => {
  const local = [m({ id: "a", digest: "d".repeat(64), version: "1.0.0" })];
  const feed = { schemaVersion: 2, releases: [r({ id: "a", digest: "d".repeat(64), version: "1.0.0" })], history: [], withdrawn: [] };
  const { results, summary } = computeInventory(local, feed);
  assert.equal(results.length, 1);
  assert.equal(results[0].status, "published");
  assert.equal(results[0].reasonCode, "EXACT_MATCH");
  assert.equal(summary.byStatus.published, 1);
});

test("computeInventory: local only -> ready", () => {
  const local = [m({ id: "a", digest: "d".repeat(64) })];
  const feed = { schemaVersion: 2, releases: [], history: [], withdrawn: [] };
  const { results, summary } = computeInventory(local, feed);
  assert.equal(results[0].status, "ready");
  assert.equal(results[0].reasonCode, "LOCAL_ONLY");
  assert.equal(results[0].localOnly, true);
  assert.equal(summary.byStatus.ready, 1);
  assert.equal(summary.localOnlyCount, 1);
});

test("computeInventory: remote only -> excluded", () => {
  const local: any[] = [];
  const feed = { schemaVersion: 2, releases: [r({ id: "a" })], history: [], withdrawn: [] };
  const { results, summary } = computeInventory(local, feed);
  assert.equal(results[0].status, "excluded");
  assert.equal(results[0].reasonCode, "REMOTE_ONLY");
  assert.equal(results[0].remoteOnly, true);
  assert.equal(summary.byStatus.excluded, 1);
  assert.equal(summary.remoteOnlyCount, 1);
});

test("computeInventory: version match, digest mismatch -> review", () => {
  const local = [m({ id: "a", digest: "d".repeat(64), version: "1.0.0" })];
  const feed = { schemaVersion: 2, releases: [r({ id: "a", digest: "e".repeat(64), version: "1.0.0" })], history: [], withdrawn: [] };
  const { results } = computeInventory(local, feed);
  assert.equal(results[0].status, "review");
  assert.equal(results[0].reasonCode, "DIGEST_MISMATCH");
  assert.equal(results[0].digestMatch, false);
  assert.equal(results[0].versionMatch, true);
});

test("computeInventory: version diff -> review", () => {
  const local = [m({ id: "a", digest: "d".repeat(64), version: "1.0.0" })];
  const feed = { schemaVersion: 2, releases: [r({ id: "a", digest: "e".repeat(64), version: "1.0.1" })], history: [], withdrawn: [] };
  const { results } = computeInventory(local, feed);
  assert.equal(results[0].status, "review");
  assert.equal(results[0].reasonCode, "VERSION_DIFF");
});

test("computeInventory: same id different sources -> conflict", () => {
  const local = [
    m({ source: "src1", kind: "skill", id: "same", digest: "d".repeat(64) }),
    m({ source: "src2", kind: "skill", id: "same", digest: "e".repeat(64) }),
  ];
  const feed = { schemaVersion: 2, releases: [], history: [], withdrawn: [] };
  const { results, summary } = computeInventory(local, feed);
  assert.equal(results.length, 2);
  assert.equal(summary.conflicts.length, 1);
  assert.equal(summary.conflicts[0].key, "skill:same");
  assert.deepEqual(summary.conflicts[0].sources.sort(), ["src1", "src2"]);
});

test("computeInventory: duplicate local keys counted", () => {
  const local = [
    m({ id: "a", digest: "d".repeat(64) }),
    m({ id: "a", digest: "e".repeat(64) }), // duplicate key
  ];
  const feed = { schemaVersion: 2, releases: [], history: [], withdrawn: [] };
  const { summary } = computeInventory(local, feed);
  assert.equal(summary.total, 2);
  assert.equal(summary.unique, 1);
  assert.equal(summary.duplicates, 1);
});

test("computeInventory: 0 items", () => {
  const local: any[] = [];
  const feed = { schemaVersion: 2, releases: [], history: [], withdrawn: [] };
  const { results, summary } = computeInventory(local, feed);
  assert.equal(results.length, 0);
  assert.equal(summary.total, 0);
  assert.equal(summary.unique, 0);
});

test("computeInventory: 5001+ items", () => {
  const local = Array.from({ length: 5001 }, (_, i) =>
    m({ id: `skill-${i}`, digest: `${i}`.repeat(64) })
  );
  const feed = { schemaVersion: 2, releases: [], history: [], withdrawn: [] };
  const { results, summary } = computeInventory(local, feed);
  assert.equal(results.length, 5001);
  assert.equal(summary.unique, 5001);
  assert.equal(summary.total, 5001);
});

test("formatInventoryTable: produces table", () => {
  const local = [m({ id: "a" })];
  const feed = { schemaVersion: 2, releases: [], history: [], withdrawn: [] };
  const { results } = computeInventory(local, feed);
  const table = formatInventoryTable(results);
  assert.ok(table.includes("KEY"));
  assert.ok(table.includes("STATUS"));
  assert.ok(table.includes("READY"));
});

test("printInventorySummary: produces summary", () => {
  const local = [m({ id: "a" })];
  const feed = { schemaVersion: 2, releases: [], history: [], withdrawn: [] };
  const { summary } = computeInventory(local, feed);
  const text = printInventorySummary(summary);
  assert.ok(text.includes("Inventory Summary"));
  assert.ok(text.includes("Total input items: 1"));
  assert.ok(text.includes("ready: 1"));
});