# Skillbrew v0.4.0 구축 및 운영 계획

기준일 2026-12-23 · 기준 커밋 `21dff9dc` · CLI 0.3.7
이 문서는 구현 제안이다. 아래에서 ‘신규’로 표시한 명령, API, 테이블, 워크플로는 구현 후 사용한다. 작업을 위임할 때는 같은 폴더의 [구현 프롬프트](Skillbrew-v0.4.0-Agent-Prompt.md)를 함께 전달한다.

## 1. 완료 기준과 현재 위치

새 컴퓨터에서 패키지를 검색한 사용자가 설치 가능한 호스트, 필요한 권한과 게시 상태를 확인하고, 검증한 버전을 설치·업그레이드·제거할 수 있어야 한다. 운영자는 누락된 항목의 원인과 재처리 방법을 확인할 수 있어야 한다.

| 기준 시점의 유형 | Skill | Agent | MCP | Rule | Command | Hook | 합계 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 검색 카탈로그 | 3,141 | 982 | 2,299 | 378 | 319 | 64 | 7,183 |

32개 소스에서 수집한 7,183개 키 중 운영 stable과 일치한 키는 Notion 스킬 4개다. 운영에 별도로 게시한 skillbrew-reviewer와 cloudflare-documentation은 검색 스냅샷에 없었다. 따라서 당시 **stable과 키가 겹치지 않는 검색 항목은 7,179개**다. 번들, 로컬 소스, 레거시 경로로 설치 가능한 항목도 있으므로 이 수치를 설치 실패 건수로 쓰지 않는다. 키가 같아도 버전과 digest 일치 여부는 별도로 검사한다.

### 작업 시작 시 다시 집계하기

저장소 루트에서 아래 읽기 전용 명령을 실행한다. 공개 API 접근에는 네트워크가 필요하다. v3 도입 후에는 모든 페이지를 읽는 집계기로 교체한다.

```sh
git status -sb
git rev-parse HEAD
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';
const items=JSON.parse(readFileSync('packages/registry/catalog.json','utf8')).items;
const res=await fetch('https://skillbrew.slothprogrammer.cloud/api/registry');
if(!res.ok) throw Error('Registry HTTP '+res.status);
const feed=await res.json();
const key=x=>[x.source,x.kind,x.id].join(':');
const index=new Map(items.map(x=>[key(x),x]));
const stable=feed.releases.filter(x=>x.channel==='stable');
const common=stable.filter(x=>index.has(key(x)));
console.log({sources:new Set(items.map(x=>x.source)).size,rows:items.length,
  unique:index.size,duplicates:items.length-index.size,stable:stable.length,
  overlap:common.length,onlyCatalog:index.size-common.length,
  onlyStable:stable.length-common.length,
  exact:common.filter(x=>index.get(key(x)).digest===x.digest).length});
JS
```

### 구현 지점

| 경로 | 현재 역할과 작업 방향 |
|---|---|
| `packages/registry/catalog-sources.json`, `scripts/sync-catalog.mts` (registry 패키지 기준) | 소스 유형별 수집기를 재사용한다. 현재는 대표 번들과 검색 메타데이터만 남기므로 파일 본문이 있는 시점에 패키지 생성 단계를 분리한다. |
| `packages/registry/src/{contracts,artifact,hosts,adapters}.ts` | Definition, Manifest, release, verifyArtifact, 호스트별 변환과 설정 병합을 공통으로 사용한다. |
| `apps/web/lib/{imports,publishing,catalog,catalog-api}.ts` | 가져오기, preview, canDistribute, 권한·동시성 검사, 게시와 중단을 재사용한다. |
| `apps/web/migrations/0002_catalog.sql`, `apps/web/wrangler.jsonc` | D1의 기존 릴리스 이력을 유지하고 신규 테이블과 비공개 R2 바인딩을 추가한다. |
| `apps/web/app/api/registry/`, `apps/web/components/catalog/` | v2 호환 경로, 신규 조회 API, 관리자 검토 화면을 구현한다. |
| `packages/cli/src/engine/{catalog,resolver,network,planner,transaction}.ts` | 검색과 설치 경로를 구분하고 다운로드 검증, 권한 검토, 원자적 설치와 복구를 유지한다. |
| `.github/workflows/{ci,publish,deploy-web}.yml` | 기존 CI와 배포를 유지한다. 별도 카탈로그 작업을 추가한다. 현재 main 푸시는 웹 운영 배포, cli-v* 태그는 npm 발행을 실행한다. |

