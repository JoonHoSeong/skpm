# Roadmap: Skillbrew 검색·설치·배포 검증

**Created**: 2026-12-28
**Status**: Planning

## Objective

검증을 통과한 패키지만 게시하고, 같은 버전의 웹과 CLI가 동일한 파일을 안내하도록 한다. 설치 실패를 배포 전에 재현하고, 배포 후 이상이 발견되면 마지막 정상 채널로 복구할 수 있어야 한다.

**첫 작업은 업로드 대상 제한이다.** 현재 업로더는 승인 목록이 비면 디렉터리 전체를 선택한다. 수정과 모의 검증을 마칠 때까지 실제 업로드를 보류한다.

## 출발점

- 기준은 main `21dff9dc` 위의 미커밋 작업 트리다. 이전 [게시 목표](../../goals/complete-publishing-pipeline/goal.md)와 [공급망 검증 목표](../../goals/v0.3.8-v3-client/goal.md)를 함께 반영했다.
- CLI와 웹의 정적 카탈로그는 각각 7,183개다. 공급원·종류·ID로 대조한 결과 16개에서 digest가 다르다. CLI 쪽 16개만 원본 커밋 SHA가 고정돼 있다.
- [설치 실측](../../tasks/verified-skill-install/progress-tracker.md)에서 독립된 Codex 프로젝트 4개가 모두 설치됐다. HashiCorp 3개의 원본 파일 16개가 일치했다. 별도로 재빌드한 스킬 16개는 준비 10개, 검토 5개, 차단 1개였다. 두 표본의 단위가 다르다.
- [검색 비교](../../tasks/compact-search/progress-tracker.md) 이후 설치 경로 필터를 적용한 24개 질의에서 1위 ID가 모두 기대 패턴에 맞았다. 오프라인 중앙값은 199ms, P95는 238ms였다. 실제 LLM의 후보 선택과 호출 성공은 미측정이다.
- 기존 CI는 main 푸시 시 테스트와 빌드를 수행한다. 웹 배포와 npm 게시가 각각 실행되므로 CI 실패가 두 배포를 모두 차단한다고 가정할 수 없다. 로컬의 신규 워크플로, 스크립트, 테스트는 Git 추적 여부부터 확인한다.

## Tasks

- [x] **upload-allowlist** — P0. 빌드와 업로더가 같은 실행의 승인 목록만 사용하고 검증 실패 시 쓰기를 중단한다.
      depends-on: []
      plan: implemented  status: done (packages/registry/src/publish-plan.ts, upload-allowlist.test.mts)
- [~] **catalog-parity** — P0. 공급원별 커밋과 파일을 고정하고 동일한 카탈로그를 CLI와 웹에 제공한다.
      depends-on: [upload-allowlist]
      plan: partial      status: in_progress (apps/web/public/catalog.json 동기화 및 check:parity 0건 차이 검증 완료; 전체 공급원 SHA 고정은 후속)
- [ ] **registry-delivery** — P0. 비운영 환경에서 R2 객체 검증, D1 채널 전환, v3 조회와 철회 처리를 연결한다.
      depends-on: [catalog-parity]
      plan: unplanned      status: pending
- [x] **install-regression** — P0. 실제 배포 패키지로 격리 설치·재설치·제거와 오류 시 복구를 자동 검증한다.
      depends-on: [registry-delivery]
      plan: implemented  status: done (packages/cli/test/install-regression.test.mts: discover/recommend/auto dry-run/add/list/doctor/remove/history E2E)
- [~] **discovery-evaluation** — P1. 설치 경로와 설명 품질을 개선하고 한영 검색과 LLM의 후보 선택을 구분해 측정한다.
      depends-on: [catalog-parity]
      plan: partial      status: in_progress (bundledCatalog 캐시, 한영 동의어 확장, discover 통합 검색, auto 제로서치 자동구성, MCP recommend 확장, 벤치마크 24/24 중앙값 186ms/P95 216ms; 미사용 질의·실제 LLM 평가는 후속)
- [~] **release-checks** — P0. PR 검증부터 웹 배포와 npm 게시까지 동일한 검증 결과를 사용하도록 연결한다.
      depends-on: [install-regression, discovery-evaluation]
      plan: partial      status: in_progress (ci.yml/deploy-web.yml/publish.yml 동일 게이트 + catalog-sync.yml 정기 수집·검증·PR 자동화 + release-pipeline.ts 승격/롤백 엔진 완료; 비운영 R2/D1 실전 전환은 후속)
