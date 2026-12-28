# Skillbrew

[English](#english) · [한국어](#한국어)

---

## English

Skillbrew is a package manager for AI coding agent skills. Search across 2,300+ community and official skills, inspect source repositories and files before installing, and install into your project or home directory. Both the CLI and the web app share the same [skill registry](packages/registry/registry.json).

### Quick Start (npm)

Node.js 20+ is required.

```sh
npx @skillbrew/cli auto --dry-run
npx @skillbrew/cli find terraform
npx @skillbrew/cli install hashicorp-agent-skills:skill:terraform-test --project --target codex -y
npx @skillbrew/cli ls
```

To install the CLI globally:

```sh
npm install -g @skillbrew/cli
skillbrew --version
```

### Local Development

With Node.js 20+ and pnpm 9.15.0:

```sh
pnpm install --frozen-lockfile
pnpm --filter @skillbrew/cli build
node packages/cli/dist/index.js search terraform
node packages/cli/dist/index.js info terraform-engineer
```

### Commands

| Command | Description |
| --- | --- |
| `auto [--project\|--global] [--target <targets>] [--dry-run\|--apply]` | Detect project stack & host, preview or apply verified skills + MCPs and stable upgrades without searching |
| `discover <keywords...> [--kinds <list>] [--with-route] [--compact] [--limit N]` | Unified search across `skill`, `agent`, `mcp`, `rule`, `command`, and `hook` with install route filtering |
| `search` / `find <keywords...> [--page N] [--limit N] [--all] [--lang en\|ko\|ja\|zh]` | Relevance-ranked search (10 per page by default), multi-word queries, bilingual output (`user language + EN`) |
| `info <id> [--lang en\|ko\|ja\|zh]` | Preview source repo, supported/portable targets, and target install paths |
| `add` / `install` / `i <id...> [--target <targets>] [--global] [--dir <path>] [--yes] [--force]` | Install one or more skills. Safe pinned doc-only skills support 1-line `--yes` install; risky/MCP/Hook items require `--dry-run` → `--trust <planId>` |
| `list` / `ls` | List skills installed in the current project and home directory |
| `remove` / `uninstall` / `rm <id...> [--global]` | Remove installed skills from the selected scope |
| `update [--url <registry.json URL>]` | Refresh cached remote registry metadata (existing installed files are untouched) |
| `upgrade` / `up [id...] [--check] [--global]` | Check or update installed skills to the latest registry version |
| `doctor` | Diagnose detected agents, meta-skill status, installed counts, and registry cache |

Add `--global` to `add`, `remove`, or `upgrade` to manage home-directory installations.

Supported targets: `claude`, `cursor`, `windsurf`, `codex`, `antigravity` (`agy`), `gemini` (`gemini-cli`), `copilot`, `opencode`, `cline`, `roo`, `kiro` (`kiro-cli`), `pi`, `hermes`, `harness`, `custom` (`--dir <path>`).

### Using Skillbrew Inside AI Agents (`skillbrew init`)

Run `skillbrew init` in your project root to register the Skillbrew meta-skill:

```sh
skillbrew init
skillbrew init --target antigravity   # or agy
skillbrew init --target codex
skillbrew init --target claude
skillbrew init --target cursor
skillbrew init --target windsurf
skillbrew init --target gemini        # or gemini-cli
skillbrew init --target copilot
skillbrew init --target opencode
skillbrew init --target cline
skillbrew init --target roo
skillbrew init --target kiro-cli
skillbrew init --target pi
skillbrew init --target hermes --global
skillbrew init --all
skillbrew init --all --global
skillbrew init --force                # overwrite existing meta-skill with latest template
```

`skillbrew init` auto-detects agent configs in the project (falling back to the home directory if none are found). `--all` registers all 12 project-scoped agents, and `--all --global` registers all 13 global agents including Hermes Agent.

| Agent | Registration Path |
| --- | --- |
| Codex | `.agents/skills/skillbrew/SKILL.md` |
| Claude Code | `.claude/skills/skillbrew/SKILL.md` |
| Cursor | `.cursor/skills/skillbrew/SKILL.md` |
| Windsurf | `.windsurf/skills/skillbrew/SKILL.md` or global `~/.codeium/windsurf/skills/skillbrew/SKILL.md` |
| Antigravity | `.agents/skills/skillbrew/SKILL.md` or global `~/.gemini/config/skills/skillbrew/SKILL.md` |
| Gemini CLI | `.gemini/skills/skillbrew/SKILL.md` |
| GitHub Copilot | `.github/skills/skillbrew/SKILL.md` or global `~/.copilot/skills/skillbrew/SKILL.md` |
| OpenCode | `.opencode/skills/skillbrew/SKILL.md` or global `~/.config/opencode/skills/skillbrew/SKILL.md` |
| Cline | `.cline/skills/skillbrew/SKILL.md` |
| Roo Code | `.roo/skills/skillbrew/SKILL.md` |
| Kiro CLI | `.kiro/skills/skillbrew/SKILL.md` |
| Pi | `.pi/skills/skillbrew/SKILL.md` or global `~/.pi/agent/skills/skillbrew/SKILL.md` |
| Hermes Agent | `~/.hermes/skills/skillbrew/SKILL.md` (global only) |

Any target with `SKILL.md` at the skill root (`antigravity`, `gemini`, `copilot`, `opencode`, `cline`, `roo`, `kiro`, `pi`, `hermes`) can install portable skills without `--force`.

### Benchmarks & Real-World UX (v0.3.12)

Measured online-to-online on **15 hard long-form English natural-language queries** (no offline cache, no Korean advantage, no synonym overlap). Full details and real CLI outputs are in [docs/BENCHMARK-AND-UX-REPORT.md](docs/BENCHMARK-AND-UX-REPORT.md).

| Metric (15 Hard Long-Form English Queries, Online) | `skillbrew /api/v3/search?compact=1` | `skillbrew CLI --online --with-route` | `npx -y skills find` |
| --- | ---: | ---: | ---: |
| Success (`ok`) | **15/15** | **15/15** | 15/15 |
| Installable hits (`withHits`) | **15/15 (100%)** | **15/15 (100%)** | 10/15 (67%) |
| Domain-relevant hit in Top 5 (`relevantTop5`) | 14/15 (93%) | **15/15 (100%)** | 12/15 (80%) |
| Returned results (`returnedResults`) | 75 | 75 | 20 |
| Installable route ratio | — | **75/75 (100%)** | — |
| Median latency | **660 ms** | **1,862 ms** | 2,628 ms |
| P95 latency | **1,942 ms** | **3,493 ms** | 9,786 ms |
| Per-result size (`bytes` / `tokens`) | 277 B (~69 tok) | **220 B (~55 tok)** | 151 B (~38 tok, no description) |
| JSON parseable rate | **15/15 (100%)** | **15/15 (100%)** | 0/15 (0%) |

- **Zero-search project setup (`skillbrew auto --project --target codex --dry-run`)**: **2,539 ms**, 10 verified recommendations (**7 skills + 3 MCPs**) and a verified `planId` in one command.
- **Isolated 6-step lifecycle** (`dry-run → add → list → doctor → remove → history`): **570 ms** end-to-end.
- **Reproduce**: `node packages/cli/test/comprehensive-benchmark.mjs packages/cli/dist/index.js`

- **Bundle size & installability (`v0.3.13`)**: gzip + minify cut unpacked npm size by **75.6%** (`14.77 MB → 3.6 MB`, **3.3 MB** packed tarball, full offline catalog included), added `find`/`install`/`i`/`ls`/`rm`/`up` aliases, and enabled 1-line `--yes` install for clean pinned doc-only skills (risky/MCP/Hook items still enforce `--dry-run` → `--trust <planId>`).

### Security & Supply-Chain Protection

| Security Layer | `find-skills` | Skillbrew `v0.3.12` |
| --- | --- | --- |
| **Source pinning** | Mutable branch | **40/64-hex commit SHA pinning** (1,436 items / 23 sources) |
| **Integrity check** | None | Per-file **SHA-256**, package digest, normalized MCP hash, `Mutable release` block |
| **Static & zero-day scan** | None | Credential exfil, reverse shell, `curl\|sh`, hidden Unicode/HTML prompt injection, entropy obfuscation (`security.ts`, `security-extended.ts`) |
| **Execution & trust approval** | Immediate install | `--dry-run` → digest-bound **`--expected <planId>` + `--trust <planId>`** |
| **Release & rollback safety** | None | Allowlist-only uploads (`publish-plan.ts`), promotion gates & `lastKnownGoodStable` rollback (`release-pipeline.ts`), `/api/v3/report`, daily [`security-scan.yml`](.github/workflows/security-scan.yml) |
| **Local recovery** | None | Atomic transaction journal + **`skillbrew rollback <tx-id>`** |

### Development & Verification

```sh
pnpm dev:web
pnpm --filter @skillbrew/registry test
pnpm -r typecheck
pnpm --filter @skillbrew/cli build
node --test packages/cli/scripts/*.test.mjs
pnpm build:web
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for Cloudflare Workers + D1 migrations, CLI packaging, legacy `--force` restrictions, security boundaries, and rollback procedures.

---

## 한국어

Skillbrew는 AI 코딩 에이전트용 스킬을 검색하고, 설치할 파일을 미리 확인한 뒤 프로젝트나 사용자 홈에 설치하는 패키지 매니저입니다. CLI와 웹에서 같은 [스킬 레지스트리](packages/registry/registry.json)를 사용합니다.

### 로컬에서 시작하기

현재 저장소의 CLI 패키지는 `@skillbrew/cli`이고 실행 이름은 `skillbrew`입니다. Node.js 20 이상과 pnpm 9.15.0을 준비한 뒤 저장소 루트에서 실행하세요.

```sh
pnpm install --frozen-lockfile
pnpm --filter @skillbrew/cli build
node packages/cli/dist/index.js search terraform
node packages/cli/dist/index.js info terraform-engineer
```

`info`에서 출처, 지원 대상, 파일 목록을 확인하세요. 아래 예시는 현재 디렉터리를 기준으로 Claude용 스킬을 설치하고 설치 목록을 확인합니다.

```sh
node packages/cli/dist/index.js add terraform-engineer --target claude
node packages/cli/dist/index.js list
```

### 명령어

| 명령 | 용도 |
| --- | --- |
| `auto [--project\|--global] [--target <target>] [--dry-run\|--apply]` | 검색 없이 프로젝트 스택·호스트를 감지해 검증된 스킬·MCP 설치 및 안정 업그레이드 미리보기/적용 |
| `discover <keywords...> [--kinds <list>] [--with-route] [--compact] [--limit N]` | `skill`, `agent`, `mcp`, `rule`, `command`, `hook` 통합 검색 및 설치 경로 필터링 |
| `search` / `find <keywords...> [--page N] [--limit N] [--all] [--lang en\|ko\|ja\|zh]` | 관련성 순 검색 (기본 10개, 다중 키워드, 사용자 언어 + `EN` 병기) |
| `info <id> [--lang en\|ko\|ja\|zh]` | 스킬 출처, 포터블 호환 대상, 설치 파일 미리보기 |
| `add` / `install` / `i <id...> [--target <target>] [--global] [--dir <path>] [--yes] [--force]` | 한 개 이상의 스킬 설치. 경고가 없는 고정 SHA 문서형 스킬은 `--yes` 1줄 설치 지원, 실행 코드·권한·MCP/Hook은 `--dry-run` → `--trust <planId>` 승인 |
| `list` / `ls` | 현재 프로젝트 및 전역의 설치 목록 확인 |
| `remove` / `uninstall` / `rm <id...> [--global]` | 설치한 스킬 제거 |
| `update [--url <registry.json URL>]` | 원격 레지스트리 주소 저장 및 메타데이터 갱신 |
| `upgrade` / `up [id...] [--check] [--global]` | 설치된 스킬을 레지스트리 최신 버전으로 업데이트 |
| `doctor` | 에이전트 감지, 메타 스킬, 레지스트리 캐시 상태 진단 |

`add`, `remove`, `upgrade`에 `--global`을 붙이면 사용자 홈의 설치본을 관리합니다. 설치 대상은 `claude`, `cursor`, `windsurf`, `codex`, `antigravity` (`agy`), `gemini` (`gemini-cli`), `copilot`, `opencode`, `cline`, `roo`, `kiro` (`kiro-cli`), `pi`, `hermes`, `harness`, `custom`입니다. `custom`은 `--dir <path>`로 설치 경로를 지정합니다.

최초 조회 시 GitHub Raw에서 목록을 캐시하고, 설치 시 선택한 스킬의 파일만 받아 해시를 확인합니다. 기본 주소는 자동 설정되며 `update`로 갱신합니다. 이 명령은 검색과 설치에 쓰는 메타데이터를 갱신하며 기존 설치 파일은 그대로 둡니다.

### npm 배포 및 사용

npm Organization은 `skillbrew`입니다. 공개 패키지명은 `@skillbrew/cli`, 실행 명령은 `skillbrew`입니다.

```sh
npm install -g @skillbrew/cli
skillbrew search terraform
skillbrew info terraform-engineer
skillbrew add terraform-engineer --target claude
skillbrew list
```

### 에이전트에서 Skillbrew 사용하기

프로젝트 루트에서 다음 명령 중 하나를 실행하세요. 저장소에서 직접 실행하려면 빌드 후 `skillbrew` 대신 `node packages/cli/dist/index.js`를 사용하세요.

```sh
skillbrew init
skillbrew init --target codex
skillbrew init --target claude
skillbrew init --target cursor
skillbrew init --target windsurf
skillbrew init --target antigravity   # 또는 agy
skillbrew init --target gemini        # 또는 gemini-cli
skillbrew init --target copilot
skillbrew init --target opencode
skillbrew init --target cline
skillbrew init --target roo
skillbrew init --target kiro-cli
skillbrew init --target pi
skillbrew init --target hermes --global
skillbrew init --all
skillbrew init --all --global
skillbrew init --force                # 기존 메타 스킬을 최신 버전으로 덮어쓰기
```

기본 명령은 프로젝트의 에이전트 설정을 감지합니다. 단서가 없으면 홈 디렉터리에서 감지하고, 감지된 도구 모두에 현재 프로젝트 기준으로 등록합니다. `--all`은 감지 여부와 관계없이 프로젝트용 12개 도구를 설정합니다. `--all --global`은 Hermes Agent까지 13개 도구에 등록합니다. 사용자 홈에 등록하려면 `skillbrew init --target antigravity --global`처럼 실행하세요.

| 대상 | 등록 경로 |
| --- | --- |
| Codex | `.agents/skills/skillbrew/SKILL.md` |
| Claude Code | `.claude/skills/skillbrew/SKILL.md` |
| Cursor | `.cursor/skills/skillbrew/SKILL.md` |
| Windsurf | `.windsurf/skills/skillbrew/SKILL.md` 또는 전역 `~/.codeium/windsurf/skills/skillbrew/SKILL.md` |
| Antigravity | `.agents/skills/skillbrew/SKILL.md` 또는 전역 `~/.gemini/config/skills/skillbrew/SKILL.md` |
| Gemini CLI | `.gemini/skills/skillbrew/SKILL.md` |
| GitHub Copilot | `.github/skills/skillbrew/SKILL.md` 또는 전역 `~/.copilot/skills/skillbrew/SKILL.md` |
| OpenCode | `.opencode/skills/skillbrew/SKILL.md` 또는 전역 `~/.config/opencode/skills/skillbrew/SKILL.md` |
| Cline | `.cline/skills/skillbrew/SKILL.md` |
| Roo Code | `.roo/skills/skillbrew/SKILL.md` |
| Kiro CLI | `.kiro/skills/skillbrew/SKILL.md` |
| Pi | `.pi/skills/skillbrew/SKILL.md` 또는 전역 `~/.pi/agent/skills/skillbrew/SKILL.md` |
| Hermes Agent | `~/.hermes/skills/skillbrew/SKILL.md` (전역 전용) |

`add`에서도 `--target antigravity`(`agy`), `--target gemini`(`gemini-cli`), `--target copilot`, `--target opencode`, `--target cline`, `--target roo`, `--target kiro`(`kiro-cli`), `--target pi`, `--target hermes --global`을 사용할 수 있습니다. 이 대상들은 루트에 `SKILL.md`가 있는 스킬을 설치할 수 있습니다. 설치 전 도구별 요구 사항을 확인하세요.

등록은 오프라인에서 실행되며 기존 파일을 덮어쓰지 않습니다(`--force` 제외). 새 에이전트 세션에서 “Skillbrew로 Terraform 관련 스킬을 찾아서 추천해 줘”라고 요청하세요. 에이전트가 셸에서 CLI를 실행할 수 있어야 합니다.

`skillbrew list`로 확인하고 `skillbrew remove skillbrew`로 프로젝트에 등록한 모든 대상의 메타 스킬을 제거합니다. 전역 등록을 제거할 때는 `--global`을 추가하세요.

### 벤치마크 및 실전 편의성 (v0.3.12)

**영어 문장형 장문 15개 질의(순수 온라인 대 온라인, 오프라인 캐시 미사용)** 기준 실측 결과입니다. 상세 리포트와 실제 CLI 출력은 [docs/BENCHMARK-AND-UX-REPORT.md](docs/BENCHMARK-AND-UX-REPORT.md)에서 확인할 수 있습니다.

| 지표 (영어 장문 15개, 온라인) | `skillbrew /api/v3/search?compact=1` | `skillbrew CLI --online --with-route` | `npx -y skills find` |
| --- | ---: | ---: | ---: |
| 호출 성공 (`ok`) | **15/15** | **15/15** | 15/15 |
| 설치 가능 결과 반환 (`withHits`) | **15/15 (100%)** | **15/15 (100%)** | 10/15 (67%) |
| 상위 5개 내 도메인 적중 (`relevantTop5`) | 14/15 (93%) | **15/15 (100%)** | 12/15 (80%) |
| 반환 결과 수 (`returnedResults`) | 75 | 75 | 20 |
| 즉시 설치 가능 비율 | — | **75/75 (100%)** | — |
| 중앙값 지연 | **660 ms** | **1,862 ms** | 2,628 ms |
| P95 지연 | **1,942 ms** | **3,493 ms** | 9,786 ms |
| 결과 1건당 크기 (`bytes` / `tokens`) | 277 B (~69 tok) | **220 B (~55 tok)** | 151 B (~38 tok, 설명 없음) |
| JSON 파싱 가능률 | **15/15 (100%)** | **15/15 (100%)** | 0/15 (0%) |

- **검색 없는 프로젝트 자동 구성 (`skillbrew auto --project --target codex --dry-run`)**: **2,539 ms**, 1회 명령으로 검증된 후보 10개(**스킬 7 + MCP 3**)와 `planId` 생성.
- **격리 6단계 라이프사이클** (`dry-run → add → list → doctor → remove → history`): **570 ms**.
- **재현 명령**: `node packages/cli/test/comprehensive-benchmark.mjs packages/cli/dist/index.js`

- **패키지 경량화 및 설치 난이도 개선 (`v0.3.13`)**: gzip + minify로 npm unpacked 크기를 **75.6% 축소**(`14.77 MB → 3.6 MB`, 압축 tarball **3.3 MB**, 오프라인 카탈로그 포함), `find`/`install`/`i`/`ls`/`rm`/`up` 별칭 지원, 안전한 문서형 고정 SHA 스킬은 `--yes` 1줄 설치 허용(위험·실행코드·MCP/Hook은 기존 `--trust` 강제).

### 보안 및 공급망 보호

| 보안 계층 | `find-skills` | Skillbrew `v0.3.12` |
| --- | --- | --- |
| **원본 버전 고정** | 가변 브랜치(`main`) | **40/64자 커밋 SHA 고정** (1,436개 / 23개 소스: 스킬 924, MCP 90) |
| **무결성 검증** | 없음 | 파일별 **SHA-256**, 패키지 digest, MCP 정규화 해시, `Mutable release` 차단 |
| **악성·프롬프트 인젝션 스캔** | 없음 | 자격증명 탈취, 리버스 셸, `curl\|sh`, 비가시 유니코드/HTML 숨김 지시, 난독화 엔트로피 탐지 (`security.ts`, `security-extended.ts`) |
| **권한·신뢰 승인** | 즉시 설치 | `--dry-run` 미리보기 → digest에 바인딩된 **`--expected <planId>` + `--trust <planId>`** |
| **게시·롤백 안전장치** | 없음 | 승인 목록 전용 업로드(`publish-plan.ts`), 승격 게이트 및 `lastKnownGoodStable` 자동 롤백(`release-pipeline.ts`), `/api/v3/report`, 일일 [`security-scan.yml`](.github/workflows/security-scan.yml) |
| **로컬 복구** | 없음 | 원자적 트랜잭션 저널 + **`skillbrew rollback <tx-id>`** |

### 개발 및 검증

```sh
pnpm dev:web
pnpm --filter @skillbrew/registry test
pnpm -r typecheck
pnpm --filter @skillbrew/cli build
node --test packages/cli/scripts/*.test.mjs
pnpm build:web
```

[CLI 소스](packages/cli/src) · [웹 소스](apps/web) · [배포 및 운영 가이드](docs/DEPLOYMENT.md) · [레지스트리 동기화](scripts/local-catalog-sync.sh) · [npm 배포 워크플로](.github/workflows/publish.yml)