## 2. v0.3.8 — 전체 수집, 패키징, 제한된 첫 게시

**완료 조건**은 고정한 입력의 모든 키를 집계하고, 승인된 소량의 패키지를 스테이징에서 게시한 뒤 빈 홈의 CLI로 설치·제거하는 것이다. 운영 전체 전환은 v0.4.0에서 한다.

### 2.1 재현 가능한 수집기

1. 신규 `packages/registry/scripts/build-artifacts.mts`에서 실행 ID, 입력 카탈로그 해시, 소스별 커밋 SHA, 수집기 버전을 기록한다. 브랜치는 실행 시작 시 SHA로 고정한다. 트리와 파일을 같은 SHA에서 읽고 트리 잘림을 검사한다.
2. 원본 경로, 필수 참조, LICENSE·NOTICE, 스크립트와 리소스를 함께 수집한다. 실제 Notion log-work의 references와 scripts 누락을 회귀 테스트로 삼는다. 심볼릭 링크, 경로 탈출, 대소문자 충돌, 비밀 파일, 인코딩 오류를 거부한다. 바이너리를 임의 변환하지 않는다.
3. Definition.parse → release → verifyArtifact → preview → canDistribute 순서로 검사한다. 서버와 CLI가 같은 정규화 함수를 사용한다. 번역·실행 시각처럼 매번 바뀌는 값을 패키지 본문에 넣지 않는다. 같은 키·버전에 다른 digest가 나오면 발행을 거부하고 새 버전으로 검토한다.
4. 기존 한도를 검사한다. 파일당 512 KiB, 파일 집합당 1 MiB·100개, 직렬화한 Definition은 1,500,000바이트, CLI 아티팩트 응답은 2 MiB다. 초과 항목은 사유와 실제 크기를 남기고 보류한다.
5. 소스 실패 시 기존 게시본을 유지한다. 실패를 원본 삭제로 해석하지 않는다. 동일 SHA 재시도와 체크포인트 재개를 지원한다. 수집 중 외부 스크립트, MCP 프로세스, 설치 훅을 실행하지 않는다.

### 2.2 전수 집계와 판정

신규 실행 결과는 `runs/<runId>/summary.json`, `items.ndjson`, `plan.json`으로 분리하고 Git에는 샘플만 둔다. 원본 본문과 비밀값을 로그에 넣지 않는다. 각 행에 key, sourceRevision, sourcePath, version, digest, status, reasonCode, eligibleTargets, attempts를 기록한다.

| 최종 판정 | 처리 |
|---|---|
| published | 현재 stable과 키·버전·digest가 같고 다운로드 검증이 통과했다. |
| ready | 필수 검증을 통과했고 게시를 기다린다. |
| review | 권한 확대, 실행 코드, 외부 접속, 모델·도구 제약 변경 등을 검토한다. |
| blocked | 라이선스 불명확, 비밀값, 해시 불일치, 원본 손상, 지원 대상 없음 등을 해결해야 한다. |
| failed | 재시도 후에도 남은 일시적 오류다. 소스와 실패 지점을 기록한다. |
| excluded | 관리자가 제외했거나 철회한 키다. 명시적 복원 전까지 자동 재게시하지 않는다. |

한 스냅샷의 고유 키마다 최종 판정은 하나다. 여섯 상태의 합과 입력 고유 키 수가 같아야 한다. 소스 수집이 불완전하면 이전 키에 실패 사유를 연결하고 실행을 부분 실패로 표시한다. 신규 발견, 삭제 후보, 중복 원본과 운영에만 있는 항목은 별도 집계한다. 전체 처리율, 실제 게시율, 설치 검증률을 나누고 분모를 표시한다.

