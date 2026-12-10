/**
 * skpm CLI 빌드 스크립트
 * 1. esbuild로 src/index.ts → dist/index.js 단일 번들 (@skpm/registry, registry.json 포함)
 * 2. 스킬 파일들을 dist/skills 로 복사 (npx 실행 시 파일 복사 원본 확보)
 */
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(pkgRoot, "dist");

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

await build({
  entryPoints: [join(pkgRoot, "src/index.ts")],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  outfile: join(dist, "index.js"),
  banner: {
    js:
      "#!/usr/bin/env node\n" +
      "// CJS 의존성(commander 등)이 ESM 번들 안에서 require 할 수 있도록 shim\n" +
      "import { createRequire as __createRequire } from 'node:module';\n" +
      "const require = __createRequire(import.meta.url);",
  },
  external: ["node:*"],
  sourcemap: true,
});

// 스킬 원본 파일 + 레지스트리 복사 (런타임에 이 디렉터리에서 읽음)
cpSync(join(pkgRoot, "../registry/skills"), join(dist, "skills"), {
  recursive: true,
});
cpSync(join(pkgRoot, "../registry/registry.json"), join(dist, "registry.json"));

console.log("✓ built dist/index.js + dist/skills/ + dist/registry.json");
