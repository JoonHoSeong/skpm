# Goal: Complete Publishing Pipeline (v0.3.8)

## Objective
catalog.json의 7,183개 모든 키를 검증하고, 승인된 패키지를 운영 Registry(stable 채널)에 실제 게시 가능한 파이프라인 구축 및 첫 게시 실행

## Measurable end state
다음 **모든 명령이 0으로 종료**되어야 함:

```bash
# 1. 전체 인벤토리 분류 후 ready 항목이 0이 아님 (게시 후보 존재 확인)
skillbrew inventory --catalog packages/registry/catalog.json --remote-url https://skillbrew.slothprogrammer.cloud/api/registry --json | jq '.result.summary.byStatus.ready > 0'

# 2. 빌드 파이프라인 실행 → runs/<runId>/plan.json에 게시 후보 존재
node packages/registry/scripts/build-artifacts.mts
cat packages/registry/runs/run_*/plan.json | jq '.items | length > 0'

# 3. D1 마이그레이션 적용 후 새 테이블 존재 확인 (원격 운영 DB 포함)
pnpm --filter @skillbrew/web exec wrangler d1 migrations apply skillbrew-db --remote
pnpm --filter @skillbrew/web exec wrangler d1 execute skillbrew-db --remote --command "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('catalog_runs','catalog_run_items','catalog_artifact_locations');"

# 4. R2 업로드 검증 — artifacts/sha256/<digest>.json 파일이 plan.json의 모든 항목에 대해 존재
# 5. v3 API 페이지네이션 테스트 (운영 Worker)
curl -s "https://skillbrew.slothprogrammer.cloud/api/v3/registry?channel=stable&limit=100" | jq '.items | length == 100 and .nextCursor != null'

# 6. 실제 게시 테스트 — 승인된 1개 패키지 stable 게시 → 다운로드 → 해시 검증 → 설치 → 제거
#    (운영 승인 후 별도 단계에서 실행)
```

## Feedback loops
Run these after every meaningful change to steer yourself — not just at the end. Each is a check, what a pass/fail means, and what to do on failure.
- `pnpm -r typecheck` — 타입 오류 없음 — 즉시 수정 후 재실행
- `pnpm --filter @skillbrew/registry test` — 레지스트리 검증 통과 — 실패한 테스트 수정
- `pnpm --filter @skillbrew/cli test` — 설치/제거/검색 동작 확인 — 실패한 테스트 수정
- `pnpm --filter @skillbrew/cli build` — CLI 번들 생성 성공 — 번들 오류 수정
- `skillbrew inventory ... --json` — ready > 0, conflicts 검토 가능 — conflicts 수동 검토 후 제외/우선순위 결정
- `node scripts/build-artifacts.mts` — plan.json 생성, 아티팩트 파일 생성 — 실패 항목 로그 분석 후 재시도
- `pnpm --filter @skillbrew/web exec wrangler d1 migrations apply skillbrew-db --local` — 스키마 적용 성공 — 마이그레이션 SQL 수정
- `pnpm --filter @skillbrew/web exec wrangler d1 migrations apply skillbrew-db --remote` — 원격 스키마 적용 성공 — 운영 마이그레이션 실행 (승인 후)
- `pnpm --filter @skillbrew/web build:cf` — Cloudflare Worker 빌드 성공 — 빌드 오류 수정

A red feedback loop takes priority: stop adding scope and fix it first.

## Constraints
- **파일 경로**: `packages/registry/` 하위만 수정, `apps/web/`은 API/마이그레이션만
- **기존 릴리스 보존**: 0002_catalog.sql의 6개 기존 릴리스(채널/철회) 유지
- **동일 입력 = 동일 digest**: 재현 가능한 빌드 보장 (타임스탬프 등 비결정적 값 금지)
- **SHA 고정**: sync-catalog에서 소스별 커밋 SHA 기록 필수
- **라이선스 검증**: canDistribute 통과 항목만 게시 후보로
- **5,000개 상한**: v2 호환 유지하며 v3 페이지네이션 구현
- **비밀값 노출 금지**: 아티팩트/로그에 토큰, 키, .env 내용 절대 포함 안 함
- **운영 게시는 승인 후**: 실제 stable 게시는 별도 승인 후 진행 (파이프라인 준비까진 로컬/스테이징)
- **R2 업로드 → 해시 검증 → D1 채널 전환 순서 준수**: 단일 트랜잭션 아님, 실패 시 기존 활성 버전 보존

## Black boxes — build the placeholder, do NOT decide these
*None at this time. All critical decisions resolved in grilling.*

## Context
Read these before starting, and again whenever unsure. Paths come from `.ab-method/structure/index.yaml`:
- `UBIQUITOUS_LANGUAGE.md`, `CONTEXT.md` — use canonical domain terms
- `docs/architecture/tech-stack.md` — stack, entry points, test command
- `docs/architecture/<layer>/index.md`, then only the topic files this goal touches
- `docs/seams/index.md`, then the seams this goal crosses — go through them, never around them
- `.ab-method/rules/code.md` — placement (reuse / extend / extract / adopt / introduce before adding inline; adopt only a library that passes `adopt-or-build`'s health checks), write less, interface comments on seams, otherwise comments only for the why
- `docs/adr/` — prior decisions; do not contradict without flagging
- **Existing-code anchors**:
  - `packages/registry/src/contracts.ts` — Definition, Manifest, Feed, verifyArtifact
  - `packages/registry/src/artifact.ts` — release(), verifyArtifact(), canonical()
  - `apps/web/lib/catalog.ts`, `apps/web/lib/publishing.ts` — canDistribute, preview, 채널 전환
  - `apps/web/migrations/0002_catalog.sql` — 새 테이블 추가 패턴
  - `packages/registry/src/inventory.ts` — 분류 로직 재사용
  - `packages/registry/scripts/build-artifacts.mts` — 완성 대상
  - `packages/registry/scripts/sync-catalog.mts` — SHA 기록 추가 대상
  - `apps/web/wrangler.jsonc` — R2 바인딩 추가 대상

## Progress tracking — DO THIS AS YOU LOOP
This goal has a notes log at `./progress-tracker.md`. The `/goal` loop does not know about it unless told — so as you work, append to its **Notes** section ONLY important, non-obvious things you discover:
a constraint you hit, a gotcha, an assumption you had to make, an interface contract another part depends on. Short specific sentences.
NO generic narration ("working on X", "made progress"), NO restating the objective, NO templated filler. If a step revealed nothing important, write nothing. There is no checklist — the notes are a record of what happened, not a plan.

## Keep going until
The measurable end state above holds — everything works correctly and the verification command/check passes. Do not stop early: loop, fix, and re-verify until it is genuinely satisfied.