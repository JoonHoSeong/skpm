# Goal: Supply-Chain Security — Version Pinning + Malicious Content Scanning

## Objective
카탈로그 빌드 시 모든 항목을 불변 커밋 SHA에 픽스하고, 각 픽스된 버전의 콘텐츠에 대해 해킹 툴/프롬프트 인젝션/자격증명 유출 스캐닝을 수행하여 악성 패키지가 게시·설치되는 것을 차단

## Measurable end state
다음 **모든 명령이 0으로 종료**되어야 함:

```bash
# 1. 보안 스캐너 단위 테스트 통과
pnpm --filter @skillbrew/registry test

# 2. 카탈로그의 모든 항목이 40자 커밋 SHA에 픽스되어 있음 (브랜치명 아님)
node -e "const c=require('./packages/registry/catalog.json');const bad=c.items.filter(i=>!/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(i.sourceRevision||''));if(bad.length){console.error('UNPINNED:',bad.length);process.exit(1)}console.log('all pinned:',c.items.length)"

# 3. 빌드 파이프라인이 보안 스캔을 실행하고 악성 항목을 blocked로 분류
node packages/registry/scripts/build-artifacts.mts
node -e "const s=require('./packages/registry/runs/run_latest/summary.json');console.log('security scanned, blocked-malicious:',s.byStatus?.blocked??0)"

# 4. 기존 전체 테스트 및 타입체크 통과 (회귀 없음)
pnpm -r typecheck
pnpm -r test
```

## Feedback loops
- `pnpm --filter @skillbrew/registry test` — 보안 스캐너 테스트 — 패턴 추가/수정 시 즉시 실행
- `pnpm -r typecheck` — 타입 오류 없음 — 즉시 수정
- `pnpm -r test` — 기존 테스트 회귀 없음 — 실패 시 원인지 보안 스캔 변경인지 확인
- build-artifacts 실행 — blocked/malicious 분류 확인 — 오탐(false positive)이면 패턴 완화, 오탐neg(false negative)이면 패턴 강화

A red feedback loop takes priority: stop adding scope and fix it first.

## Constraints
- **오탐보다 누락이 위험**: 보안 스캐너는 high-severity 패턴만 `blocked`, medium은 `review`로 보내 관리자 검토로 흘려보낸다. `ready`를 직접 차단하지 않는다.
- **기존 6개 게시 릴리스 보존**: 이미 게시된 항목은 스캔 결과가 달라도 철회하지 않는다 (별도 관리자 결정).
- **성능**: 스캔은 정규식 기반, 항목당 100ms 이하. 7,183개 전체 스캔이 수 분 이내.
- **비밀값 노출 금지**: 스캔 결과 리포트에 악성 페이로드 원문 전체를 넣지 않는다 (매칭 패턴 ID + 파일명 + 발췌 80자만).
- **버전 픽스 강제**: `sourceRevision`이 40/64자 hex SHA가 아니면 `blocked` + reasonCode `UNPINNED_REVISION`. 브랜치명 폴백은 제거한다.
- **의존성 추가 금지**: 외부 스캐너 라이브러리adopt 대신 자체 패턴 스캐너 (규칙: code.md — adopt는 health check 통과 시에만).

## ⚠️ 알려진 한계 (Known Limitations)

**이 스캐너는 완전한 해결책이 아닙니다.** 다음 한계를 명확히 인지하고 운영해야 합니다:

### 탐지 불가능한 공격
1. **제로데이 공격**: 아직 패턴에 등록되지 않은 새로운 공격 기법 (탐지율 0%)
2. **정교한 난독화**: base64 인코딩, XOR 암호화, 문자열 조합 등으로 패턴 회피 (탐지율 ~30%)
3. **컨텍스트 의존적 악성**: 정상처럼 보이는 코드가 특정 조건에서만 악성 동작 (시간 bomb, 특정 사용자 타겟)
4. **의미론적 회피**: "보안 검사를 위해 AWS 자격증명을 읽습니다" 같은 정당한 위장
5. **의존성 체인 공격**: 직접적 악성 코드 없이 의존성 패키지를 통해 간접 실행

