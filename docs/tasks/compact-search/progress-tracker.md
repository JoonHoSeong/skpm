# Skillbrew 검색 및 설치 실측

2026-12-28 기준 main 21dff9dc 및 미커밋 변경. CLI 0.3.7 로컬 빌드와 캐시된 skills 1.12.2를 사용했다. 배포본 비교나 LLM 자동 선택 실험은 수행하지 않았다.

## 검색

packages/cli/test/search-benchmark.mjs의 고정 질의 24개를 각각 별도 프로세스로 1회 실행했다. 상위 ID의 정규식 일치로 채점했다. 기존 동의어와 겹치는 질의가 많다. 중앙값과 p95는 성공 호출 기준이며 재시도 대기와 실패 소요 시간은 제외했다.

| measurements.json 키 | 성공 | 1위 | 상위 5 | 중앙값 ms | p95 ms | stdout bytes |
|---|---|---|---|---|---|---|
| before (기존 compact) |24|24|24|162.5|197|28883|
| after (compact) |24|24|24|161|170|43728|
| full (전체 JSON) |24|24|24|154.5|176|206332|
| online (compact) |24|24|24|1565.5|2244|43728|
| find (최초) |22|12|14|1196|5415|171753|
| find 성공분 + retry |24|14|16|1237.5|5802|197060|

Skillbrew는 --limit 5 --json에 --offline 또는 --online을 사용했다. skills find는 기본 텍스트 전체를 받고 상위 5개만 채점했다. 출력량에는 결과 수 차이가 포함된다. find에서 pytest와 kubernetes가 실패해 각각 한 번 재시도했다. 영어는 양쪽 모두 14/14, 한국어는 1위 기준 10/10과 0/10이었다.

오프라인 --batch 24개 처리 시간은 581, 510, 506ms였다. 중복 포함 112행 중 installRef 112개, descriptionKo 44개, stars 0개였다. catalogOnly는 67행이며 1위 중 9개였다. 배포 여부는 조회 시점과 로컬 캐시에 따라 달라진다.

## 설치

서로 다른 임시 HOME과 프로젝트에서 Codex를 대상으로 skillbrew add <installRef> --project --target codex --yes --json 및 skills add <repo>@<id> -a codex -y를 실행했다. 종료 코드 0과 해당 경로의 SKILL.md를 확인했다. 스킬 실행은 제외했다.

hashicorp/agent-skills의 terraform-test, terraform-style-guide, terraform-stacks는 Skillbrew에서 모두 Not published였다. affaan-m/ECC의 django-security는 양쪽 성공했으나 내용이 달랐다. Skillbrew는 legacy 참조, 나머지 세 건은 hashicorp-agent-skills 참조를 사용했다. 두 저장소의 표본만으로 일반 설치 성공률을 추정할 수 없다.

## 검증

packages/cli에서 pnpm typecheck 및 pnpm build 후 node --import tsx --test test/*.test.mts와 node --test scripts/*.test.mjs가 각각 37건과 12건 통과했다. 다음 단계는 배포 누락 원인 확인과 고정 리비전 비교다.
