# Skillbrew CLI

[English](#english) · [한국어](#한국어)

---

## English

A CLI package manager for discovering and installing AI coding agent skills into your project or home directory. Inspect a skill's source repository and files before installing for Claude Code, Antigravity, Cursor, Codex, Gemini CLI, Copilot, OpenCode, Windsurf, and more.

### Quick Start

Requires Node.js 20+. Search without installing globally:

```sh
npx @skillbrew/cli search terraform
```

Or install globally:

```sh
npm install -g @skillbrew/cli
skillbrew --version
```

Run inside your project root:

```sh
skillbrew search terraform
skillbrew info terraform-engineer
```

Review the source repository and install paths in `info`, then install:

```sh
skillbrew add terraform-engineer            # auto-detects project agents (fallback: claude)
skillbrew add terraform-engineer --target claude,antigravity
skillbrew list
```

To remove an installed skill:

```sh
skillbrew remove terraform-engineer
```

### Using Skillbrew Inside AI Agents (`skillbrew init`)

Run one of the following in your project root to register the Skillbrew meta-skill:

```sh
skillbrew init
skillbrew init --target codex
skillbrew init --target claude
skillbrew init --target cursor
skillbrew init --target windsurf
skillbrew init --target antigravity   # or agy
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
skillbrew init --force                # update existing meta-skill to the latest template
```

`skillbrew init` detects agent configurations in the current project (or home directory if none exist). `--all` registers all 12 project-scoped agents, and `--all --global` registers all 13 global agents including Hermes Agent.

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

In a new agent session, ask: `"Find and recommend Terraform skills using Skillbrew"`.

### Commands

| Command | Action |
| --- | --- |
| `skillbrew search <keywords...> [--page N] [--limit N] [--all] [--lang en\|ko\|ja\|zh]` | Relevance-ranked search (10 per page by default), multi-word queries, bilingual output (`user language + EN`) |
| `skillbrew info <id> [--lang en\|ko\|ja\|zh]` | Inspect source repository, compatible targets, and install paths |
| `skillbrew add <id...> [--target <targets>] [--global] [--dir <path>] [--force]` | Install one or more skills. Auto-detects agents when `--target` is omitted; supports comma-separated targets |
| `skillbrew list` | List installed skills in project and home directory |
| `skillbrew remove <id...> [--global]` | Remove installed skills |
| `skillbrew update [--url <URL>]` | Refresh cached remote registry metadata |
| `skillbrew upgrade [id...] [--check] [--global]` | Check or update installed skills to latest registry versions |
| `skillbrew doctor` | Diagnose detected agents, meta-skill status, and registry cache |

### Scope & Targets

Project scope is the default. Use `--global` on `add`, `remove`, or `upgrade` to manage home-directory installations:

```sh
skillbrew add terraform-engineer --target antigravity --global
skillbrew remove terraform-engineer --global
```

Supported targets: `claude`, `cursor`, `windsurf`, `codex`, `antigravity` (`agy`), `gemini` (`gemini-cli`), `copilot`, `opencode`, `cline`, `roo`, `kiro` (`kiro-cli`), `pi`, `hermes`, `harness`, `custom` (`--dir <path>`).

### Registry Cache & Updates

On first `search`, `info`, or `add`, Skillbrew caches the skill index from the [default registry](https://github.com/JoonHoSeong/skpm/tree/main/packages/registry) and downloads only selected skill files with SHA-256 verification.

```sh
skillbrew update
skillbrew upgrade --check
skillbrew upgrade
```

Cache is stored in `~/.skpm/cache/v2/`, and installation logs are stored in `.skpm.json` (project) and `~/.skpm/installed.json` (global).

[Source Code](https://github.com/JoonHoSeong/skpm/tree/main/packages/cli) · [Issues](https://github.com/JoonHoSeong/skpm/issues)

---

## 한국어

AI 코딩 에이전트용 스킬을 검색하고 프로젝트에 설치하는 CLI입니다. 스킬의 원본 저장소와 설치될 파일을 먼저 확인한 뒤 Claude Code, Antigravity, Cursor, Codex, Gemini CLI, Copilot 등에서 사용할 수 있습니다.

### 빠른 시작

Node.js 20 이상이 필요합니다. 전역 설치 없이 검색하려면 다음 명령을 실행하세요.

```sh
npx @skillbrew/cli search terraform
```

자주 사용한다면 CLI를 전역에 설치하세요.

```sh
npm install -g @skillbrew/cli
skillbrew --version
```

스킬을 사용할 프로젝트의 루트에서 다음 예시를 실행하세요.

```sh
skillbrew search terraform
skillbrew info terraform-engineer
```

`info`에서 출처, 지원 대상, 설치 경로를 확인하세요. 커뮤니티 스킬은 설치 전에 원본 저장소의 `SKILL.md`와 포함된 스크립트를 검토하세요.

```sh
skillbrew add terraform-engineer            # 에이전트 자동 감지 (없으면 claude)
skillbrew add terraform-engineer --target claude,antigravity
skillbrew list
```

제거하려면 같은 프로젝트에서 다음 명령을 실행하세요.

```sh
skillbrew remove terraform-engineer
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

### 명령어

| 명령 | 동작 |
| --- | --- |
| `skillbrew search <keywords...> [--page N] [--limit N] [--all] [--lang en\|ko\|ja\|zh]` | 관련성 순 검색 (기본 10개, 다중 키워드, 사용자 언어 + `EN` 병기) |
| `skillbrew info <id> [--lang en\|ko\|ja\|zh]` | 원본 저장소, 지원 대상과 파일 경로 확인 |
| `skillbrew add <id...> [--target <target>]` | 스킬 한 개 이상 설치. `--target` 생략 시 에이전트 자동 감지 (없으면 `claude`), 쉼표 다중 타깃 지원 |
| `skillbrew list` | 프로젝트와 사용자 홈의 설치 기록 조회 |
| `skillbrew remove <id...>` | 설치한 스킬 제거 |
| `skillbrew update` | 등록한 원격 레지스트리의 메타데이터 갱신 |
| `skillbrew upgrade [id...] [--check]` | 설치된 스킬을 레지스트리 최신 버전으로 업데이트 |
| `skillbrew doctor` | 에이전트 감지, 메타 스킬, 레지스트리 캐시 상태 진단 |
| `skillbrew help add` | 설치 옵션 확인 |

### 설치 범위와 대상

기본 설치 범위는 현재 프로젝트입니다. 여러 프로젝트에서 공유하려면 설치와 제거에 모두 `--global`을 사용하세요.

```sh
skillbrew add terraform-engineer --target antigravity --global
skillbrew remove terraform-engineer --global
```

지원 대상은 `claude`, `cursor`, `windsurf`, `codex`, `antigravity` (`agy`), `gemini` (`gemini-cli`), `copilot`, `opencode`, `cline`, `roo`, `kiro` (`kiro-cli`), `pi`, `hermes`, `harness`, `custom`입니다. 스킬마다 지원하는 대상이 다릅니다. `custom`은 `--dir`로 경로를 지정하세요. `--force`는 기존 파일을 덮어쓸 수 있습니다.

### 레지스트리 갱신

처음 `search`, `info`, `add`를 실행할 때 [기본 레지스트리](https://github.com/JoonHoSeong/skpm/tree/main/packages/registry)에서 목록을 받아 캐시합니다. `add`는 선택한 스킬의 파일만 내려받아 해시를 확인한 뒤 설치합니다. 첫 조회와 캐시에 없는 파일 설치에는 인터넷 연결이 필요합니다.

```sh
skillbrew update
skillbrew upgrade --check
skillbrew upgrade
```

`update`는 목록만 갱신합니다. 설치된 파일까지 최신 버전으로 바꾸려면 `upgrade`를 실행하세요.

`skillbrew update --url <URL>`로 신뢰하는 HTTPS 레지스트리를 지정할 수 있습니다. 목록과 같은 디렉터리에 `skills/<id>/<파일 경로>`가 있어야 하며 각 스킬에는 `contentHash`가 필요합니다. 캐시는 `~/.skpm/cache/v2/`에, 설치 기록은 프로젝트의 `.skpm.json`과 사용자 홈의 `~/.skpm/installed.json`에 저장됩니다.

[소스 코드](https://github.com/JoonHoSeong/skpm/tree/main/packages/cli) · [문제 신고](https://github.com/JoonHoSeong/skpm/issues)

### 0.3.7 로컬 에이전트와 MCP 설치

MIT 라이선스가 있는 로컬 저장소의 `agents/*.md`와 `mcp-configs/mcp-servers.json`을 읽습니다. 등록된 소스는 `skillbrew source sync <name>`으로 새 대상 목록을 반영합니다. 개별 패키지가 허용하는 대상과 호스트 지원 범위가 모두 일치해야 합니다.

| 유형 | 프로젝트와 전역 | 프로젝트 전용 | 전역 전용 |
|---|---|---|---|
| 제약 없는 에이전트 | Claude, Codex, Cursor, Gemini, Kiro, OpenCode, Qwen, Copilot | | |
| MCP | Codex, Cursor, Gemini, Kiro, OpenCode, Pi, Qwen | Claude | Antigravity, Cline CLI, Copilot CLI |

```sh
skillbrew --offline source add team --path ./team
skillbrew --offline --dry-run agent add team:agent:helper -t codex,gemini --project
skillbrew --offline --dry-run mcp add team:mcp:docs -t codex,pi --global
```

각 계획의 경로, 실행 명령, 환경변수 이름과 권한을 확인한 뒤 해당 명령에서 `--dry-run`을 빼고 `--expected <planId> --trust <planId>`를 추가합니다. 여러 대상을 함께 지정하면 하나라도 호환되지 않을 때 전체 설치를 중단합니다. 호스트가 모델이나 도구 제한을 유지할 수 없으면 변환하지 않습니다.

MCP 입력은 `{"mcpServers":{"docs":{"url":"https://example.org/mcp"}}}` 형식입니다. stdio 환경변수는 `"env":["API_KEY"]` 또는 `"env":{"API_KEY":"${API_KEY}"}`로 지정합니다. 비밀값을 직접 넣지 마세요. Codex와 Pi에는 stdio 또는 Streamable HTTP를 사용하세요. JSON 설정은 주석 없는 JSON이어야 하며 Codex는 기존 TOML을 보존하기 위해 모호한 구문에서 병합을 중단합니다. 설치 후 호스트를 다시 열고 프로젝트 신뢰 상태와 도구 목록을 확인하세요.