- [ ] **release-recovery** — P1. 비운영 환경에서 배포 직후 검증, 알림, 철회와 정상 버전 복구를 연습한다.
      depends-on: [release-checks]
      plan: unplanned      status: pending
- [ ] **host-registration** — P1. 기존 하드링크와 사용자 수정본을 보존하면서 호스트 등록과 CLI 버전 차이를 해소한다.
      depends-on: [install-regression]
      plan: unplanned      status: pending
- [x] **assistant-intent** — P2. 웹 검색 도우미에서 비검색 질문의 불필요한 검색과 설치 제안을 차단한다.
      depends-on: [discovery-evaluation]
      plan: implemented  status: done (apps/web/lib/assistant-intent.ts, assistant/route.ts, assistant-intent.test.mts)

## 완료 기준

### 1. 업로드 목록과 카탈로그

- `packages/registry/scripts/build-artifacts.mts`가 ready 항목만 쓰고 status를 생략하는 반면 `upload-artifacts.mts`는 status를 다시 필터링한다. 두 스크립트가 공유하는 스키마에 실행 ID, 상태, 패키지 키, 버전, digest를 명시한다. 실행 ID를 입력으로 받아 다른 실행 결과가 섞이지 않도록 한다.
- 첫 회귀 테스트는 승인 1건, 검토 1건, 차단 1건을 같은 디렉터리에 둔다. 모의 저장소에는 승인된 파일 한 개만 기록돼야 한다. 승인 0건은 쓰기 없이 종료한다. 계획 누락·손상·중복, 실행 ID 불일치, 파일 누락·변조는 첫 쓰기 전에 실패해야 한다.
- 깨끗한 체크아웃에서 레지스트리 패키지의 직접 의존성과 ESM 실행을 검증한다. 저장소 루트와 패키지 디렉터리에서 같은 실행 경로를 해석해야 한다. 빌드 산출물은 실행별 CI 아티팩트로 전달하고 Git에 의존하지 않는다.
- `sync-catalog.mts`에서 원본 SHA, 재배포 라이선스, 하위 파일과 개별 해시를 검증한다. 고정에 실패한 항목은 사유를 기록하고 신규 게시에서 제외한다. 같은 입력을 두 번 빌드해 동일 digest를 확인한다.
- `packages/registry/catalog.json`과 `apps/web/public/catalog.json`을 같은 입력에서 생성한다. 양방향 누락·중복 키와 버전·digest 차이가 모두 0건이어야 한다. 기존 버전의 파일을 바꾸는 경우 새 버전을 사용한다.

### 2. 게시와 설치

- 승인 대상만 R2에 올리고 다시 읽어 해시를 확인한 후 D1 채널을 전환한다. 객체 존재만으로 성공 처리하지 않는다. 중간 실패를 주입해 기존 릴리스와 철회 정보가 보존되는지 검사한다.
- `apps/web/app/api/v3/registry`와 CLI에서 5,000개 초과 목록을 끝까지 조회한다. 페이지 중복·누락과 스냅샷 변경을 검출하고 history·withdrawn 및 v2 호환성을 검증한다.
- 설치 테스트는 빈 HOME과 프로젝트에서 `search --with-route`, `info`, `add --dry-run`, 계획 승인, `list`, `doctor`, 제거 순으로 진행한다. 게시본과 고정 GitHub 원본, 기존 레지스트리 경로를 분리한다. 기존 4개 표본과 변경된 게시 후보에 대해 지원 대상으로 선언한 조합을 검사한다.
- 필수 파일과 해시가 전부 일치해야 통과한다. 승인 누락·해시 변조·철회·만료된 계획은 설치 파일을 남기지 않아야 한다. 호스트 인식과 실제 호출은 별도 결과로 기록한다.
- 기존 등록 복구는 복제한 작업 폴더에서 먼저 검증한다. 수정 파일과 링크 대상을 백업하고 공유 경로를 확인한다. 안전 검사를 유지한 채 복구 후 목록 조회, 진단, 사용자 변경 보존을 확인한다.

### 3. LLM과 검색 도우미

