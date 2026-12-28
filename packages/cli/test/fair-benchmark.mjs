#!/usr/bin/env node
/**
 * 공정 온라인/Holdout 벤치마크:
 * - 동의어 사전에 의존하지 않는 영어 Holdout 15개 질의 사용
 * - 오프라인이 아닌 동일한 온라인 경로로 비교:
 *   1. Skillbrew CLI `--online --compact --with-route` (실제 네트워크 피드 재검증)
 *   2. Skillbrew Server Search API (`/api/v3/search`)
 *   3. `npx -y skills find` (find-skills, 설치되어 있거나 네트워크 허용 시)
 */
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";

const CLI = process.argv[2] ?? "packages/cli/dist/index.js";
const API_BASE = process.env.SKILLBREW_API ?? "https://skillbrew.slothprogrammer.cloud";

const HOLDOUT_QUERIES = [
  "stripe payment webhook",
  "supabase row level security",
  "cloudflare workers kv",
  "expo react native",
  "aws lambda serverless",
  "terraform module best practices",
  "docker multi stage build",
  "openai structured outputs",
  "playwright browser automation",
  "nextjs app router",
  "graphql api schema",
  "postgres index tuning",
  "github actions release",
  "fastapi dependency injection",
  "kubernetes helm chart",
];

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const median = sorted.length
    ? sorted.length % 2
      ? sorted[(sorted.length - 1) / 2]
      : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
    : 0;
  const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] : 0;
  return { medianMs: Math.round(median), p95Ms: Math.round(p95) };
}

async function benchServerApi() {
  const times = [];
  let ok = 0;
  let withHits = 0;
  for (const q of HOLDOUT_QUERIES) {
    const t0 = performance.now();
    try {
      const res = await fetch(`${API_BASE}/api/v3/search?q=${encodeURIComponent(q)}&limit=5`);
      const ms = performance.now() - t0;
      if (res.ok) {
        const body = await res.json();
        ok++;
        if (body?.results?.length > 0) withHits++;
        times.push(ms);
      }
    } catch {
      // counted as failure
    }
  }
  return { name: "skillbrew /api/v3/search (online)", total: HOLDOUT_QUERIES.length, ok, withHits, ...stats(times) };
}

function benchCliOnline() {
  const times = [];
  let ok = 0;
  let withHits = 0;
  let routableCount = 0;
  let totalRows = 0;
  for (const q of HOLDOUT_QUERIES) {
    const t0 = performance.now();
    try {
      const out = execFileSync(
        process.execPath,
        [CLI, "search", q, "--online", "--compact", "--with-route", "--limit", "5", "--json"],
        { encoding: "utf8", timeout: 25000 },
      );
      const ms = performance.now() - t0;
      const body = JSON.parse(out);
      if (body?.ok) {
        ok++;
        const rows = body.result?.results ?? [];
        if (rows.length > 0) withHits++;
        totalRows += rows.length;
        routableCount += rows.filter(r => r.installRoute && r.installRoute !== "catalog").length;
        times.push(ms);
      }
    } catch {
      // counted as failure
    }
  }
  return {
    name: "skillbrew CLI --online --with-route",
    total: HOLDOUT_QUERIES.length,
    ok,
    withHits,
    routableRatio: totalRows ? `${routableCount}/${totalRows}` : "0/0",
    ...stats(times),
  };
}

function benchSkillsFind() {
  const times = [];
  let ok = 0;
  let withHits = 0;
  for (const q of HOLDOUT_QUERIES) {
    const t0 = performance.now();
    try {
      const out = execFileSync("npx", ["-y", "skills", "find", q], {
        encoding: "utf8",
        timeout: 25000,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const ms = performance.now() - t0;
      ok++;
      if (out && out.trim().length > 40) withHits++;
      times.push(ms);
    } catch {
      // counted as failure
    }
  }
  return { name: "npx skills find (online)", total: HOLDOUT_QUERIES.length, ok, withHits, ...stats(times) };
}

const server = await benchServerApi();
const cliOnline = benchCliOnline();
const findSkills = process.argv.includes("--with-find-skills") ? benchSkillsFind() : null;

console.log(JSON.stringify({ holdoutQueries: HOLDOUT_QUERIES.length, server, cliOnline, ...(findSkills ? { findSkills } : {}) }, null, 2));
