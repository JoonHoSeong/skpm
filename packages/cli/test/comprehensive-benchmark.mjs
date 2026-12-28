#!/usr/bin/env node
/**
 * 6-axis 종합 공정 벤치마크:
 * 1) Hard Long-Form 영어 문장형 15개 질의 (온라인 대 온라인):
 *    ok, withHits, relevantTop5, medianMs, p95Ms, totalBytes, approxTokens, jsonParseableRate
 * 2) 멀티타입(Skill + MCP + Agent) 통합 발견 6개 질의 (온라인)
 * 3) 제로-서치 자동 구성 (`skillbrew auto --dry-run`)
 * 4) 격리 라이프사이클 왕복 (`add --dry-run` -> `add` -> `list` -> `doctor` -> `remove` -> `history`)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";

const CLI = resolve(process.argv[2] ?? "packages/cli/dist/index.js");
const API_BASE = process.env.SKILLBREW_API ?? "https://skillbrew.slothprogrammer.cloud";

const HARD_LONG_QUERIES = [
  { q: "how to harden postgres row level security policies in production", expectRe: /postgres|supabase|sql/i },
  { q: "debug flaky playwright e2e browser tests in ci", expectRe: /playwright|e2e|browser/i },
  { q: "optimize multi stage dockerfile image size for node", expectRe: /docker/i },
  { q: "verify stripe webhook signatures safely in nextjs app", expectRe: /stripe/i },
  { q: "write reusable terraform modules with automated test verification", expectRe: /terraform/i },
  { q: "deploy cloudflare workers with kv bindings using wrangler", expectRe: /cloudflare|wrangler/i },
  { q: "automate github actions release workflows for npm packages", expectRe: /github.*action|actions|ci/i },
  { q: "handle fastapi dependency injection and async database sessions", expectRe: /fastapi|python/i },
  { q: "configure kubernetes helm charts and pod autoscaling", expectRe: /kubernetes|k8s|helm/i },
  { q: "build accessible react components with tailwind css styles", expectRe: /react|tailwind|frontend|ui/i },
  { q: "migrate react app to nextjs app router server components", expectRe: /nextjs|next/i },
  { q: "use openai structured outputs with zod schema validation", expectRe: /openai|zod|llm|ai/i },
  { q: "build serverless aws lambda apis with observability", expectRe: /aws|lambda/i },
  { q: "set up expo react native mobile navigation and builds", expectRe: /expo|react-native|mobile/i },
  { q: "design graphql api schemas and prevent n plus one queries", expectRe: /graphql|api/i },
];

const MULTI_TYPE_QUERIES = [
  "playwright browser mcp",
  "cloudflare workers mcp",
  "stripe payment mcp",
  "supabase database mcp",
  "code review agent",
  "github actions",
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

async function benchServerHardLong() {
  const times = [];
  let ok = 0, withHits = 0, relevantTop5 = 0, totalBytes = 0, jsonOk = 0, returnedResults = 0;
  for (const { q, expectRe } of HARD_LONG_QUERIES) {
    const t0 = performance.now();
    try {
      const res = await fetch(`${API_BASE}/api/v3/search?q=${encodeURIComponent(q)}&compact=1&limit=5`);
      const text = await res.text();
      const ms = performance.now() - t0;
      totalBytes += Buffer.byteLength(text, "utf8");
      if (res.ok) {
        const body = JSON.parse(text);
        jsonOk++;
        ok++;
        const rows = body?.results ?? [];
        returnedResults += rows.length;
        if (rows.length > 0) withHits++;
        if (rows.slice(0, 5).some(r => expectRe.test(`${r.id} ${r.source} ${r.description ?? ""}`))) relevantTop5++;
        times.push(ms);
      }
    } catch {}
  }
  const approxTokens = Math.round(totalBytes / 4);
  return {
    name: "skillbrew /api/v3/search?compact=1 (online)",
    total: HARD_LONG_QUERIES.length,
    ok,
    withHits,
    relevantTop5,
    returnedResults,
    ...stats(times),
    totalBytes,
    approxTokens,
    bytesPerResult: returnedResults ? Math.round(totalBytes / returnedResults) : 0,
    tokensPerResult: returnedResults ? Math.round(approxTokens / returnedResults) : 0,
    jsonParseableRate: `${jsonOk}/${HARD_LONG_QUERIES.length}`,
  };
}

function benchCliHardLong() {
  const times = [];
  let ok = 0, withHits = 0, relevantTop5 = 0, totalBytes = 0, jsonOk = 0;
  let routable = 0, totalRows = 0;
  for (const { q, expectRe } of HARD_LONG_QUERIES) {
    const t0 = performance.now();
    try {
      const out = execFileSync(
        process.execPath,
        [CLI, "search", q, "--online", "--compact", "--with-route", "--limit", "5", "--json"],
        { encoding: "utf8", timeout: 25000 },
      );
      const ms = performance.now() - t0;
      totalBytes += Buffer.byteLength(out, "utf8");
      const body = JSON.parse(out);
      jsonOk++;
      if (body?.ok) {
        ok++;
        const rows = body.result?.results ?? [];
        if (rows.length > 0) withHits++;
        totalRows += rows.length;
        routable += rows.filter(r => r.installRoute && r.installRoute !== "catalog").length;
        if (rows.slice(0, 5).some(r => expectRe.test(`${r.id} ${r.installRef} ${r.description ?? ""}`))) relevantTop5++;
        times.push(ms);
      }
    } catch {}
  }
  const approxTokens = Math.round(totalBytes / 4);
  return {
    name: "skillbrew CLI --online --with-route",
    total: HARD_LONG_QUERIES.length,
    ok,
    withHits,
    relevantTop5,
    returnedResults: totalRows,
    routableRatio: totalRows ? `${routable}/${totalRows}` : "0/0",
    ...stats(times),
    totalBytes,
    approxTokens,
    bytesPerResult: totalRows ? Math.round(totalBytes / totalRows) : 0,
    tokensPerResult: totalRows ? Math.round(approxTokens / totalRows) : 0,
    jsonParseableRate: `${jsonOk}/${HARD_LONG_QUERIES.length}`,
  };
}

function benchSkillsFindHardLong() {
  const times = [];
  let ok = 0, withHits = 0, relevantTop5 = 0, totalBytes = 0, jsonOk = 0, returnedResults = 0;
  for (const { q, expectRe } of HARD_LONG_QUERIES) {
    const t0 = performance.now();
    try {
      const out = execFileSync("npx", ["-y", "skills", "find", q], {
        encoding: "utf8",
        timeout: 25000,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const ms = performance.now() - t0;
      totalBytes += Buffer.byteLength(out, "utf8");
      ok++;
      try { JSON.parse(out); jsonOk++; } catch {}
      const trimmed = out.trim();
      const rowCount = (trimmed.match(/https:\/\/skills\.sh\//g) ?? []).length;
      returnedResults += rowCount;
      const hasInstallHint = /skills add|@/i.test(trimmed);
      if (trimmed.length > 40 && hasInstallHint) withHits++;
      if (expectRe.test(trimmed)) relevantTop5++;
      times.push(ms);
    } catch {}
  }
  const approxTokens = Math.round(totalBytes / 4);
  return {
    name: "npx skills find (online)",
    total: HARD_LONG_QUERIES.length,
    ok,
    withHits,
    relevantTop5,
    returnedResults,
    ...stats(times),
    totalBytes,
    approxTokens,
    bytesPerResult: returnedResults ? Math.round(totalBytes / returnedResults) : 0,
    tokensPerResult: returnedResults ? Math.round(approxTokens / returnedResults) : 0,
    jsonParseableRate: `${jsonOk}/${HARD_LONG_QUERIES.length}`,
  };
}

function benchMultiTypeDiscover() {
  const times = [];
  let mcpOrAgentDetected = 0;
  let ok = 0;
  for (const q of MULTI_TYPE_QUERIES) {
    const t0 = performance.now();
    try {
      const out = execFileSync(
        process.execPath,
        [CLI, "discover", q, "--online", "--with-route", "--compact", "--limit", "5", "--json"],
        { encoding: "utf8", timeout: 25000 },
      );
      times.push(performance.now() - t0);
      const body = JSON.parse(out);
      if (body?.ok) {
        ok++;
        const rows = body.result?.results ?? [];
        if (rows.some(r => r.kind === "mcp" || r.kind === "agent")) mcpOrAgentDetected++;
      }
    } catch {}
  }
  return { total: MULTI_TYPE_QUERIES.length, ok, mcpOrAgentDetected, ...stats(times) };
}

function benchAutoAndLifecycle() {
  const root = mkdtempSync(join(tmpdir(), "skillbrew-bench-ux-"));
  const home = join(root, "home");
  const project = join(root, "project");
  mkdirSync(home, { recursive: true });
  mkdirSync(join(project, ".codex"), { recursive: true });
  try {
    writeFileSync(join(project, "package.json"), JSON.stringify({
      name: "bench-app",
      dependencies: { next: "^15.5.0", react: "^19.0.0", stripe: "^17.0.0", "@supabase/supabase-js": "^2.45.0" },
      devDependencies: { typescript: "^5.7.0", vitest: "^2.0.0", playwright: "^1.48.0", tailwindcss: "^4.0.0" },
    }, null, 2));
    writeFileSync(join(project, "wrangler.jsonc"), JSON.stringify({ name: "bench-worker" }));
    writeFileSync(join(project, "Dockerfile"), "FROM node:22-alpine\n");
    const env = { ...process.env, HOME: home, CODEX_HOME: join(home, ".codex") };
    const run = (...args) => JSON.parse(execFileSync(process.execPath, [CLI, ...args, "--json"], { cwd: project, env, encoding: "utf8", timeout: 25000 }));

    const tAuto = performance.now();
    const autoRes = run("auto", "--project", "--target", "codex", "--dry-run");
    const autoMs = Math.round(performance.now() - tAuto);
    const recs = autoRes.result?.recommended ?? [];

    const tLife = performance.now();
    const preview = run("add", "skillbrew:skill:skillbrew", "--project", "--target", "codex", "--offline", "--dry-run");
    const added = run("add", "skillbrew:skill:skillbrew", "--project", "--target", "codex", "--offline", "--expected", preview.result.planId, "--yes");
    const listed = run("list", "--project", "--target", "codex");
    const doctor = run("doctor");
    const removed = run("remove", "skillbrew:skill:skillbrew", "--project", "--target", "codex", "--offline");
    const hist = run("history");
    const lifecycleMs = Math.round(performance.now() - tLife);

    return {
      auto: {
        ok: autoRes.ok,
        durationMs: autoMs,
        recommendedCount: recs.length,
        mcpCount: recs.filter(r => r.kind === "mcp").length,
        skillCount: recs.filter(r => r.kind === "skill").length,
        planIdPresent: Boolean(autoRes.result?.plan?.planId),
      },
      lifecycle: {
        durationMs: lifecycleMs,
        previewOk: preview.ok,
        addOk: added.ok,
        listCount: listed.result?.length ?? 0,
        doctorOk: doctor.ok,
        removeOk: removed.ok,
        historyCount: hist.result?.length ?? 0,
      },
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const serverHardLong = await benchServerHardLong();
const cliHardLong = benchCliHardLong();
const findSkillsHardLong = benchSkillsFindHardLong();
const multiTypeDiscover = benchMultiTypeDiscover();
const { auto, lifecycle } = benchAutoAndLifecycle();

console.log(JSON.stringify({
  hardLongForm: { serverHardLong, cliHardLong, findSkillsHardLong },
  multiTypeDiscover,
  auto,
  lifecycle,
}, null, 2));
