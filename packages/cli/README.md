# Skillbrew CLI

AI 코딩 에이전트용 스킬을 검색하고 프로젝트에 설치하는 CLI입니다. 스킬의 원본 저장소와 설치될 파일을 먼저 확인한 뒤 Claude Code, Cursor, Codex 등에서 사용할 수 있습니다.

## 빠른 시작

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
skillbrew add terraform-engineer --target claude
skillbrew list
```

이 예시는 현재 프로젝트의 `.claude/skills/terraform-engineer/`에 파일을 설치합니다. 제거하려면 같은 프로젝트에서 다음 명령을 실행하세요.

```sh
skillbrew remove terraform-engineer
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

## 명령어

| 명령 | 동작 |
| --- | --- |
| `skillbrew search <keyword>` | 이름, 설명, 태그 검색 |
| `skillbrew info <id>` | 원본 저장소, 지원 대상과 파일 경로 확인 |
| `skillbrew add <id...> --target <target>` | 스킬 한 개 이상 설치. 기본값은 `claude` |
| `skillbrew list` | 프로젝트와 사용자 홈의 설치 기록 조회 |
| `skillbrew remove <id...>` | 설치한 스킬 제거 |
| `skillbrew update` | 등록한 원격 레지스트리의 메타데이터 갱신 |
| `skillbrew help add` | 설치 옵션 확인 |

## 설치 범위와 대상

기본 설치 범위는 현재 프로젝트입니다. 여러 프로젝트에서 공유하려면 설치와 제거에 모두 `--global`을 사용하세요.

```sh
skillbrew add terraform-engineer --target cursor --global
skillbrew remove terraform-engineer --global
```

지원 대상은 `claude`, `cursor`, `windsurf`, `codex`, `antigravity`, `gemini`, `copilot`, `opencode`, `cline`, `roo`, `kiro`, `pi`, `hermes`, `harness`, `custom`입니다. 스킬마다 지원하는 대상이 다릅니다. `custom`은 `--dir`로 경로를 지정하세요. `--force`는 기존 파일을 덮어쓸 수 있습니다.

## 레지스트리 갱신

처음 `search`, `info`, `add`를 실행할 때 [기본 레지스트리](https://github.com/JoonHoSeong/skpm/tree/main/packages/registry)에서 목록을 받아 캐시합니다. `add`는 선택한 스킬의 파일만 내려받아 해시를 확인한 뒤 설치합니다. 첫 조회와 캐시에 없는 파일 설치에는 인터넷 연결이 필요합니다.

```sh
skillbrew update
```

이 명령은 목록만 갱신합니다. 설치된 파일은 그대로 유지됩니다. 이전 목록과 원본이 달라 해시 오류가 발생하면 목록을 갱신한 후 다시 설치하세요.

`skillbrew update --url <URL>`로 신뢰하는 HTTPS 레지스트리를 지정할 수 있습니다. 목록과 같은 디렉터리에 `skills/<id>/<파일 경로>`가 있어야 하며 각 스킬에는 `contentHash`가 필요합니다. 캐시는 `~/.skpm/cache/v2/`에, 설치 기록은 프로젝트의 `.skpm.json`과 사용자 홈의 `~/.skpm/installed.json`에 저장됩니다.

[소스 코드](https://github.com/JoonHoSeong/skpm/tree/main/packages/cli) · [문제 신고](https://github.com/JoonHoSeong/skpm/issues)