### 2.3 저장과 게시

- 신규 D1 마이그레이션으로 실행, 항목, 객체 위치를 기록한다. 예시 이름은 `catalog_runs`, `catalog_run_items`, `catalog_artifact_locations`다. 실행별 키와 객체 digest에 유일성 제약을 둔다. 기존 draft 상태와 수집 상태를 섞지 않는다.
- 비공개 R2에 정규화한 Definition JSON을 `artifacts/sha256/<digest>.json`으로 저장한다. 처음에는 기존 D1 본문을 유지해 두 저장소의 읽기 결과를 비교한다. 이후 대형 객체의 본문을 R2로 옮기려면 `catalog_objects.body NOT NULL`, 외래 키, 초안 조회와 변경 경로까지 함께 이관한다. 기존 열에 빈 문자열을 채우지 않는다.
- 객체 업로드 → 재조회 및 해시 확인 → 기존 게시 서비스에서 관리자 권한·rev·digest·의존성·철회 상태 재검사 → D1 batch로 버전·채널·감사 기록 반영 순서를 지킨다. R2와 D1은 단일 트랜잭션으로 취급하지 않는다. 실패하면 기존 활성 버전을 보존한다. 참조 없는 객체는 유예 기간 후 별도 정리한다.
- 다운로드는 Worker가 게시와 철회 상태를 확인한 뒤 허용한다. 임의 digest로 비공개 초안에 접근할 수 없어야 한다. R2 오류나 해시 불일치 때는 검증된 동일 digest의 D1 사본만 사용한다.
- 신규 명령은 `inventory`, `build`, `verify`, `plan`, `publish`, `resume`, `report`로 나눈다. 기본 실행은 운영 쓰기 없이 끝낸다. 게시에는 환경, 실행 ID, 승인한 계획 해시, 최대 건수를 받는다. 계획이 달라지면 중단한다.

### 2.4 5,000개 상한 해소

v2 Feed의 releases, history, withdrawn은 각 5,000개 제한이 있고 CLI 인덱스는 16 MiB까지 읽는다. 현재 D1 조회부터 전체 배열을 만들기 때문에 응답만 잘라서는 해결되지 않는다.

- 신규 `GET /api/v3/registry?channel=stable&limit=200&cursor=...`는 snapshotId, items, nextCursor를 반환한다. 불변 스냅샷과 정렬된 키를 사용한다. 이력과 철회 목록도 페이지로 나누고, 설치 직전 활성 상태를 재확인한다.
- CLI는 모든 페이지 검증 후 임시 캐시를 교체한다. 순환 커서, 중복 키, 스냅샷 변경, 일부 페이지 실패 시 직전 정상 캐시를 유지한다. 온라인 검증 실패를 몰래 오프라인 설치로 바꾸지 않는다.
- v2는 기존에 제공한 릴리스와 그 철회 정보가 보이는 호환 목록으로 유지한다. v3 전용 항목은 구버전에 업그레이드 안내를 제공한다. 웹 관리자·공개 목록도 전수 Feed 의존을 제거한다. 상한을 초과할 때까지 기다리지 말고 전환 전에 호환 테스트를 통과시킨다.
- 시험 데이터로 0, 1, 4,999, 5,000, 5,001, 7,183개와 16 MiB 초과 사례를 검증한다. 기존 0.3.7에서 게시한 6개와 철회 동작이 유지돼야 한다.

## 3. v0.3.9 — 호환성 검증과 운영자 검토

