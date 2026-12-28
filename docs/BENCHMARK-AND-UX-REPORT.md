# Skillbrew v0.3.12 — 6-Axis Online Benchmark & Real-World UX Report

**Measured on**: 2026-12-28  
**Version**: `@skillbrew/cli@0.3.12` / `https://skillbrew.slothprogrammer.cloud`  
**Comparison**: `npx -y skills find` (`find-skills`)  
**Script**: [`packages/cli/test/comprehensive-benchmark.mjs`](../packages/cli/test/comprehensive-benchmark.mjs)

All search comparisons were executed **online vs online** with **no offline cache shortcut** and **English-only natural-language queries** (no Korean advantage, no synonym-dictionary overlap).

---

## 1. Hard Long-Form English Queries (15 Natural-Language Sentences, Online)

| Metric | `skillbrew /api/v3/search?compact=1` | `skillbrew CLI --online --with-route` | `npx -y skills find` |
| --- | ---: | ---: | ---: |
| HTTP / CLI success (`ok`) | **15/15** | **15/15** | 15/15 |
| Returned installable hits (`withHits`) | **15/15 (100%)** | **15/15 (100%)** | 10/15 (67%) |
| Domain-relevant hit in Top 5 (`relevantTop5`) | 14/15 (93%) | **15/15 (100%)** | 12/15 (80%) |
| Total returned results (`returnedResults`) | 75 | 75 | 20 |
| Installable route ratio (`routableRatio`) | — | **75/75 (100%)** | — |
| Median latency | **660 ms** | **1,862 ms** | 2,628 ms |
| P95 latency | **1,942 ms** | **3,493 ms** | 9,786 ms |
| Total output / approx. tokens | 20,739 B (~5,185 tok) | 16,505 B (~4,126 tok) | 3,023 B (~756 tok)* |
| **Per-result output (`bytesPerResult` / `tokensPerResult`)** | 277 B (~69 tok) | **220 B (~55 tok)** | **151 B (~38 tok)** *(no description)* |
| Machine-readable JSON (`jsonParseableRate`) | **15/15 (100%)** | **15/15 (100%)** | 0/15 (0%) |

*\*`find-skills` returned 20 results total (5 of 15 queries had no installable hit) and omits descriptions. Skillbrew `0.3.12` cut compact payload size by **66.4%** on the server (`61,739 B → 20,739 B`) and **50.5%** on the CLI (`33,349 B → 16,505 B`), bringing structured JSON + description + install route down to **~55 tokens per result**.*

---

## 2. Additional Measured Axes

| Axis | Result |
| --- | --- |
| **Multi-type discovery** (`skillbrew discover --online --with-route`, 6 queries) | `ok: 6/6`, `mcpOrAgentDetected: 2/6`, median **1,262 ms**, P95 **1,339 ms** |
| **Zero-search project setup** (`skillbrew auto --project --target codex --dry-run`) | `ok: true`, **2,539 ms**, **10 recommendations** (`skill: 7`, `mcp: 3`), verified `planId` generated |
| **Isolated 6-step lifecycle roundtrip** (`dry-run → add → list → doctor → remove → history`) | **570 ms** total, all steps passed (`listCount: 1`, `historyCount: 2`) |

---

## 3. Installability & Bundle Size (`v0.3.13` vs `find-skills`)

| Usability / Installability Metric | `find-skills` (`skills@1.12.2`) | Skillbrew `v0.3.12` | **Skillbrew `v0.3.13`** |
| --- | ---: | ---: | ---: |
| **npm unpacked size** | 1.13 MB *(online-only)* | 14.77 MB | **3.6 MB (-75.6%, offline catalog included)** |
| **Tarball package size** | — | — | **3.3 MB** |
| **Intuitive command aliases** | `find`, `add` | `search`, `add`, `list`, `remove` | **`find`, `install`/`i`, `ls`, `rm`/`uninstall`, `up`** |
| **One-line safe doc-only skill install** | Yes (`-y`, no hash/scan) | No (always 2-step) | **Yes (`--yes`, pinned SHA + hash + scan clean only)** |
| **Risky / executable / MCP gating** | None | `--dry-run` → `--trust <planId>` | **`--dry-run` → `--trust <planId>` (unchanged)** |
| **Zero-search project auto setup** | No | `skillbrew auto --dry-run` | **`skillbrew auto --dry-run`** |

---

## 4. Supply-Chain & Runtime Security Comparison

