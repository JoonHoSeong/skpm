import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

export const PublishPlanItemSchema = z.object({
  status: z.literal("ready"),
  key: z.string().min(1),
  version: z.string().min(1),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  targets: z.array(z.string()),
});

export const PublishPlanSchema = z.object({
  schemaVersion: z.literal(1),
  runId: z.string().min(1),
  catalogHash: z.string().min(1).optional(),
  items: z.array(PublishPlanItemSchema),
});

export type PublishPlanItem = z.infer<typeof PublishPlanItemSchema>;
export type PublishPlan = z.infer<typeof PublishPlanSchema>;

export interface ApprovedArtifact {
  item: PublishPlanItem;
  key: string;
  filepath: string;
  body: Buffer;
  contentSha256: string;
}

export interface ArtifactStorage {
  exists(key: string): Promise<boolean>;
  put(key: string, body: Buffer, meta: { contentType: string; cacheControl: string; sha256: string }): Promise<void>;
  verify?(key: string, expectedSha256: string): Promise<boolean>;
}

export interface UploadSummary {
  total: number;
  uploaded: number;
  skipped: number;
  verified: number;
  dryRun: boolean;
}

export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function validatePublishPlan(raw: unknown, expectedRunId?: string): PublishPlan {
  const parsed = PublishPlanSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path?.join(".") || "<root>";
    throw new Error(`Invalid publish plan at ${path}: ${issue?.message ?? parsed.error.message}`);
  }
  const plan = parsed.data;
  if (expectedRunId && plan.runId !== expectedRunId) {
    throw new Error(`Publish plan runId mismatch: expected ${expectedRunId}, got ${plan.runId}`);
  }

  const seenKeys = new Set<string>();
  const seenDigests = new Set<string>();
  for (const item of plan.items) {
    if (seenKeys.has(item.key)) {
      throw new Error(`Duplicate key in publish plan: ${item.key}`);
    }
    if (seenDigests.has(item.digest)) {
      throw new Error(`Duplicate digest in publish plan: ${item.digest}`);
    }
    seenKeys.add(item.key);
    seenDigests.add(item.digest);
  }
  return plan;
}

export function loadPublishPlan(planPath: string, expectedRunId?: string): PublishPlan {
  if (!existsSync(planPath)) {
    throw new Error(`Publish plan not found: ${planPath}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(planPath, "utf8"));
  } catch (err) {
    throw new Error(`Failed to parse publish plan JSON (${planPath}): ${(err as Error).message}`);
  }
  return validatePublishPlan(raw, expectedRunId);
}

export function selectApprovedArtifacts(plan: PublishPlan, artifactsDir: string): ApprovedArtifact[] {
  if (plan.items.length === 0) return [];

  const approved: ApprovedArtifact[] = [];
  for (const item of plan.items) {
    const filepath = join(artifactsDir, `${item.digest}.json`);
    if (!existsSync(filepath)) {
      throw new Error(`Missing approved artifact file for ${item.key}: ${filepath}`);
    }
    const body = readFileSync(filepath);
    if (body.length === 0) {
      throw new Error(`Empty artifact file for ${item.key}: ${filepath}`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(body.toString("utf8"));
    } catch (err) {
      throw new Error(`Corrupt artifact JSON for ${item.key} (${filepath}): ${(err as Error).message}`);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`Invalid artifact object for ${item.key}: ${filepath}`);
    }
    const embeddedDigest = (parsed as Record<string, unknown>).digest;
    if (typeof embeddedDigest === "string" && embeddedDigest !== item.digest) {
      throw new Error(`Artifact digest mismatch for ${item.key}: expected ${item.digest}, got ${embeddedDigest}`);
    }
    approved.push({
      item,
      key: `sha256/${item.digest}.json`,
      filepath,
      body,
      contentSha256: sha256Hex(body),
    });
  }
  return approved;
}

export async function uploadApprovedArtifacts(
  targets: ApprovedArtifact[],
  storage: ArtifactStorage,
  opts: { dryRun?: boolean; onProgress?: (summary: UploadSummary) => void } = {},
): Promise<UploadSummary> {
  const dryRun = Boolean(opts.dryRun);
  const summary: UploadSummary = {
    total: targets.length,
    uploaded: 0,
    skipped: 0,
    verified: 0,
    dryRun,
  };

  for (const target of targets) {
    if (dryRun) {
      summary.skipped++;
      continue;
    }
    const exists = await storage.exists(target.key);
    if (exists) {
      if (storage.verify) {
        const ok = await storage.verify(target.key, target.contentSha256);
        if (!ok) {
          throw new Error(`Remote artifact hash mismatch for existing object ${target.key}`);
        }
        summary.verified++;
      }
      summary.skipped++;
      opts.onProgress?.(summary);
      continue;
    }
    await storage.put(target.key, target.body, {
      contentType: "application/json",
      cacheControl: "public, max-age=31536000, immutable",
      sha256: target.contentSha256,
    });
    if (storage.verify) {
      const ok = await storage.verify(target.key, target.contentSha256);
      if (!ok) {
        throw new Error(`Remote artifact hash verification failed after upload: ${target.key}`);
      }
      summary.verified++;
    }
    summary.uploaded++;
    opts.onProgress?.(summary);
  }
  return summary;
}