1. `compatibility(kind,target,scope)`와 실제 렌더 결과에서 지원표를 생성한다. 호스트 버전, OS, 프로젝트·전역, 전송 방식, 설치 경로, 검증 단계와 일시를 표시한다. 메타데이터만으로 실제 호출 성공을 표시하지 않는다.
2. 기준 범위는 스킬 16개 호스트, 제약 없는 에이전트 8개, MCP 11개다. Hermes 스킬은 전역 전용이다. Claude MCP는 프로젝트 전용이고 Cline CLI·Copilot CLI·Antigravity MCP는 전역 전용이다. 변경 전 현재 hosts.ts와 각 호스트 공식 문서를 다시 확인한다.
3. JSON과 TOML의 기존 서버·주석·사용자 수정 보호, 동일 키 충돌, 여러 서버 중 하나만 제거, 권한 확대, 지원하지 않는 SSE, 누락된 환경변수, 공유 경로와 Windows 경로를 테스트한다. 제약을 보존하지 못하는 에이전트는 자동 변환하지 않는다.
4. MCP는 URL, 명령, 인자, 환경변수 이름, 데이터 전송 대상을 검토한다. 실사용 비밀값을 배포하지 않는다. 외부 서버의 서비스 이용 권한과 설정 파일의 배포 권한을 구분한다. 훅과 실행 파일은 별도 검토하고 사용자 설치 시에도 신뢰 승인을 유지한다.
5. 관리자 화면에 유형·출처·위험·상태 필터, 버전 비교, 변경 파일·권한·라이선스 근거, 선택 승인, 거부 사유, 실패 재시도와 긴급 중단을 추가한다. 일괄 승인 대상은 선택 시점의 키·버전·digest·rev로 고정한다. 동시 변경 항목은 건너뛰고 결과를 반환한다.
6. 검색 결과에 설치 가능, 미게시, 검토 중, 지원 불가, 철회를 구분한다. 로컬 소스 우선순위를 유지하고 원격 출처로 자동 전환하지 않는다. 명시적으로 호환되지 않는 대상을 섞어 설치하면 파일 쓰기 전에 전체 요청을 거부한다.

**통과 기준**은 승인하지 않은 항목 게시 0건, 기존 설정 손실 0건, 중복 실행에 따른 신규 버전 0건이다. 게시 후보별 설치 검증 결과와 미검증 사유가 관리자 화면과 보고서에서 일치해야 한다.

## 4. v0.4.0 — 정기 동기화와 운영 전환

### 단계별 배포

| 순서 | 실행 | 다음 단계 조건 |
|---|---|---|
| 1 | 기존 배포 버전과 D1 복구 지점, 활성 채널 목록을 저장한다. 스테이징과 운영 바인딩을 분리한다. | 스테이징에서 복구 훈련 성공 |
| 2 | 신규 스키마와 호환 읽기 경로를 먼저 배포하고 쓰기 기능은 꺼 둔다. | 기존 6개 다운로드 및 0.3.7 회귀 통과 |
| 3 | v3 지원 CLI와 관리자 UI를 먼저 검증한다. | 캐시 재개, 철회, 구버전 호환 통과 |
| 4 | 전체 입력을 읽기 전용으로 처리하고 예외를 검토한다. | 누락·중복 판정 0건, 승인 계획 고정 |
| 5 | 승인된 후보 중 유형별 소량을 beta에 게시한다. | 실물 다운로드·해시·설치·제거 검증 성공 |
| 6 | stable에 10개, 100개, 이후 제한된 배치 크기로 확대한다. | 배치별 지표 확인, 실패 시 다음 배치 정지 |
| 7 | 수동 실행을 먼저 검증한 뒤 정기 실행을 켠다. | 연속 두 번 실행해 변경 없는 입력의 재게시 0건 |

신규 `.github/workflows/catalog-sync.yml`은 수동 실행과 주간 일정을 지원한다. 수집·검증 작업은 읽기 전용이며 검증 결과와 계획 해시를 산출한다. 게시 작업은 보호된 환경에서 필요한 리소스에만 접근한다. 동일 채널 중복 실행을 잠그고 실행 중인 게시를 강제 취소하지 않는다. 외부 PR과 외부 패키지 코드를 운영 자격증명과 함께 실행하지 않는다.

