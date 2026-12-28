# Skillbrew v0.4.0 진행 상황

## 기준 정보
- **작업일**: 2026-12-23
- **브랜치**: main
- **커밋**: (진행 중)
- **기준 커밋**: 21dff9dc (CLI 0.3.7)

---

## v0.3.8 — 전체 수집, 패키징, 제한된 첫 게시 (진행 중)

### ✅ 완료된 작업

#### 1. 인벤토리 모듈 (`packages/registry/src/inventory.ts`)
- 로컬 catalog.json과 원격 feed(stable) 비교 로직 구현
- 키(source:kind:id) 기준으로 6개 상태 분류:
  - `published`: 키·버전·digest 완전 일치
  - `ready`: 로컬만 존재, 검증 통과 대기
  - `review`: 버전/다이제스트 차이, 권한 확대 등 검토 필요
  - `blocked`: 라이선스, 비밀값, 해시 불일치 등 차단 사유
  - `failed`: 일시적 오류
  - `excluded`: 관리자 제외/철회
- 동일 ID 다른 소스 충돌 감지
- 중복 키, 0건, 5001+ 건 처리
- 테이블 출력 및 요약 출력 함수

#### 2. CLI `inventory` 서브명령 (`packages/cli/src/interface.ts`)
- `--catalog <path>`: 로컬 catalog.json 경로 (기본: packages/registry/catalog.json)
- `--feed <path>`: 로컬 feed.json 경로 (선택)
- `--remote-url <url>`: 원격 피드 URL에서 직접 가져오기
- `--json`: 기계 판독 가능한 JSON 출력
- 실행 예:
  ```bash
  skillbrew inventory --catalog packages/registry/catalog.json --remote-url https://skillbrew.slothprogrammer.cloud/api/registry
  skillbrew inventory --catalog packages/registry/catalog.json --remote-url https://skillbrew.slothprogrammer.cloud/api/registry --json
  ```

#### 3. 인벤토리 테스트 (`packages/registry/scripts/inventory.test.mts`)
- 11개 테스트 케이스 모두 통과:
  - exact match → published
  - local only → ready
  - remote only → excluded
  - version match, digest mismatch → review
  - version diff → review
  - same id different sources → conflict
  - duplicate local keys counted
  - 0 items
  - 5001+ items
  - table formatting
  - summary formatting

#### 4. 아티팩트 빌드 파이프라인 (`packages/registry/scripts/build-artifacts.mts`) ✅ **완료**
- 실행 ID, 카탈로그 해시, 소스별 커밋 SHA 기록 구조
- GitHub에서 고정 SHA로 파일 수집 로직 (sourceRevision, sourcePath 사용)
- Definition.parse → release → verifyArtifact → preview → canDistribute 검증 파이프라인 구조
- 결과 출력: runs/<runId>/summary.json, items.ndjson, plan.json
- 아티팩트 저장: artifacts/sha256/<digest>.json
- **실행 결과**: 7,183개 입력 → ready 4,406개, review 570개, excluded 2,207개 (awesome-remote-mcp), plan.json에 4,406개 게시 후보 생성

#### 5. 카탈로그 강화 스크립트 (`packages/registry/scripts/enhance-catalog.mts`) ✅ **완료**
- 기존 catalog.json 7,183개 항목에 sourceRevision, sourcePath, 추가 파일 메타데이터 추가
- GitHub API로 커밋 SHA 조회 시도 (rate limit 시 branch name 폴백)
- raw.githubusercontent.com으로 추가 파일 수집 (references 등)

#### 5. D1 마이그레이션 (`apps/web/migrations/0004_catalog_pipeline.sql`) ✅ **완료**
- catalog_runs: 빌드 실행 이력
- catalog_run_items: 실행별 아이템 처리 결과
- catalog_artifact_locations: 아티팩트 저장 위치 (R2/local)
- catalog_publish_queue: 게시 대기열
- catalog_run_events: 실행 감사 로그
- 로컬 D1 적용 검증 완료

#### 6. R2 바인딩 (`apps/web/wrangler.jsonc`) ✅ **완료**
- R2_ARTIFACTS 바인딩 추가 (skillbrew-artifacts 버킷)

#### 7. v3 페이지네이션 API (`apps/web/app/api/v3/registry/`) ✅ **완료**
- `GET /api/v3/registry?channel=stable&limit=200&cursor=...` - 활성 릴리스 페이지 조회
- `GET /api/v3/registry/history?channel=stable&limit=200&cursor=...` - 이력 조회
- `GET /api/v3/registry/withdrawn?channel=stable&limit=200&cursor=...` - 철회 목록 조회
- 스냅샷 기반 커서 페이지네이션 (불변 스냅샷 ID로 일관성 보장)
- 캐시 헤더 및 스냅샷 ID 헤더 포함

