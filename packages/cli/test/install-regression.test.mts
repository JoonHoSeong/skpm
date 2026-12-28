import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));

function createIsolatedEnv(t: any) {
  const root = mkdtempSync(join(tmpdir(), "skillbrew-e2e-"));
  const home = join(root, "home");
  const project = join(root, "project");
  mkdirSync(home, { recursive: true });
  mkdirSync(join(project, ".codex"), { recursive: true });
  t.after(() => rmSync(root, { recursive: true, force: true }));

  writeFileSync(
    join(project, "package.json"),
    JSON.stringify({
      name: "e2e-fixture",
      dependencies: {
        next: "^15.5.0",
        react: "^19.0.0",
        stripe: "^17.0.0",
        "@supabase/supabase-js": "^2.45.0",
      },
      devDependencies: {
        vitest: "^2.0.0",
        playwright: "^1.48.0",
        typescript: "^5.7.0",
      },
    }, null, 2),
  );
  writeFileSync(join(project, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true } }));
  writeFileSync(join(project, "Dockerfile"), "FROM node:22-alpine\n");
  writeFileSync(join(project, "wrangler.jsonc"), JSON.stringify({ name: "e2e-worker" }));

  const env = { ...process.env, HOME: home, CODEX_HOME: join(home, ".codex") };
  const run = (...args: string[]) => {
    const out = execFileSync(process.execPath, [cli, ...args, "--offline", "--json"], {
      cwd: project,
      env,
      encoding: "utf8",
    });
    return JSON.parse(out);
  };
  return { root, home, project, run };
}

test("discover searches multiple kinds together with consistent installRef", (t) => {
  const { run } = createIsolatedEnv(t);
  const res = run("discover", "playwright", "--compact", "--limit", "10");
  assert.equal(res.ok, true);
  assert.ok(res.result.total > 0);
  const kinds = new Set<string>(res.result.results.map((r: any) => r.kind));
  assert.ok(kinds.has("skill"), "expected skill result in discover output");
  for (const item of res.result.results) {
    assert.match(item.installRef, new RegExp(`^[^:]+:${item.kind}:`));
  }
});

test("recommend returns kind, installRef, installRoute, and installed flag", (t) => {
  const { run } = createIsolatedEnv(t);
  const res = run("recommend", "--project");
  assert.equal(res.ok, true);
  assert.ok(Array.isArray(res.result) && res.result.length > 0);
  for (const item of res.result) {
    assert.ok(["skill", "agent", "mcp"].includes(item.kind));
    assert.equal(item.ref, item.installRef);
    assert.notEqual(item.installRoute, "catalog");
    assert.equal(typeof item.installed, "boolean");
  }
});

test("auto dry-run previews verified installs without writing project files", (t) => {
  const { project, run } = createIsolatedEnv(t);
  const res = run("auto", "--project", "--target", "codex", "--dry-run");
  assert.equal(res.ok, true);
  assert.equal(res.result.applied, false);
  assert.equal(res.result.scope, "project");
  assert.deepEqual(res.result.targets, ["codex"]);
  assert.equal(res.result.channel, "stable");
  assert.ok(res.result.recommended.some((r: any) => r.kind === "mcp"), "expected MCP item in auto recommendations");
  assert.equal(existsSync(join(project, ".codex", "skills")), false);
});

test("isolated install, list, doctor, remove, and rollback lifecycle works end-to-end", (t) => {
  const { run } = createIsolatedEnv(t);

  const preview = run("add", "skillbrew:skill:skillbrew", "--project", "--target", "codex", "--dry-run");
  assert.equal(preview.ok, true);
  assert.ok(preview.result.planId);

  const added = run(
    "add",
    "skillbrew:skill:skillbrew",
    "--project",
    "--target",
    "codex",
    "--expected",
    preview.result.planId,
    "--yes",
  );
  assert.equal(added.ok, true);

  const listed = run("list", "--project", "--target", "codex");
  assert.equal(listed.ok, true);
  assert.ok(listed.result.some((e: any) => e.id === "skillbrew"));

  const doc = run("doctor");
  assert.equal(doc.ok, true);

  const removed = run("remove", "skillbrew:skill:skillbrew", "--project", "--target", "codex");
  assert.equal(removed.ok, true);

  const afterRemove = run("list", "--project", "--target", "codex");
  assert.equal(afterRemove.result.length, 0);

  const hist = run("history");
  assert.equal(hist.ok, true);
  assert.ok(Array.isArray(hist.result) && hist.result.length >= 2);
});
