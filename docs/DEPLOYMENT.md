# Skillbrew Deployment & Operations Guide

## 1. Web App (Cloudflare Workers + D1)

The web application (`apps/web`) runs on Cloudflare Workers via `@opennextjs/cloudflare` with D1 (`DB` binding in `apps/web/wrangler.jsonc`).

### D1 Migrations

Apply schema migrations (including `apps/web/migrations/0002_catalog.sql` and `apps/web/migrations/0003_followup.sql`) before deploying:

```sh
# Local D1 (for isolated verification / preview)
pnpm --filter @skillbrew/web exec wrangler d1 migrations apply skillbrew-db --local

# Remote D1 (production)
pnpm --filter @skillbrew/web exec wrangler d1 migrations apply skillbrew-db --remote
```

`0002_catalog.sql` seeds the pre-existing verified administrator account (`joonhoseong`) in `catalog_admins` and creates the content-addressed catalog tables (`catalog_objects`, `catalog_drafts`, `catalog_versions`, `catalog_channels`, `catalog_publications`, `catalog_blocks`, `catalog_events`, `catalog_exclusions`, `catalog_guard`).

`0003_followup.sql` adds user favorites (`user_favorites`), private/team collections (`user_collections`, `collection_items`), team-private registries (`teams`, `team_members`, `team_packages`), and opt-in telemetry (`telemetry_prefs`, `telemetry_events` — disabled by default).

### Secrets & Environment

- Configure session/encryption secrets on the Cloudflare Worker (`wrangler secret put ...`) before production use.
- Never commit `.env` or secret values to the repository.

### Build & Deploy

```sh
# Verify local OpenNext Cloudflare bundle without deploying
pnpm --filter @skillbrew/web build:cf

# Deploy to Cloudflare Workers (production)
pnpm --filter @skillbrew/web deploy:cf
```

---

## 2. CLI & Meta-Skill Packaging (`@skillbrew/cli`)

Building `@skillbrew/cli` bundles all runtime artifacts into `packages/cli/dist/`:

```sh
pnpm --filter @skillbrew/cli build
```

Generated artifacts in `packages/cli/dist/`:
- `index.js` — CLI entrypoint
- `registry.json` — Bundled registry snapshot
- `SKILL.md` — Bundled meta-skill
- `ui.html` — Bundled local web management UI

Because these artifacts are bundled inside `dist/`, installations work offline and do not require any local ECC checkout.

---

## 3. Legacy CLI (`<= 0.2.1`) Compatibility & `--force` Restriction

- Legacy CLI versions (`<= 0.2.1`) do **not** enforce v2 ownership records, user-modification detection, or plan-digest guards.
- **Do not** run `0.2.1` with `--force` against a workspace managed by `>= 0.3.0`.
- Upgrade to `@skillbrew/cli >= 0.3.0` before migrating or using `--force` to replace modified files.

---

## 4. Hook & MCP Security Boundaries

- Executable hooks and MCP configurations are **never** automatically installed or executed during `init`, `add`, `update`, `upgrade`, or catalog sync.
- Applying any plan that writes risky files, hooks, or MCP entries requires explicit user approval and `--trust <planId>` pinned to the exact reviewed plan digest.
- Unrecognized or tampered plans, stale file hashes, symlinks, and path-traversal attempts are rejected before any file is written.

---

## 5. Recovery & Rollback

- **CLI transactions**: Incomplete or failed multi-target writes leave a transaction journal that can be recovered without losing prior user files.
- **Local Web UI (`skillbrew ui`)**: Preview exact changed paths before applying or rolling back; unauthorized origins, unapproved directories, and unconfirmed recovery plans are rejected.
- **Web Catalog Channels**: Published versions are immutable. If a release is faulty, withdraw/stop it on the affected channel (`stable` or `beta`) and re-publish or promote a known-good version.

---

## 6. Measured Performance & Footprint (`scripts/benchmark.mts`)

Measured locally via `node --experimental-strip-types scripts/benchmark.mts` over 2,328 registry skills:
- **Search latency** (40 samples): mean `1.226 ms`, p50 `1.182 ms`, p95 `1.922 ms`
- **CLI bundle artifacts**:
  - `packages/cli/dist/index.js`: `685,694 B` (`148,567 B` gzip)
  - `packages/cli/dist/registry.json`: `4,980,770 B` (`1,356,097 B` gzip)
  - `packages/cli/dist/SKILL.md`: `5,736 B` (`2,644 B` gzip)
  - `packages/cli/dist/ui.html`: `10,779 B` (`4,362 B` gzip)
- **Context footprint**:
  - `packages/meta-skill/SKILL.md`: `3,122 chars` (~781 tokens)
  - `packages/registry/src/starter.ts`: `1,900 chars` (~475 tokens)

## 로컬 카탈로그 동기화

Mac에서 매일 13시에 `scripts/local-catalog-sync.sh`를 cron으로 실행한다. Mac이 켜져 있고 GitHub 및 번역 서버에 연결되어 있어야 한다. Tailscale 내부 주소는 Mac에서 해당 네트워크에 먼저 연결한다. macOS가 Desktop 접근을 차단하면 cron 로그에 권한 오류가 남는다.

- Node.js 22.12 이상과 설치된 워크스페이스 의존성, 인증된 Git 원격 저장소가 필요하다.
- Git에서 제외된 루트 `.env`에 `GITHUB_TOKEN`, `TRANSLATION_URL`, `TRANSLATION_MODEL`을 설정한다. `TRANSLATION_API_KEY` 또는 `TRANSLATION_ENV_FILE`을 사용한다. 외부 파일은 `OPENAI_BASE_URL`이 번역 주소와 일치할 때만 `OPENAI_API_KEY`를 읽는다.
- `bash scripts/local-catalog-sync.sh --check`로 LLM 응답과 원격 기준점, 임시 작업 폴더, 레지스트리를 확인한다. 테스트는 번역 요청 한 건을 사용한다.
- 실제 실행은 원격 main과 일치하는 로컬 main에서 별도 작업 폴더로 원문 수집, 중복 정리, 검증, 번역을 진행한다. 영어와 한국어를 우선하고 일본어와 중국어도 처리한다. 결과만 커밋해 main에 푸시한다. 일부 미번역은 다음 실행에서 재시도한다.
- 로그는 `~/Library/Logs/skillbrew-sync.log`에 기록한다. 중단된 작업은 `git worktree list`에서 확인한다. 네트워크 실패나 충돌 시 미반영 변경을 검토한다.
- GitHub Actions는 main 푸시 시 빌드 검증과 웹 배포를 진행한다. CLI 배포는 `cli-v*` 태그 푸시로 실행한다.
