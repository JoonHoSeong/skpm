import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { performance } from "node:perf_hooks";

const registryPath = new URL("../packages/registry/registry.json", import.meta.url);
const registry = JSON.parse(readFileSync(registryPath, "utf8")) as {
  skills: Array<{ id: string; name: string; description: string; tags: string[] }>;
};

const queries = ["security", "terraform", "django", "review", "docker", "testing", "commit", "kubernetes"];
const latenciesMs: number[] = [];

for (let round = 0; round < 5; round++) {
  for (const q of queries) {
    const start = performance.now();
    const term = q.toLowerCase();
    registry.skills.filter(
      (s) =>
        s.id.toLowerCase().includes(term) ||
        s.name.toLowerCase().includes(term) ||
        s.description.toLowerCase().includes(term) ||
        s.tags.some((t) => t.toLowerCase().includes(term))
    );
    latenciesMs.push(performance.now() - start);
  }
}

latenciesMs.sort((a, b) => a - b);
const meanMs = latenciesMs.reduce((a, b) => a + b, 0) / latenciesMs.length;
const p50Ms = latenciesMs[Math.floor(latenciesMs.length * 0.5)];
const p95Ms = latenciesMs[Math.floor(latenciesMs.length * 0.95)];

const artifacts = [
  "packages/cli/dist/index.js",
  "packages/cli/dist/registry.json",
  "packages/cli/dist/SKILL.md",
  "packages/cli/dist/ui.html",
];

const sizes = artifacts.map((rel) => {
  const buf = readFileSync(new URL("../" + rel, import.meta.url));
  return {
    file: rel,
    rawBytes: buf.byteLength,
    gzipBytes: gzipSync(buf).byteLength,
  };
});

const metaSkillText = readFileSync(new URL("../packages/meta-skill/SKILL.md", import.meta.url), "utf8");
const starterAgentText = readFileSync(new URL("../packages/registry/src/starter.ts", import.meta.url), "utf8");

console.log(
  JSON.stringify(
    {
      skillCount: registry.skills.length,
      searchLatencyMs: {
        samples: latenciesMs.length,
        mean: Number(meanMs.toFixed(3)),
        p50: Number(p50Ms.toFixed(3)),
        p95: Number(p95Ms.toFixed(3)),
      },
      artifacts: sizes,
      contextFootprint: {
        metaSkillChars: metaSkillText.length,
        metaSkillApproxTokens: Math.ceil(metaSkillText.length / 4),
        starterDefsChars: starterAgentText.length,
        starterDefsApproxTokens: Math.ceil(starterAgentText.length / 4),
      },
    },
    null,
    2
  )
);
