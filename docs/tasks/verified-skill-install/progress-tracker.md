# 스킬 설치 검증

2026-12-28, main 21dff9dc 기반의 미커밋 개발 빌드. 이전 결과는 [기존 비교](../compact-search/progress-tracker.md), 이번 측정값은 [원자료](measurements.json)에 있다.

## 결과

| 스킬 | 이전 | 수정 후 | 검증 |
|---|---|---|---|
| terraform-test | 미게시 | 설치 | 원본 4개와 라이선스 |
| terraform-style-guide | 미게시 | 설치 | 원본 2개와 라이선스 |
| terraform-stacks | 미게시 | 설치 | 원본 7개와 라이선스 |
| django-security | 설치 | 설치 | 기존 레지스트리 파일과 설치 상태 |

각 스킬마다 독립된 HOME과 임시 프로젝트에서 Codex를 대상으로 실행했다. search, info, add --dry-run, 승인 계획 적용, list 명령별 소요 시간 합계의 중앙값은 4,071.5ms다. 사용자 승인 대기 시간은 제외했다. 스킬 호출과 모델의 자율 선택 능력은 측정하지 않았다.

HashiCorp 원본은 [고정 커밋](https://github.com/hashicorp/agent-skills/tree/5e30fa5c867ba6777c37e4206babfd08049c396f)이다. 각 스킬 디렉터리와 루트 라이선스를 읽어 설치 파일의 경로와 바이트를 비교했다. django-security는 전과 같은 SKILL.md 해시를 확인했다. GitHub 최신본과의 동일성은 확인하지 않았다.

## 원인과 검증

정적 카탈로그에 있는 항목이 게시 피드에는 없었다. 설치 경로가 있는 후보만 고를 수 있도록 --with-route를 추가했다. GitHub 경로는 CLI에 포함된 고정 커밋과 파일 해시가 있는 문서형 스킬로 제한했다. 새 다운로드에는 배포 중단 여부 확인이 필요하다. 파일 해시와 패키지 digest, 보안 검사, 계획별 신뢰 승인을 적용한다.

처음에는 SKILL.md만 비교해 누락된 참고 문서를 발견하지 못했다. 동기화와 빌드가 하위 문서와 개별 라이선스 경로를 보존하도록 수정했다. GitHub 브랜치 응답의 SHA 추출과 엄격한 스키마에 수집 전용 속성이 들어가는 문제도 수정했다. 보안 검사에서 변수 접근과 BACKOFF를 잘못 차단하던 패턴에 회귀 테스트를 추가했다.

격리한 임시 복사본에서 고정 커밋의 로컬 Git 파일을 GitHub 응답으로 사용해 16개 항목을 다시 생성했다. 16개 모두 카탈로그 digest가 일치하고 verifyArtifact를 통과했다. 보안 분류는 준비 10, 검토 5, 차단 1이다. terraform-stacks는 지속성 관련 문구로 검토 대상이며 aws-ami-builder는 자격증명 경로 탐지로 차단됐다. 운영 게시 작업은 하지 않았다.

## 재검증

저장소 루트에서 실행한다.

```sh
pnpm --dir packages/registry typecheck
pnpm --dir packages/cli typecheck
pnpm --dir packages/cli test
node packages/cli/test/search-benchmark.mjs packages/cli/dist/index.js --compact --with-route
node packages/cli/dist/index.js search "terraform test" --compact --with-route --limit 1 --offline --json
```

CLI 테스트 52개와 레지스트리 테스트 53개 통과. 설치 경로 필터를 사용한 24개 고정 질의의 1위 ID 정규식 일치율은 24/24, 중앙값 199ms, P95 238ms였다. 설치 성공률로 환산할 수 없다.

## 남은 범위

전역 CLI와 기존 호스트 등록 파일은 갱신하지 않았다. 현재 저장소의 메타 스킬은 하드링크이며 기록된 해시와 달라 이 경로에서 list가 차단된다. 기존 파일과 수정 내역을 보존한 상태로 별도 등록 복구가 필요하다. 추가 공급원은 원본 고정과 전체 파일 검증 후 범위를 확장한다.
