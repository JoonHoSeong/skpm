import type { PublishPlan } from "./publish-plan";

export interface ReleaseRecord {
  key: string;
  version: string;
  digest: string;
  channel: "beta" | "stable";
  sourceRevision: string;
  publishedAt: string;
}

export interface WithdrawnRecord {
  key: string;
  version: string;
  channel: "beta" | "stable";
  reason: string;
  withdrawnAt: string;
}

export interface ChannelState {
  beta: ReleaseRecord[];
  stable: ReleaseRecord[];
  lastKnownGoodStable: ReleaseRecord[];
  withdrawn: WithdrawnRecord[];
}

export interface ReleaseEvaluationInput {
  state: ChannelState;
  plan: PublishPlan;
  parityOk: boolean;
  installRegressionOk: boolean;
  securityStats: {
    blockedBySecurity: number;
    unpinnedRevision: number;
  };
  candidates: ReleaseRecord[];
  now?: string;
}

export interface ReleaseEvaluationResult {
  promote: boolean;
  reasons: string[];
  nextState: ChannelState;
}

const PINNED_SHA_RE = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

export function evaluateReleaseCandidate(input: ReleaseEvaluationInput): ReleaseEvaluationResult {
  const { state, plan, parityOk, installRegressionOk, securityStats, candidates } = input;
  const reasons: string[] = [];

  if (!parityOk) {
    reasons.push("CATALOG_PARITY_FAILED");
  }
  if (!installRegressionOk) {
    reasons.push("INSTALL_REGRESSION_FAILED");
  }
  if (securityStats.blockedBySecurity > 0) {
    reasons.push("SECURITY_BLOCKED_ITEMS_PRESENT");
  }
  if (securityStats.unpinnedRevision > 0) {
    reasons.push("UNPINNED_SOURCE_REVISION");
  }

  const approvedMap = new Map(plan.items.map(item => [item.key, item]));
  const existingStableByKeyVersion = new Map(
    state.stable.map(r => [`${r.key}@${r.version}`, r.digest]),
  );

  for (const candidate of candidates) {
    const approved = approvedMap.get(candidate.key);
    if (!approved || approved.digest !== candidate.digest || approved.version !== candidate.version) {
      reasons.push(`UNAPPROVED_CANDIDATE:${candidate.key}@${candidate.version}`);
      continue;
    }
    if (!PINNED_SHA_RE.test(candidate.sourceRevision)) {
      reasons.push(`UNPINNED_CANDIDATE:${candidate.key}`);
    }
    const existingDigest = existingStableByKeyVersion.get(`${candidate.key}@${candidate.version}`);
    if (existingDigest && existingDigest !== candidate.digest) {
      reasons.push(`IMMUTABLE_VERSION_CONFLICT:${candidate.key}@${candidate.version}`);
    }
  }

  if (reasons.length > 0) {
    return {
      promote: false,
      reasons,
      nextState: state,
    };
  }

  const timestamp = input.now ?? new Date().toISOString();
  const betaByKey = new Map(state.beta.map(r => [r.key, r]));
  const stableByKey = new Map(state.stable.map(r => [r.key, r]));

  for (const candidate of candidates) {
    const record: ReleaseRecord = { ...candidate, publishedAt: candidate.publishedAt || timestamp };
    betaByKey.set(record.key, { ...record, channel: "beta" });
    stableByKey.set(record.key, { ...record, channel: "stable" });
  }

  return {
    promote: true,
    reasons: [],
    nextState: {
      beta: [...betaByKey.values()],
      stable: [...stableByKey.values()],
      lastKnownGoodStable: [...state.stable],
      withdrawn: [...state.withdrawn],
    },
  };
}

export function rollbackToLastKnownGood(
  state: ChannelState,
  reason: string,
  now: string = new Date().toISOString(),
): ChannelState {
  const goodSet = new Set(state.lastKnownGoodStable.map(r => `${r.key}@${r.version}:${r.digest}`));
  const newlyWithdrawn: WithdrawnRecord[] = state.stable
    .filter(r => !goodSet.has(`${r.key}@${r.version}:${r.digest}`))
    .map(r => ({
      key: r.key,
      version: r.version,
      channel: "stable",
      reason,
      withdrawnAt: now,
    }));

  return {
    beta: [...state.beta],
    stable: [...state.lastKnownGoodStable],
    lastKnownGoodStable: [...state.lastKnownGoodStable],
    withdrawn: [...state.withdrawn, ...newlyWithdrawn],
  };
}
