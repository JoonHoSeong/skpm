import { test } from "node:test";
import assert from "node:assert/strict";
import { compareCatalogs, type CatalogFile } from "./sync-catalog-outputs.mts";

const baseItem = {
  source: "ecc",
  kind: "skill",
  id: "terraform-test",
  version: "1.0.0",
  digest: "a".repeat(64),
};

const makeCatalog = (items: CatalogFile["items"]): CatalogFile => ({
  schemaVersion: 2,
  items,
});

test("identical catalogs pass parity check", () => {
  const report = compareCatalogs(makeCatalog([baseItem]), makeCatalog([{ ...baseItem }]));
  assert.equal(report.ok, true);
  assert.equal(report.mismatches.length, 0);
  assert.equal(report.missingInPrimary.length, 0);
  assert.equal(report.missingInSecondary.length, 0);
});

test("detects missing keys in both directions", () => {
  const other = { ...baseItem, id: "docker-patterns" };
  const report = compareCatalogs(makeCatalog([baseItem]), makeCatalog([other]));
  assert.equal(report.ok, false);
  assert.deepEqual(report.missingInSecondary, ["ecc:skill:terraform-test"]);
  assert.deepEqual(report.missingInPrimary, ["ecc:skill:docker-patterns"]);
});

test("detects duplicate keys in primary and secondary catalogs", () => {
  const report = compareCatalogs(makeCatalog([baseItem, baseItem]), makeCatalog([baseItem, baseItem]));
  assert.equal(report.ok, false);
  assert.deepEqual(report.duplicateInPrimary, ["ecc:skill:terraform-test"]);
  assert.deepEqual(report.duplicateInSecondary, ["ecc:skill:terraform-test"]);
});

test("detects version and digest mismatches", () => {
  const changed = { ...baseItem, version: "1.1.0", digest: "b".repeat(64) };
  const report = compareCatalogs(makeCatalog([baseItem]), makeCatalog([changed]));
  assert.equal(report.ok, false);
  assert.equal(report.mismatches.length, 1);
  assert.equal(report.mismatches[0].key, "ecc:skill:terraform-test");
  assert.equal(report.mismatches[0].primaryVersion, "1.0.0");
  assert.equal(report.mismatches[0].secondaryVersion, "1.1.0");
});