| Security Layer | `find-skills` (`skills`) | Skillbrew `v0.3.12` |
| --- | --- | --- |
| **Upstream version pinning** | Mutable branch (`main`) | **40/64-hex Commit SHA pinning** (**1,436 items / 23 sources**: 924 skills, 90 MCPs) |
| **Integrity verification** | None | **Per-file SHA-256** + package digest + normalized MCP hash + `Mutable release` rejection |
| **Malicious / prompt-injection scan** | None | [`security.ts`](../packages/registry/src/security.ts) + [`security-extended.ts`](../packages/registry/src/security-extended.ts): credential exfil, reverse shell, `curl\|sh`, hidden Unicode/HTML instructions, jailbreak prompts, obfuscation entropy (30+ unit tests passing) |
| **Permission & trust gating** | Installs immediately | `--dry-run` preview → **`--expected <planId>` + `--trust <planId>`** bound to exact digest |
| **Publishing pipeline safeguards** | None | [`publish-plan.ts`](../packages/registry/src/publish-plan.ts) allowlist-only upload + [`release-pipeline.ts`](../packages/registry/src/release-pipeline.ts) promotion gates & `lastKnownGoodStable` rollback + `/api/v3/report` + daily [`security-scan.yml`](../.github/workflows/security-scan.yml) |
| **Local rollback & recovery** | None | Atomic transaction journal + **`skillbrew rollback <tx-id>`** |

---

## 4. Real-World UX Comparison

### `find-skills` workflow
1. Manually read project files (`package.json`, `wrangler.jsonc`, `Dockerfile`, ...).
2. Run a separate `npx skills find <keyword>` per stack item (5+ roundtrips).
3. Parse unstructured text output; 5/15 long-form English prompts return no installable hit.
4. No unified MCP discovery, no plan digest verification, no transaction rollback.

### `skillbrew auto` workflow (single command, zero search queries)

```text
$ skillbrew auto --project --target codex --dry-run
Skillbrew auto (stable, project) -> targets: codex
상태: 미리보기 (--apply로 적용)
추천 후보: 10개 | 신규 설치 대상: 10개 | 안정 업그레이드 대상: 0개

신규 설치 후보:
  - [skill] anthropics-skills:skill:frontend-design (github, v1.0.1) — React (package.json)
  - [mcp] claude-code-best-practice:mcp:playwright (github, v1.0.0) — Playwright (package.json)
  - [mcp] claude-plugins-official:mcp:playwright (github, v1.0.0) — Playwright (package.json)
  - [mcp] cloudflare-skills:mcp:cloudflare (github, v1.0.0) — Cloudflare (wrangler config)
  - [skill] cloudflare-skills:skill:wrangler (github, v1.0.1) — Cloudflare (wrangler config)
  - [skill] legacy:skill:docker-patterns (legacy, v0.1.0) — Docker (Dockerfile / Compose)
  - [skill] legacy:skill:dockerfile-validator (legacy, v0.1.0) — Docker (Dockerfile / Compose)
  - [skill] legacy:skill:nextjs-developer (legacy, v0.1.0) — Next.js (package.json)
  - [skill] legacy:skill:playwright-expert (legacy, v0.1.0) — Playwright (package.json)
  - [skill] legacy:skill:react-best-practices (legacy, v0.1.0) — React (package.json)

적용 명령: skillbrew auto --project --target codex --apply --expected 1423308bfabbfc404cc4c4b9a9b9e62dd9ec2f28ae7372f31003d3ab9064554b
```

### `skillbrew discover` (unified skills + MCPs)

```text
$ skillbrew discover cloudflare --with-route --limit 5
cloudflare 통합 검색 결과 27개 (1~5번 표시)
1. [mcp] cloudflare 1.0.0 [cloudflare-skills] [github] claude
  Install: cloudflare-skills:mcp:cloudflare
2. [skill] cloudflare-one 1.0.1 [cloudflare-skills] [github] ...
3. [skill] nextjs-on-cloudflare 1.0.1 [cloudflare-skills] [github] ...
4. [mcp] cloudflare-documentation 1.0.0 [skillbrew] [published] ...
5. [skill] cloudflare-app-bootstrap 1.0.1 [cloudflare-skills] [github] ...
```

---

## 5. Reproduce

```sh
pnpm --filter @skillbrew/cli build
node packages/cli/test/comprehensive-benchmark.mjs packages/cli/dist/index.js
```
