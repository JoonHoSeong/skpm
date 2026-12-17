import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const cli = new URL("../dist/index.js", import.meta.url).href;
const registry = new URL("../../registry/", import.meta.url).href;

test("remote-only package validates before writing and reuses cached files", t => {
  const cwd = mkdtempSync(join(tmpdir(), "skillbrew-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const path = "skills/commit-crafter/SKILL.md";
  const dest = join(cwd, ".claude", path);
  const run = (mode, ...args) => spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { readFileSync } from "node:fs";
    globalThis.fetch = async url => {
      const rel = new URL(url).pathname.split("/packages/registry/")[1];
      if (process.env.MODE === "offline") throw Error("unexpected network");
      if (rel === "registry.json") return new Response(readFileSync(new URL(rel, process.env.REGISTRY)));
      if (rel !== process.env.FILE) throw Error("unexpected file");
      return new Response(process.env.MODE === "bad" ? "altered" : readFileSync(new URL(rel, process.env.REGISTRY)));
    };
    await import(process.env.CLI);
  `, "cli", ...args], {
    cwd, encoding: "utf8",
    env: { ...process.env, HOME: cwd, MODE: mode, CLI: cli, REGISTRY: registry, FILE: path },
  });
  const bad = run("bad", "add", "commit-crafter");
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /해시 불일치/);
  assert.equal(existsSync(dest), false);
  assert.equal(existsSync(join(cwd, ".skpm.json")), false);
  for (const mode of ["online", "offline"]) {
    const result = run(mode, "add", "commit-crafter");
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readFileSync(dest), readFileSync(new URL(path, registry)));
    assert.equal(run("offline", "remove", "commit-crafter").status, 0);
    assert.equal(existsSync(dest), false);
  }
  assert.equal(run("offline", "add", "commit-crafter", "--target", "hermes").status, 1);
  for (const [target, dir, ...scope] of [
    ["antigravity", ".agents"], ["agy", ".gemini/config", "--global"],
    ["gemini", ".gemini"], ["copilot", ".github"], ["copilot", ".copilot", "--global"],
    ["opencode", ".opencode"], ["opencode", ".config/opencode", "--global"],
    ["cline", ".cline"], ["roo", ".roo"],
    ["kiro-cli", ".kiro"], ["pi", ".pi"], ["pi", ".pi/agent", "--global"],
    ["hermes", ".hermes", "--global"],
  ]) {
    const result = run("offline", "add", "commit-crafter", "--target", target, ...scope);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readFileSync(join(cwd, dir, path)), readFileSync(new URL(path, registry)));
    assert.equal(run("offline", "remove", "commit-crafter", ...scope).status, 0);
    assert.ok(!existsSync(join(cwd, dir, path)));
  }
});