- 검색·추천·상세 조회의 `installRef`와 `installRoute`가 일치해야 한다. 별 수 누락과 0을 구분하고 한국어 설명이 저장소 소개인지 점검한다. 설치 경로가 없는 항목을 자동 설치 대상으로 선택하지 않는다.
- 기존 24개와 동의어 사전 작성에 쓰지 않은 질의를 분리한다. 언어별 1위·상위 5개 적중률, 호출 실패율, P95, 출력 바이트를 기록한다. 모델 평가에서는 모델 ID, 정답 후보, 잘못된 자동 설치 시도, 실제 설치 성공을 따로 남긴다.
- 제안 목표는 상위 5개 적중률 95% 이상, 오프라인 P95 300ms 이하다. 동일 러너에서 반복 측정해 기준을 확정하기 전에는 경고로 사용한다. 비검색·모호한 질문·명시적 검색 사례에서 도우미의 도구 호출 여부를 검증한다.

### 4. 배포 차단과 복구

- `.github/workflows/ci.yml`에서 PR과 main에 재현 가능한 로컬 검사를 실행한다. 외부 통신이 필요한 검사는 별도 예약·릴리스 단계에서 실행한다. PR에는 운영 자격증명을 제공하지 않는다.
- `deploy-web.yml`과 `publish.yml`은 동일 커밋과 검증된 산출물만 사용한다. 실패·누락·다른 커밋의 결과를 주입했을 때 두 게시 작업이 시작되지 않아야 한다. 정기 보안 검사도 같은 분류 기준을 사용한다.
- 배포 후 새 임시 환경에서 검색부터 설치까지 다시 검증한다. 실패하면 추가 승격을 멈추고 채널 철회·이전 정상 버전 복구 후 재검증한다. npm의 동일 버전을 덮어쓰지 않는다. 알림은 모의 수신기로 검증하고 실제 Slack 전송은 별도 승인 후 확인한다.

## 재개 방법

첫 실행은 저장소 루트에서 아래 읽기 전용 점검으로 시작한다.

```sh
git status --short
git diff --cached --stat
rg -n 'plan.json|status === "ready"|planItems|const targets' packages/registry/scripts/{build,upload}-artifacts.mts
```

변경 후 로컬 기본 검증은 다음과 같다. 업로드·운영 배포 명령은 포함하지 않는다.

```sh
pnpm -r typecheck
pnpm -r test
node packages/cli/test/search-benchmark.mjs packages/cli/dist/index.js --compact --with-route
node .ab-method/scripts/check-docs.js
```

세부 계획은 아래 순서로 작업별 새 세션에서 작성한다. 각 작업의 진행 기록은 `docs/tasks/<slug>/progress-tracker.md`에 둔다. 로드맵의 선행 작업과 완료 기준을 함께 넘긴다.

```text
$ab-create-task verified-publishing / upload-allowlist — 잘못된 계획이 전체 업로드로 이어지는 오류를 모의 저장소에서 재현하고 차단한다.
$ab-create-task verified-publishing / catalog-parity — 승인 목록 계약에 맞춰 고정 원본에서 웹과 CLI 카탈로그를 함께 생성한다.
$ab-create-task verified-publishing / registry-delivery — 동일 카탈로그의 승인본으로 R2 검증과 D1 전환 및 v3 조회를 검증한다.
$ab-create-task verified-publishing / install-regression — 게시 경로별 격리 설치와 실패 시 원상복구를 테스트한다.
$ab-create-task verified-publishing / discovery-evaluation — 일치하는 카탈로그에서 검색 품질과 LLM 선택을 분리 측정한다.
$ab-create-task verified-publishing / release-checks — 설치와 검색 검증을 웹 및 CLI 배포 조건으로 연결한다.
$ab-create-task verified-publishing / release-recovery — 검증된 배포의 실패 감지, 알림, 철회와 복구를 연습한다.
$ab-create-task verified-publishing / host-registration — 격리 설치 테스트를 사용해 사용자 수정본과 하드링크 등록을 복구한다.
$ab-create-task verified-publishing / assistant-intent — 검색 평가 사례를 활용해 비검색 질문을 구분한다.
```

## Out of scope

이번 계획 작성에는 실제 운영 R2 쓰기, D1 마이그레이션 적용, stable 채널 전환, npm 게시, 사용자 전역 설치 교체가 포함되지 않는다. 운영 반영은 비운영 검증 결과와 복구 절차를 검토하고 별도 승인 후 진행한다.
