import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
      if (rel === "registry.json") {
        const reg = JSON.parse(readFileSync(new URL(rel, process.env.REGISTRY)));
        if(process.env.MODE==="older")reg.skills.find(s=>s.id==="commit-crafter").version="0.0.1";
        return Response.json(reg);
      }
      if (rel !== process.env.FILE) throw Error("unexpected file");
      return new Response(process.env.MODE === "bad" ? "altered" : readFileSync(new URL(rel, process.env.REGISTRY)));
    };
    await import(process.env.CLI);
  `, "cli", ...args], {
    cwd, encoding: "utf8",
    env: { ...process.env, HOME: cwd, USERPROFILE: cwd, SKILLBREW_NO_HOSTED: "1", MODE: mode, CLI: cli, REGISTRY: registry, FILE: path },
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

  // search: 10개 페이지네이션, 다중 키워드, --lang 별 사용자 언어+EN 병기
  const page1 = run("offline", "search", "react", "--lang", "ko");
  assert.equal(page1.status, 0, page1.stderr);
  assert.match(page1.stdout, /1~10번 표시/);
  assert.match(page1.stdout, /KO /);
  assert.match(page1.stdout, /EN /);
  assert.match(page1.stdout, /--page 2/);

  const pageJa = run("offline", "search", "react", "--lang", "ja");
  assert.equal(pageJa.status, 0, pageJa.stderr);
  assert.match(pageJa.stdout, /JA /);
  assert.match(pageJa.stdout, /EN /);

  const pageZh = run("offline", "search", "react", "--lang", "zh");
  assert.equal(pageZh.status, 0, pageZh.stderr);
  assert.match(pageZh.stdout, /ZH /);
  assert.match(pageZh.stdout, /EN /);

  const pageEn = run("offline", "search", "react", "--lang", "en");
  assert.equal(pageEn.status, 0, pageEn.stderr);
  assert.match(pageEn.stdout, /EN /);
  assert.doesNotMatch(pageEn.stdout, /\s+(KO|JA|ZH) /);

  const page2 = run("offline", "search", "react", "--page", "2");
  assert.equal(page2.status, 0, page2.stderr);
  assert.match(page2.stdout, /11\./);

  const allRes = run("offline", "search", "react", "--all");
  assert.equal(allRes.status, 0, allRes.stderr);
  assert.doesNotMatch(allRes.stdout, /--page 2/);

  const multi = run("offline", "search", "git", "commit");
  assert.equal(multi.status, 0, multi.stderr);
  assert.match(multi.stdout, /commit-crafter/);

  // info: 사용자 언어+EN 설명 및 Portable 호환 에이전트 표시
  const info = run("offline", "info", "commit-crafter", "--lang", "ja");
  assert.equal(info.status, 0, info.stderr);
  assert.match(info.stdout, /JA /);
  assert.match(info.stdout, /EN /);
  assert.match(info.stdout, /Portable .*antigravity/);

  // add: 쉼표 다중 타깃 설치 및 제거
  const multiAdd = run("offline", "add", "commit-crafter", "--target", "claude,antigravity");
  assert.equal(multiAdd.status, 0, multiAdd.stderr);
  assert.ok(existsSync(join(cwd, ".claude", path)));
  assert.ok(existsSync(join(cwd, ".agents", path)));
  assert.equal(run("offline", "remove", "commit-crafter").status, 0);
  assert.ok(!existsSync(join(cwd, ".claude", path)));
  assert.ok(!existsSync(join(cwd, ".agents", path)));

  // add: ID 오타 시 유사 후보 제안
  const typo = run("offline", "add", "commit-craftre");
  assert.equal(typo.status, 1);
  assert.match(typo.stderr, /commit-crafter/);

  // upgrade --check 및 upgrade
  assert.equal(run("older","update","--legacy-only").status,0);
  assert.equal(run("offline", "add", "commit-crafter", "--target", "claude").status, 0);
  const logPath = join(cwd, ".skpm.json");
  assert.equal(run("online","update","--legacy-only").status,0);

  const checkOut = run("offline", "upgrade", "--check");
  assert.equal(checkOut.status, 0, checkOut.stderr);
  assert.match(checkOut.stdout, /0\.0\.1 → 1\.0\.0/);
  assert.equal(JSON.parse(readFileSync(logPath, "utf8")).skills[0].version, "0.0.1");

  const upOut = run("offline", "upgrade");
  assert.equal(upOut.status, 0, upOut.stderr);
  assert.match(upOut.stdout, /0\.0\.1 → 1\.0\.0/);
  assert.equal(JSON.parse(readFileSync(logPath, "utf8")).skills[0].version, "1.0.0");
  assert.equal(run("offline", "remove", "commit-crafter").status, 0);
});

test("add auto-detects project agent when --target is omitted", t => {
  const cwd = mkdtempSync(join(tmpdir(), "skillbrew-auto-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, ".gemini", "config"), { recursive: true });
  const path = "skills/commit-crafter/SKILL.md";
  const res = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { readFileSync } from "node:fs";
    globalThis.fetch = async url => {
      const rel = new URL(url).pathname.split("/packages/registry/")[1];
      if (rel === "registry.json" || rel === process.env.FILE) {
        return new Response(readFileSync(new URL(rel, process.env.REGISTRY)));
      }
      throw Error("unexpected url: " + url);
    };
    await import(process.env.CLI);
  `, "cli", "add", "commit-crafter"], {
    cwd, encoding: "utf8",
    env: { ...process.env, HOME: cwd, USERPROFILE: cwd, SKILLBREW_NO_HOSTED: "1", CLI: cli, REGISTRY: registry, FILE: path },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /자동 감지된 타깃: antigravity/);
  assert.ok(existsSync(join(cwd, ".agents", path)));
  assert.equal(existsSync(join(cwd, ".claude", path)), false);
});
