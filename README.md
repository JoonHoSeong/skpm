# Skillbrew

Skillbrew는 AI 코딩 에이전트용 스킬을 검색하고, 설치할 파일을 미리 확인한 뒤 프로젝트나 사용자 홈에 설치하는 패키지 매니저입니다. CLI와 웹에서 같은 [스킬 레지스트리](packages/registry/registry.json)를 사용합니다.

## 로컬에서 시작하기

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

| 명령 | 용도 |
| --- | --- |
| `search <keyword>` | 이름, 설명, 태그 검색 |
| `info <id>` | 스킬 출처와 설치 파일 미리보기 |
| `add <id...> --target <target>` | 한 개 이상의 스킬 설치. 기본 대상은 `claude` |
| `list` | 현재 프로젝트의 설치 목록 확인 |
| `remove <id...>` | 설치한 스킬 제거 |
| `update --url <registry.json URL>` | 원격 레지스트리 주소 저장 및 메타데이터 갱신 |

`add`와 `remove`에 `--global`을 붙이면 사용자 홈의 설치본을 관리합니다. 설치 대상은 `claude`, `cursor`, `windsurf`, `codex`, `antigravity`, `gemini`, `copilot`, `opencode`, `cline`, `roo`, `kiro`, `pi`, `hermes`, `harness`, `custom`입니다. `custom`은 `--dir <path>`로 설치 경로를 지정합니다.

최초 조회 시 GitHub Raw에서 목록을 캐시하고, 설치 시 선택한 스킬의 파일만 받아 해시를 확인합니다. 기본 주소는 자동 설정되며 `update`로 갱신합니다. 이 명령은 검색과 설치에 쓰는 메타데이터를 갱신하며 기존 설치 파일은 그대로 둡니다.

## npm 배포 계획

npm Organization은 `skillbrew`입니다. 공개 패키지명은 `@skillbrew/cli`, 실행 명령은 `skillbrew`입니다. **아래 예시는 첫 배포가 끝난 뒤 사용하세요.**

```sh
npm install -g @skillbrew/cli
skillbrew search terraform
skillbrew info terraform-engineer
skillbrew add terraform-engineer --target claude
skillbrew list
```

## 에이전트에서 Skillbrew 사용하기

CLI 0.1.3부터 프로젝트 루트에서 다음 명령 중 하나를 실행하세요. 저장소에서 직접 실행하려면 빌드 후 `skillbrew` 대신 `node packages/cli/dist/index.js`를 사용하세요.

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

등록은 오프라인에서 실행되며 기존 파일을 덮어쓰지 않습니다. 새 에이전트 세션에서 “Skillbrew로 Terraform 관련 스킬을 찾아서 추천해 줘”라고 요청하세요. 에이전트가 셸에서 CLI를 실행할 수 있어야 합니다.

`skillbrew list`로 확인하고 `skillbrew remove skillbrew`로 프로젝트에 등록한 모든 대상의 메타 스킬을 제거합니다. 전역 등록을 제거할 때는 `--global`을 추가하세요.

## 개발 및 검증

```sh
pnpm dev:web
```

별도 터미널에서 레지스트리, CLI 타입, 웹 빌드를 검증할 수 있습니다.

```sh
pnpm --filter @skillbrew/registry test
pnpm --filter @skillbrew/cli typecheck
pnpm build:web
```

[CLI 소스](packages/cli/src) · [웹 소스](apps/web) · [레지스트리 동기화](.github/workflows/sync-registry.yml) · [npm 배포 워크플로](.github/workflows/publish.yml)
