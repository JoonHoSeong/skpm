import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const skill = "skills/skillbrew/SKILL.md";
function setup(t) {
  const cwd = mkdtempSync(join(tmpdir(), "skillbrew-init-"));
  const home = join(cwd, "home");
  mkdirSync(home);
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], {
    cwd, encoding: "utf8", env: { ...process.env, HOME: home, USERPROFILE: home, SKILLBREW_OFFLINE: "1" },
  });
  return { cwd, home, run };
}

test("detect project agents, repeat safely and remove all targets", t => {
  const { cwd, run } = setup(t);
  assert.equal(run("init").status, 1);
  writeFileSync(join(cwd, "AGENTS.md"), "");
  mkdirSync(join(cwd, ".claude"));
  assert.equal(run("init").status, 0);
  assert.equal(existsSync(join(cwd, ".cursor")), false);
  assert.equal(run("init", "--all").status, 0);
  const log = () => readFileSync(join(cwd, ".skpm.json"), "utf8");
  const before = log();
  assert.equal(JSON.parse(before).skills.length, 14); // Shared files still have one receipt per target.
  assert.equal(run("init", "--all").status, 0);
  assert.equal(log(), before);
  for (const dir of [".agents", ".claude", ".cursor", ".windsurf", ".gemini", ".github", ".opencode", ".cline", ".roo", ".kiro", ".pi"]) {
    assert.match(readFileSync(join(cwd, dir, skill), "utf8"), /^---\nname: skillbrew\ndescription:/);
  }
  assert.equal(run("remove", "skillbrew").status, 0);
  assert.equal(JSON.parse(log()).skills.length, 0);
});

test("home detection and explicit global registration are separate", t => {
  const { cwd, home, run } = setup(t);
  mkdirSync(join(home, ".codex"));
  assert.equal(run("init").status, 0);
  assert.ok(existsSync(join(cwd, ".agents", skill)));
  assert.equal(run("init", "--target", "cursor", "--global").status, 0);
  assert.ok(existsSync(join(home, ".cursor", skill)));
  assert.equal(run("remove", "skillbrew", "--global").status, 0);
  assert.ok(!existsSync(join(home, ".cursor", skill)));
});

test("reject conflicting flags, edited files and symlinks", t => {
  const { cwd, home, run } = setup(t);
  assert.equal(run("init", "--target", "codex", "--all").status, 1);
  assert.equal(run("init", "--target", "unknown").status, 1);
  assert.equal(run("init", "--target", "cursor").status, 0);
  const edited = join(cwd, ".cursor", skill);
  writeFileSync(edited, "local");
  assert.equal(run("init", "--all").status, 1);
  assert.equal(readFileSync(edited, "utf8"), "local");
  assert.ok(!existsSync(join(cwd, ".agents")));
  assert.equal(run("init", "--target", "cursor", "--force").status, 0);
  assert.match(readFileSync(edited, "utf8"), /^---\nname: skillbrew\ndescription:/);
  symlinkSync(home, join(cwd, ".claude"), "dir");
  assert.equal(run("init", "--target", "claude").status, 1);
  assert.equal(run("init", "--target", "claude", "--force").status, 1);
  assert.ok(!existsSync(join(home, skill)));
});

test("global init registers all 15 agents, aliases and Antigravity detection", t => {
  const { cwd, home, run } = setup(t);
  assert.equal(run("init", "--target", "hermes").status, 1);
  assert.equal(existsSync(join(cwd, ".hermes")), false);
  mkdirSync(join(home, ".hermes"));
  mkdirSync(join(home, ".pi"));
  mkdirSync(join(home, ".gemini", "config"), { recursive: true });
  assert.equal(run("init", "--global").status, 0);
  assert.ok(existsSync(join(home, ".hermes", skill)));
  assert.ok(existsSync(join(home, ".pi/agent", skill)));
  assert.ok(existsSync(join(home, ".gemini/config", skill)));
  assert.equal(existsSync(join(home, ".gemini", skill)), false);
  assert.equal(run("init", "--all", "--global").status, 0);
  const dirs = [
    ".agents", ".claude", ".cursor", ".codeium/windsurf", ".gemini/config",
    ".gemini", ".copilot", ".config/opencode", ".cline", ".roo", ".kiro", ".pi/agent", ".hermes",
  ];
  for (const dir of dirs) assert.ok(existsSync(join(home, dir, skill)), dir);
  assert.equal(run("remove", "skillbrew", "--global").status, 0);
  for (const dir of dirs) assert.ok(!existsSync(join(home, dir, skill)), dir);
  assert.equal(run("init", "--target", "agy").status, 0);
  assert.ok(existsSync(join(cwd, ".agents", skill)));
  assert.equal(run("init", "--target", "agy", "--global").status, 0);
  assert.ok(existsSync(join(home, ".gemini/config", skill)));
  assert.equal(run("init", "--target", "gemini-cli").status, 0);
  assert.ok(existsSync(join(cwd, ".gemini", skill)));
  assert.equal(run("init", "--target", "kiro-cli").status, 0);
  assert.ok(existsSync(join(cwd, ".kiro", skill)));
  assert.equal(run("init", "--target", "hermess", "--global").status, 0);
  assert.ok(existsSync(join(home, ".hermes", skill)));
});

test("doctor reports detected agents and detects outdated meta-skill", t => {
  const { cwd, run } = setup(t);
  mkdirSync(join(cwd, ".gemini", "config"), { recursive: true });
  assert.equal(run("init").status, 0);
  const okDoc = run("doctor");
  assert.equal(okDoc.status, 0, okDoc.stderr);
  assert.match(okDoc.stdout, /antigravity/);
  assert.match(okDoc.stdout, /최신/);

  writeFileSync(join(cwd, ".agents", skill), "outdated");
  const warnDoc = run("doctor");
  assert.equal(warnDoc.status, 0, warnDoc.stderr);
  assert.match(warnDoc.stdout, /갱신 필요/);
  assert.match(warnDoc.stdout, /--force/);
});
