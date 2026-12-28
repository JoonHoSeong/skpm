import { build } from "esbuild";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(pkgRoot, "dist");

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

await build({
  entryPoints: [join(pkgRoot, "src/index.ts")],
  bundle: true,
  minify: true,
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
  sourcemap: false,
});

copyFileSync(join(pkgRoot, "ui/index.html"), join(dist, "ui.html"));
copyFileSync(join(pkgRoot, "../meta-skill/SKILL.md"), join(dist, "SKILL.md"));
writeFileSync(
  join(dist, "registry.json.gz"),
  gzipSync(readFileSync(join(pkgRoot, "../registry/registry.json")), { level: 9 }),
);
const catalogSrc = join(pkgRoot, "../registry/catalog.json");
if (existsSync(catalogSrc)) {
  writeFileSync(
    join(dist, "catalog.json.gz"),
    gzipSync(readFileSync(catalogSrc), { level: 9 }),
  );
}
