#!/usr/bin/env node
// R2에 검증된 승인 목록(plan.json)의 아티팩트만 업로드
// 사용법: node --import tsx packages/registry/scripts/upload-artifacts.mts [--run-id <id>] [--plan <path>] [--artifacts-dir <dir>] [--dry-run]

import { S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadPublishPlan,
  selectApprovedArtifacts,
  sha256Hex,
  uploadApprovedArtifacts,
  type ArtifactStorage,
} from "../src/publish-plan.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, "..");
const defaultArtifactsDir = join(pkgRoot, "artifacts", "sha256");
const defaultRunsDir = join(pkgRoot, "runs");
const BUCKET = "skillbrew-artifacts";

interface CliArgs {
  runId?: string;
  planPath?: string;
  artifactsDir: string;
  dryRun: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  let runId: string | undefined;
  let planPath: string | undefined;
  let artifactsDir = defaultArtifactsDir;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--run-id" && argv[i + 1]) {
      runId = argv[++i];
    } else if (arg === "--plan" && argv[i + 1]) {
      planPath = resolve(argv[++i]);
    } else if (arg === "--artifacts-dir" && argv[i + 1]) {
      artifactsDir = resolve(argv[++i]);
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }
  return { runId, planPath, artifactsDir, dryRun };
}

function resolvePlanPath(args: CliArgs): string {
  if (args.planPath) return args.planPath;
  if (args.runId) return join(defaultRunsDir, args.runId, "plan.json");

  const latestAlias = join(defaultRunsDir, "run_latest", "plan.json");
  if (existsSync(latestAlias)) return latestAlias;

  if (!existsSync(defaultRunsDir)) {
    throw new Error(`Runs directory not found: ${defaultRunsDir}`);
  }
  const runs = readdirSync(defaultRunsDir)
    .filter(r => r.startsWith("run_") && r !== "run_latest")
    .sort();
  if (runs.length === 0) {
    throw new Error(`No run directories found in ${defaultRunsDir}`);
  }
  const latestRun = runs[runs.length - 1];
  console.log(`최신 실행 디렉토리 사용: ${latestRun}`);
  return join(defaultRunsDir, latestRun, "plan.json");
}

async function readStreamToBuffer(body: unknown): Promise<Buffer> {
  if (!body) throw new Error("Empty S3 response body");
  if (typeof (body as { transformToByteArray?: () => Promise<Uint8Array> }).transformToByteArray === "function") {
    return Buffer.from(await (body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray());
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function createR2Storage(): ArtifactStorage {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const accessKey = process.env.R2_ACCESS_KEY_ID;
  const secretKey = process.env.R2_SECRET_ACCESS_KEY;

  if (!accountId || !accessKey || !secretKey) {
    throw new Error("필수 환경 변수 누락: CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY");
  }

  const client = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: accessKey, secretAccessKey: secretKey },
  });

  return {
    async exists(key: string): Promise<boolean> {
      try {
        await client.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
        return true;
      } catch (e) {
        if ((e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) {
          return false;
        }
        throw e;
      }
    },
    async put(key, body, meta): Promise<void> {
      await client.send(new PutObjectCommand({
        Bucket: BUCKET,
        Key: key,
        Body: body,
        ContentType: meta.contentType,
        CacheControl: meta.cacheControl,
      }));
    },
    async verify(key, expectedSha256): Promise<boolean> {
      const res = await client.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
      const remoteBytes = await readStreamToBuffer(res.Body);
      return sha256Hex(remoteBytes) === expectedSha256;
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const planPath = resolvePlanPath(args);

  console.log("=== R2 아티팩트 업로드 준비 ===");
  console.log(`버킷: ${BUCKET}`);
  console.log(`계획 파일: ${planPath}`);
  console.log(`아티팩트 디렉토리: ${args.artifactsDir}`);
  if (args.dryRun) console.log("모드: dry-run (쓰기 없음)");

  // 엄격 검증: plan.json 실패·누락·불일치·변조 시 첫 쓰기 전에 즉시 중단
  const plan = loadPublishPlan(planPath, args.runId);
  console.log(`plan.json 검증 완료 (runId=${plan.runId}, 승인 항목=${plan.items.length}개)`);

  if (plan.items.length === 0) {
    console.log("승인된 항목이 0건입니다. 쓰기 없이 종료합니다.");
    return;
  }

  const targets = selectApprovedArtifacts(plan, args.artifactsDir);
  console.log(`로컬 아티팩트 검증 완료: ${targets.length}개`);

  const storage: ArtifactStorage = args.dryRun
    ? {
        exists: async () => false,
        put: async () => { throw new Error("dry-run must never write"); },
      }
    : createR2Storage();

  const summary = await uploadApprovedArtifacts(targets, storage, {
    dryRun: args.dryRun,
    onProgress(s) {
      if ((s.uploaded > 0 && s.uploaded % 50 === 0) || (s.skipped > 0 && s.skipped % 100 === 0)) {
        console.log(`  진행: 업로드 ${s.uploaded}개, 건너뜀 ${s.skipped}개, 검증 ${s.verified}개`);
      }
    },
  });

  console.log("\n=== 업로드 완료 ===");
  console.log(`대상: ${summary.total}개`);
  console.log(`업로드: ${summary.uploaded}개`);
  console.log(`건너뜀: ${summary.skipped}개`);
  console.log(`해시 검증: ${summary.verified}개`);
}

main().catch(e => {
  console.error("치명적 오류:", e instanceof Error ? e.message : e);
  process.exit(1);
});