자동 게시 정책은 검토한 출처, 허용 라이선스와 유형, 권한 불변, 검증 통과를 모두 만족할 때만 적용한다. 신규 출처, 실행 코드, 외부 접속 변경, 권한 확대와 라이선스 변경은 수동 검토로 보낸다. HTTP 429·5xx는 Retry-After 또는 지수 백오프와 무작위 지연으로 제한 재시도한다. 실패한 항목만 재개하고 원본 삭제는 확인 전까지 삭제 후보로 남긴다. 사용자 머신의 설치 버전은 명시된 업데이트 정책과 pin을 따른다.

### 검증 명령과 장애 대응

현재 저장소에서 실행 가능한 기준 명령이다. CI와 같은 pnpm 9.15.0과 Node.js 22 또는 24를 사용한다. 의존성이 이미 준비됐다면 설치 단계를 생략한다.

```sh
pnpm install --frozen-lockfile
pnpm -r typecheck
pnpm --filter @skillbrew/registry test
pnpm --filter @skillbrew/web test
pnpm --filter @skillbrew/cli test
git diff --check
```

실제 배포 후보 tarball을 빈 홈과 빈 프로젝트에 설치한다. Windows, macOS, Linux에서 검색 → 계획 검토 → 승인한 계획 적용 → 재설치 무변경 → 업데이트 → 제거 → 사용자 파일 비교를 실행한다. 버전 고정, 오프라인 재사용, 네트워크 단절, 깨진 객체, 철회와 중간 쓰기 실패도 포함한다. 실제 호스트가 없는 경우 파일 검증과 런타임 검증을 분리한다. 로그인, 프로젝트 신뢰, OAuth가 필요하면 우회하지 않는다.

| 이상 징후 | 즉시 조치와 복구 |
|---|---|
| 해시 불일치, 비공개 본문 노출, 사용자 설정 손실 | 게시 작업과 해당 다운로드를 중단한다. 영향 키와 버전을 기록하고 의존 패키지를 확인한다. |
| 잘못된 stable 게시 | 기존 서비스의 withdraw·stopPublic 절차를 따른다. 정상 본문을 새 패치 버전으로 검증 후 재게시한다. 기존 버전의 본문을 바꾸지 않는다. |
| R2 업로드 후 D1 반영 실패 | 이전 채널을 유지하고 동일 실행 ID로 누락 단계만 재개한다. 참조 중인 객체를 삭제하지 않는다. |
| 신규 API 또는 Worker 오류 | 신규 쓰기를 중단하고 호환 읽기 경로 또는 직전 배포로 전환한다. D1 전체 복원은 별도 승인 및 이후 정상 쓰기 보존 계획이 필요하다. |
| CLI 회귀 | 자동 업데이트와 승격을 중단한다. 검증된 버전으로 복귀하고 수정 패치를 새 버전으로 발행한다. |

운영 보고서에는 실행 ID, 기준 SHA, 입력·성공·실패·보류 건수, 사유별 상위 항목, 변경된 권한, 배치별 시간, 다운로드 오류, 저장량과 요청 수, 승인자, 복구 지점, 다음 재처리 대상을 남긴다. 비용은 최초 전수 실행의 실측치와 변경분 실행을 나눠 산정한다.

## 5. 최종 인수 체크리스트

- [ ] 모든 입력 키의 판정과 근거가 있으며 누락된 소스가 숨겨지지 않는다.
- [ ] 게시 가능한 승인 항목은 모두 실제 설치되고, 보류 항목은 사유와 조치가 보인다.
- [ ] 5,000개 초과, 16 MiB 초과, 구버전 호환, 철회, 롤백 테스트가 통과한다.
- [ ] 세 운영체제의 자동화 결과와 실제 호스트 인식·호출 증거를 구분해 첨부했다.
- [ ] npm 버전·Git 태그·커밋·다운로드 해시가 일치하며 신규 머신에서 설치 안내를 재현했다.
- [ ] 운영 자동화의 중단 방법, 복구 담당자, 다음 검토 항목을 기록했다.

기존 운영 가이드는 저장소의 `docs/DEPLOYMENT.md`에서 확인한다. 이 계획의 버전 구분, R2 채택, 배치 크기와 주간 주기는 제안값이며 실제 부하와 운영 승인 범위에 맞춰 조정한다.
