import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  loadPublishPlan,
  selectApprovedArtifacts,
  sha256Hex,
  uploadApprovedArtifacts,
  validatePublishPlan,
  type ArtifactStorage,
} from "../src/publish-plan.js";

const DIGEST_READY = "1".repeat(64);
const DIGEST_REVIEW = "2".repeat(64);
const DIGEST_BLOCKED = "3".repeat(64);

function createFixture(t: any) {
  const dir = mkdtempSync(join(tmpdir(), "skillbrew-allowlist-"));
  const artifactsDir = join(dir, "artifacts", "sha256");
  mkdirSync(artifactsDir, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  writeFileSync(join(artifactsDir, `${DIGEST_READY}.json`), JSON.stringify({ id: "ready-skill", digest: DIGEST_READY }));
  writeFileSync(join(artifactsDir, `${DIGEST_REVIEW}.json`), JSON.stringify({ id: "review-skill", digest: DIGEST_REVIEW }));
  writeFileSync(join(artifactsDir, `${DIGEST_BLOCKED}.json`), JSON.stringify({ id: "blocked-skill", digest: DIGEST_BLOCKED }));

  const putKeys: string[] = [];
  const store = new Map<string, Buffer>();
  const storage: ArtifactStorage = {
    async exists(key) {
      return store.has(key);
    },
    async put(key, body) {
      putKeys.push(key);
      store.set(key, body);
    },
    async verify(key, expectedSha256) {
      const buf = store.get(key);
      return buf ? sha256Hex(buf) === expectedSha256 : false;
    },
  };

  return { dir, artifactsDir, storage, putKeys, store };
}

test("uploads only the single approved artifact when review and blocked files coexist", async (t) => {
  const { dir, artifactsDir, storage, putKeys } = createFixture(t);
  const planPath = join(dir, "plan.json");
  writeFileSync(planPath, JSON.stringify({
    schemaVersion: 1,
    runId: "run_001",
    catalogHash: "abc",
    items: [
      { status: "ready", key: "ecc:skill:ready-skill", version: "1.0.0", digest: DIGEST_READY, targets: ["codex"] },
    ],
  }));

  const plan = loadPublishPlan(planPath, "run_001");
  const targets = selectApprovedArtifacts(plan, artifactsDir);
  const summary = await uploadApprovedArtifacts(targets, storage);

  assert.equal(summary.total, 1);
  assert.equal(summary.uploaded, 1);
  assert.equal(summary.verified, 1);
  assert.deepEqual(putKeys, [`sha256/${DIGEST_READY}.json`]);
});

test("zero approved items exits cleanly with zero writes", async (t) => {
  const { dir, artifactsDir, storage, putKeys } = createFixture(t);
  const planPath = join(dir, "plan.json");
  writeFileSync(planPath, JSON.stringify({
    schemaVersion: 1,
    runId: "run_empty",
    items: [],
  }));

  const plan = loadPublishPlan(planPath, "run_empty");
  const targets = selectApprovedArtifacts(plan, artifactsDir);
  const summary = await uploadApprovedArtifacts(targets, storage);

  assert.equal(targets.length, 0);
  assert.equal(summary.uploaded, 0);
  assert.deepEqual(putKeys, []);
});

test("rejects missing, corrupt, mismatched, duplicate, and non-ready plans before any write", (t) => {
  const { dir, artifactsDir, putKeys } = createFixture(t);

  // missing plan
  assert.throws(() => loadPublishPlan(join(dir, "missing.json")), /not found/i);

  // corrupt json
  const corruptPath = join(dir, "corrupt.json");
  writeFileSync(corruptPath, "{not-json");
  assert.throws(() => loadPublishPlan(corruptPath), /parse/i);

  // runId mismatch
  assert.throws(
    () => validatePublishPlan({ schemaVersion: 1, runId: "run_a", items: [] }, "run_b"),
    /runId mismatch/,
  );

  // status !== ready
  assert.throws(
    () => validatePublishPlan({
      schemaVersion: 1,
      runId: "run_a",
      items: [{ status: "review", key: "ecc:skill:x", version: "1.0.0", digest: DIGEST_REVIEW, targets: ["codex"] }],
    }),
    /Invalid publish plan/,
  );

  // duplicate key
  assert.throws(
    () => validatePublishPlan({
      schemaVersion: 1,
      runId: "run_a",
      items: [
        { status: "ready", key: "ecc:skill:x", version: "1.0.0", digest: DIGEST_READY, targets: ["codex"] },
        { status: "ready", key: "ecc:skill:x", version: "1.0.1", digest: DIGEST_REVIEW, targets: ["codex"] },
      ],
    }),
    /Duplicate key/,
  );

  // duplicate digest
  assert.throws(
    () => validatePublishPlan({
      schemaVersion: 1,
      runId: "run_a",
      items: [
        { status: "ready", key: "ecc:skill:x", version: "1.0.0", digest: DIGEST_READY, targets: ["codex"] },
        { status: "ready", key: "ecc:skill:y", version: "1.0.0", digest: DIGEST_READY, targets: ["codex"] },
      ],
    }),
    /Duplicate digest/,
  );

  // missing artifact file
  const missingArtifactPlan = validatePublishPlan({
    schemaVersion: 1,
    runId: "run_a",
    items: [{ status: "ready", key: "ecc:skill:gone", version: "1.0.0", digest: "9".repeat(64), targets: ["codex"] }],
  });
  assert.throws(() => selectApprovedArtifacts(missingArtifactPlan, artifactsDir), /Missing approved artifact/);

  // tampered artifact digest inside file
  const tamperedDigest = "4".repeat(64);
  writeFileSync(join(artifactsDir, `${tamperedDigest}.json`), JSON.stringify({ id: "tampered", digest: DIGEST_BLOCKED }));
  const tamperedPlan = validatePublishPlan({
    schemaVersion: 1,
    runId: "run_a",
    items: [{ status: "ready", key: "ecc:skill:tampered", version: "1.0.0", digest: tamperedDigest, targets: ["codex"] }],
  });
  assert.throws(() => selectApprovedArtifacts(tamperedPlan, artifactsDir), /digest mismatch/i);

  assert.deepEqual(putKeys, []);
});

test("fails when remote post-upload verification fails", async (t) => {
  const { artifactsDir } = createFixture(t);
  const plan = validatePublishPlan({
    schemaVersion: 1,
    runId: "run_verify",
    items: [{ status: "ready", key: "ecc:skill:ready-skill", version: "1.0.0", digest: DIGEST_READY, targets: ["codex"] }],
  });
  const targets = selectApprovedArtifacts(plan, artifactsDir);
  const badStorage: ArtifactStorage = {
    exists: async () => false,
    put: async () => {},
    verify: async () => false,
  };
  await assert.rejects(() => uploadApprovedArtifacts(targets, badStorage), /verification failed/i);
});
