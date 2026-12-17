import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { RegistrySchema, type Registry, type Skill } from "@skillbrew/registry";

export const DEFAULT_URL = "https://raw.githubusercontent.com/JoonHoSeong/skpm/main/packages/registry/registry.json";
const home = join(homedir(), ".skpm");
const config = join(home, "config.json");
const cache = join(home, "cache", "v2");
const key = (text: string) => createHash("sha256").update(text).digest("hex");
const indexPath = (url: string) => join(cache, key(url), "registry.json");

// The original curated entries predate contentHash in the public registry.
const curated = new Map([
  ["code-reviewer", "508ec0967023fc6ef2b0c36c77afb479ca027321387a830011d3aa8098ab1441"],
  ["commit-crafter", "1616057e2f64349bf710de1692f9efb0a8709da91aad43980e89c63881cd8c7b"],
  ["ts-strict-guard", "3d41d2f4780324212b39424cd50e6f545c4826b6e12bd12ae5899092e713da70"],
]);

function save(path: string, data: string | Buffer) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + "." + randomUUID();
  writeFileSync(tmp, data, { mode: 0o600 });
  renameSync(tmp, path);
}

function readConfig(): { registryUrl?: string } {
  try { return JSON.parse(readFileSync(config, "utf8")); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw e;
  }
}

async function request(url: string) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new Error("인증 정보가 없는 HTTPS 레지스트리 주소를 사용하세요.");
  }
  const response = await fetch(parsed, { signal: AbortSignal.timeout(30000), redirect: "error" });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${parsed.pathname}`);
  return response;
}

export async function refresh(url = readConfig().registryUrl ?? DEFAULT_URL) {
  const registry = RegistrySchema.parse(await (await request(url)).json());
  save(indexPath(url), JSON.stringify(registry));
  return registry;
}

export function selectRegistry(url: string) {
  save(config, JSON.stringify({ ...readConfig(), registryUrl: url }, null, 2));
}

export function cachedRegistryInfo(): {
  url: string;
  cached: boolean;
  updatedAt?: string;
  skillCount?: number;
} {
  const url = readConfig().registryUrl ?? DEFAULT_URL;
  try {
    const registry = RegistrySchema.parse(JSON.parse(readFileSync(indexPath(url), "utf8")));
    return { url, cached: true, updatedAt: registry.updatedAt, skillCount: registry.skills.length };
  } catch {
    return { url, cached: false };
  }
}

export async function activeRegistry() {
  const url = readConfig().registryUrl ?? DEFAULT_URL;
  let registry: Registry;
  try {
    registry = RegistrySchema.parse(JSON.parse(readFileSync(indexPath(url), "utf8")));
  } catch {
    registry = await refresh(url);
  }
  return { registry, url };
}

function matches(files: Map<string, Buffer>, expected: string) {
  const hash = createHash("sha256");
  for (const rel of [...files.keys()].sort((a, b) => a.localeCompare(b, "en"))) {
    hash.update(rel + "\0").update(files.get(rel)!).update("\0");
  }
  return hash.digest("hex").slice(0, expected.length) === expected;
}

export async function getSkillFiles(url: string, skill: Skill) {
  const expected = skill.contentHash ?? (url === DEFAULT_URL ? curated.get(skill.id) : undefined);
  if (!expected || !/^(?:[a-f0-9]{16}|[a-f0-9]{64})$/.test(expected)) {
    throw new Error(`${skill.id}: 유효한 contentHash가 없습니다.`);
  }
  const dir = join(cache, key(url), skill.id, expected);
  const files = new Map<string, Buffer>();
  for (const rel of skill.files) {
    if (rel.split("/").some(p => !p || p === "." || p === ".." || /[\\:\x00]/.test(p))) {
      throw new Error(`잘못된 파일 경로: ${rel}`);
    }
    try { files.set(rel, readFileSync(join(dir, key(rel)))); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
  }
  if (files.size === skill.files.length && matches(files, expected)) return files;

  files.clear();
  for (const rel of skill.files) {
    const path = rel.split("/").map(encodeURIComponent).join("/");
    const source = new URL(`skills/${skill.id}/${path}`, url);
    files.set(rel, Buffer.from(await (await request(source.href)).arrayBuffer()));
  }
  if (!matches(files, expected)) {
    throw new Error(`${skill.id}: 파일 해시 불일치. skillbrew update 후 다시 시도하세요.`);
  }
  for (const [rel, data] of files) save(join(dir, key(rel)), data);
  return files;
}
