#!/usr/bin/env node
// postinstall: auto-run `skillbrew init --all` after global install
// Runs in the installed package's dist/ directory context

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(__dirname, "..");
const cliEntry = join(pkgRoot, "dist", "index.js");

// Only run on global install (npm sets npm_config_global), skip on local/dev installs
const isGlobal = process.env.npm_config_global === "true";
const isCI = process.env.CI === "true";
const isTest = process.env.npm_config_argv?.includes("test") ?? false;

if (!isGlobal || isCI || isTest || !existsSync(cliEntry)) {
  // Not a global production install — skip silently
  process.exit(0);
}

// Run `skillbrew init --all` with the user's actual home directory
const home = process.env.HOME || process.env.USERPROFILE;
const env = { ...process.env, HOME: home, USERPROFILE: home, SKILLBREW_OFFLINE: "1" };

const result = spawnSync(process.execPath, [cliEntry, "init", "--all"], {
  cwd: home,
  env,
  encoding: "utf8",
  stdio: "pipe",
  timeout: 30_000,
});

if (result.status === 0) {
  console.log("✅ Skillbrew 메타-스킬이 모든 감지된 에이전트에 자동 등록되었습니다.");
  console.log("   새 에이전트 세션에서 `/skillbrew` 슬래시 명령이 바로 작동합니다.");
} else {
  const msg = result.stderr?.toString().trim() || result.stdout?.toString().trim();
  console.warn("⚠️  자동 등록 중 일부 대상이 실패했습니다 (수동 실행 권장):");
  console.warn("   skillbrew init --all");
  if (msg) console.warn("   사유:", msg.split("\n")[0]);
}

process.exit(0); // Never fail the install