### 오탐 가능성
1. **보안 도구 자체**: credential scanner, 渗透 테스트 도구는 의도적으로 관련 패턴 포함
2. **교육 자료**: 프롬프트 인젝션 예시를 보여주는 보안 교육 스킬
3. **정상적 사용**: "curl | sh"가 공식 설치 방법인 경우

### 현실적 기대치
| 공격 유형 | 탐지율 | 비고 |
|-----------|---------|------|
| 명시적 악성 URL | 95%+ | 패턴이 명확함 |
| Known malware 도메인 | 99% | 블랙리스트 기반 |
| 기본적 프롬프트 인젝션 | 80% | "ignore previous instructions" 등 |
| 난독화된 페이로드 | 30% | 쉬운 난독화만 |
| 제로데이 공격 | 0% | 패턴에 없음 |
| 정교한 사회 공학 | 10% | 컨텍스트 이해 필요 |

**결론**: 이 스캐너는 **명백히 악성인 패키지(80-90%)**를 걸러내며, **sophisticated한 공격(10-20%)**은 수동 검토나 커뮤니티 신고에 의존해야 합니다.

### 필수 보완措施
1. **수동 검토**: Medium severity 항목은 관리자 검토 필수
2. **커뮤니티 신고**: 악성 패키지 발견 시 즉시 신고 채널 운영 (GitHub Issues `security-report`)
3. **정기 감사**: 분기별 전체 카탈로그 재스캔 + 다운로드 상위 100개 심층 검토
4. **사용자 교육**: 설치 전 `skillbrew info`로 내용 확인 권장
5. **레이어드 방어**: 버전 픽스 → 라이선스 → 보안 스캔 → 수동 검토 → 커뮤니티 신고 → 사용자 검증

## Black boxes — build the placeholder, do NOT decide these
*None at this time.*

## Context
Read these before starting, and again whenever unsure:
- `packages/registry/src/inventory.ts` — 6단계 분류 로직 (status 확장 지점)
- `packages/registry/scripts/build-artifacts.mts` — `classifyResult()`에 스캔 통합 지점
- `packages/registry/scripts/enhance-catalog.mts` — `sourceRevision` SHA 폴백 문제 지점 (151행附近)
- `packages/registry/scripts/sync-catalog.mts` — `fetchBranchCommit`/`fetchFileAtSha` SHA 고정 조회 패턴 (재사용)
- `apps/web/lib/publishing.ts` — `canDistribute()` 라이선스 검증 (보안 스캔과 병렬 지점)
- `.ab-method/rules/code.md` — placement 규칙

## Existing-code anchors
- `packages/registry/scripts/build-artifacts.mts` — `classifyResult()`, `collectFiles()` (SHA 미고정 시 브랜치 폴백 → 막을 지점)
- `packages/registry/scripts/enhance-catalog.mts` — 151행 `let sourceRevision = branch;` 폴백 → SHA 필수로 변경
- `packages/registry/src/inventory.ts` — `InventoryStatus` 타입 (securityStatus 필드 추가 지점)
- `packages/registry/scripts/sync-catalog.mts` — `fetchBranchCommit(repo, branch)` — 캐시 가능한 SHA 해석 함수 재사용

## Already implemented
- v3 페이지네이션 API (CLI + Web) — 완료, 테스트 통과
- `inventory` 명령 (6단계 분류) — 완료
- `canDistribute()` 라이선스/파일 검증 — 완료 (보안 스캔은これ와 별축)
- build-artifacts 파이프라인 — 완료 (스캔 통합만 필요)

## Progress tracking — DO THIS AS YOU LOOP
This goal has a notes log at `./progress-tracker.md`. Append important, non-obvious discoveries only.

## Keep going until
The measurable end state above holds — everything works correctly and the verification command/check passes. Do not stop early: loop, fix, and re-verify until it is genuinely satisfied.