#### 8. 카탈로그 동기화 스크립트 개선 (`packages/registry/scripts/sync-catalog.mts`) ✅ **완료**
- 소스별 커밋 SHA 기록 (fetchBranchCommit)
- 소스 파일 원본 수집 (collectFilesForPath)
- sourceRevision, sourcePath 필드 추가
- GitHub API rate limit 시 branch name 폴백

### 📊 현재 인벤토리 상태 (catalog.json 7,183개 vs 운영 stable 6개)

| 상태 | 개수 | 비고 |
|---|---|---|
| published | 0 | 키·버전·digest 완전 일치 없음 |
| ready | 4,406 | 빌드 성공, 게시 대기 (build-artifacts 결과) |
| review | 570 | MCP/hook/권한 있는 항목 등 검토 필요 |
| blocked | 0 | - |
| failed | 0 | 파일 fetch 실패 항목은 excluded로 처리 |
| excluded | 2,207 | awesome-remote-mcp (원격 MCP 목록) |

**build-artifacts 실행 결과 (run_adae0567ad8e77f5)**:
- Total: 7,183
- Ready: 4,406 (게시 후보)
- Review: 570 (MCP, hook, 권한 있는 항목)
- Excluded: 2,207 (awesome-remote-mcp 원격 MCP 목록)
- Plan.json: 4,406개 게시 후보 생성

**충돌 항목**: 102개 (동일 ID 다른 소스)
- 예: agent:code-reviewer (ecc, voltagent-subagents, claude-plugins-official, wshobson-agents, addyosmani-agent-skills, claude-code-best-practice)
- 예: mcp:playwright (ecc, claude-plugins-official, ui-ux-pro-max-skill, claude-code-best-practice)

### ⏳ 미완료 작업 (v0.3.8 나머지)

1. **CLI v3 클라이언트**: 페이지 조회 대응 (`packages/cli/src/engine/catalog.ts` 등)
2. **Web v3 클라이언트**: 카탈로그 UI에서 v3 API 사용
3. **운영 배포**: D1 마이그레이션 원격 적용, R2 버킷 생성, 첫 패키지 게시

---

## v0.3.9 — 호환성 검증과 운영자 검토 (대기)

### 예정 작업
1. 호스트별 능력표 실제 렌더러 연결
2. 격리된 HOME/프로젝트에서 CLI 실행 테스트
3. 관리자 일괄 검토 UI (필터, 버전 비교, 승인/거부, 재시도, 긴급 중단)
4. 미게시 항목 설치 가능 여부 구분, 로컬 소스 우선순위 유지

---

## v0.4.0 — 정기 동기화와 운영 전환 (대기)

### 예정 작업
1. GitHub Actions 수동/정기 실행 워크플로 (catalog-sync.yml)
2. Linux/macOS/Windows 실 설치 테스트
3. 베타 → 스테이블 단계적 확대
4. 운영 자동화: 중단 방법, 복구 담당자, 다음 검토 항목 기록

---

## 검증 현황

| 검증 항목 | 상태 | 비고 |
|---|---|---|
| `pnpm -r typecheck` | ✅ 통과 | 4개 워크스페이스 |
| `pnpm --filter @skillbrew/registry test` | ✅ 통과 | 3개 테스트 + 11개 인벤토리 테스트 |
| `pnpm --filter @skillbrew/web test` | ✅ 통과 | 39개 테스트 (auth refactor 포함) |
| `pnpm --filter @skillbrew/cli test` | ✅ 통과 | 44개 테스트 (inventory 명령 포함) |
| `git diff --check` | ✅ 통과 | trailing whitespace 없음 |
| CLI `inventory` 명령 수동 검증 | ✅ 통과 | 테이블/JSON 출력 모두 정상 |
| `build-artifacts.mts` 실행 | ✅ 통과 | 4,406개 ready, plan.json 생성 |
| D1 마이그레이션 로컬 적용 | ✅ 통과 | 0004_catalog_pipeline.sql 적용 완료 |
| v3 API 라우트 타입체크 | ✅ 통과 | 라우트 컴파일 성공 |

---

## 다음 실행할 첫 명령

```bash
# CLI v3 클라이언트 구현
# packages/cli/src/engine/catalog.ts 수정: v3 API 페이지네이션 지원

# 운영 배포 (승인 후)
pnpm --filter @skillbrew/web exec wrangler d1 migrations apply skillbrew-db --remote
pnpm --filter @skillbrew/web deploy:cf
```

---

## 운영 배포 승인 필요 범위

- [ ] D1 마이그레이션 적용 (원격)
- [ ] R2 버킷 생성 및 바인딩
- [ ] GitHub Actions 워크플로우 배포
- [ ] 스테이징 환경에서 첫 패키지 게시
- [ ] 프로덕션 stable 채널 확대

현재까지의 모든 구현은 로컬/독립적으로 검증 가능하며, 운영 쓰기 권한이 필요한 단계는 별도 승인 후 진행 예정.