import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateReleaseCandidate,
  rollbackToLastKnownGood,
  type ChannelState,
  type ReleaseRecord,
} from "../src/release-pipeline.js";
import type { PublishPlan } from "../src/publish-plan.js";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const DIGEST_1 = "1".repeat(64);
const DIGEST_2 = "2".repeat(64);
const DIGEST_3 = "3".repeat(64);

const initialStable: ReleaseRecord = {
  key: "ecc:skill:django-security",
  version: "1.0.0",
  digest: DIGEST_1,
  channel: "stable",
  sourceRevision: SHA_A,
  publishedAt: "2026-12-01T00:00:00.000Z",
};

const baseState = (): ChannelState => ({
  beta: [{ ...initialStable, channel: "beta" }],
  stable: [initialStable],
  lastKnownGoodStable: [],
  withdrawn: [],
});

const nextCandidate: ReleaseRecord = {
  key: "ecc:skill:django-security",
  version: "1.1.0",
  digest: DIGEST_2,
  channel: "stable",
  sourceRevision: SHA_B,
  publishedAt: "2026-12-28T00:00:00.000Z",
};

const makePlan = (candidates: ReleaseRecord[]): PublishPlan => ({
  schemaVersion: 1,
  runId: "run_release_1",
  catalogHash: "cafebabe",
  items: candidates.map(c => ({
    status: "ready",
    key: c.key,
    version: c.version,
    digest: c.digest,
    targets: ["codex", "claude"],
  })),
});

test("promotes verified candidates and preserves previous stable as lastKnownGoodStable", () => {
  const result = evaluateReleaseCandidate({
    state: baseState(),
    plan: makePlan([nextCandidate]),
    parityOk: true,
    installRegressionOk: true,
    securityStats: { blockedBySecurity: 0, unpinnedRevision: 0 },
    candidates: [nextCandidate],
  });

  assert.equal(result.promote, true);
  assert.deepEqual(result.reasons, []);
  assert.equal(result.nextState.stable[0].version, "1.1.0");
  assert.equal(result.nextState.beta[0].version, "1.1.0");
  assert.equal(result.nextState.lastKnownGoodStable[0].version, "1.0.0");
});

test("blocks promotion when parity, install regression, or security gates fail", () => {
  const state = baseState();
  const plan = makePlan([nextCandidate]);

  const parityFail = evaluateReleaseCandidate({
    state, plan, parityOk: false, installRegressionOk: true,
    securityStats: { blockedBySecurity: 0, unpinnedRevision: 0 }, candidates: [nextCandidate],
  });
  assert.equal(parityFail.promote, false);
  assert.ok(parityFail.reasons.includes("CATALOG_PARITY_FAILED"));
  assert.equal(parityFail.nextState.stable[0].version, "1.0.0");

  const installFail = evaluateReleaseCandidate({
    state, plan, parityOk: true, installRegressionOk: false,
    securityStats: { blockedBySecurity: 0, unpinnedRevision: 0 }, candidates: [nextCandidate],
  });
  assert.equal(installFail.promote, false);
  assert.ok(installFail.reasons.includes("INSTALL_REGRESSION_FAILED"));

  const securityFail = evaluateReleaseCandidate({
    state, plan, parityOk: true, installRegressionOk: true,
    securityStats: { blockedBySecurity: 1, unpinnedRevision: 1 }, candidates: [nextCandidate],
  });
  assert.equal(securityFail.promote, false);
  assert.ok(securityFail.reasons.includes("SECURITY_BLOCKED_ITEMS_PRESENT"));
  assert.ok(securityFail.reasons.includes("UNPINNED_SOURCE_REVISION"));
});

test("blocks immutable version conflict when same key@version carries a different digest", () => {
  const conflicting: ReleaseRecord = { ...initialStable, digest: DIGEST_3 };
  const result = evaluateReleaseCandidate({
    state: baseState(),
    plan: makePlan([conflicting]),
    parityOk: true,
    installRegressionOk: true,
    securityStats: { blockedBySecurity: 0, unpinnedRevision: 0 },
    candidates: [conflicting],
  });

  assert.equal(result.promote, false);
  assert.ok(result.reasons.some(r => r.startsWith("IMMUTABLE_VERSION_CONFLICT:")));
});

test("rolls back stable to lastKnownGoodStable and records withdrawn releases", () => {
  const promoted = evaluateReleaseCandidate({
    state: baseState(),
    plan: makePlan([nextCandidate]),
    parityOk: true,
    installRegressionOk: true,
    securityStats: { blockedBySecurity: 0, unpinnedRevision: 0 },
    candidates: [nextCandidate],
  }).nextState;

  const rolledBack = rollbackToLastKnownGood(promoted, "Post-deploy smoke failure", "2026-12-28T01:00:00.000Z");
  assert.equal(rolledBack.stable[0].version, "1.0.0");
  assert.equal(rolledBack.withdrawn.length, 1);
  assert.equal(rolledBack.withdrawn[0].version, "1.1.0");
  assert.equal(rolledBack.withdrawn[0].reason, "Post-deploy smoke failure");
});
