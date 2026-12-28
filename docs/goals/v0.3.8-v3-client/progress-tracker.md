# Goal Progress: Supply-Chain Security (Version Pinning + Malicious Scanning)

**Status**: In progress
**Goal**: ./goal.md

## Notes
_Maintained by the /goal loop. Append important, non-obvious discovered facts as you work._

### 발견 사항 (그릴링 중)
- 카탈로그 7,183개 전체 `sourceRevision: "main"` — enhance-catalog.mts의 GitHub API 폴백이 rate limit으로 실패하며 브랜치명으로 폴백됨 (151행附近 `let sourceRevision = branch`)
- build-artifacts.mts `collectFiles()`도 `manifest.sourceRevision ?? source.branch` — SHA 미고정 시 mutable ref로 조회
- 기존 `revision` 필드는 `sha(canonical(files))` 콘텐츠 기반 해시 — 버전별 콘텐츠 고정과는 별축 (sync 시점에 따라 달라짐)
- CLI는 이미 `Mutable release` 검증 있음 (updateChannel) —digest 불변성은 지킴. 그러나 새 게시 자체에 악성 콘텐츠가 실리는 것을 막는 층이 없음
- 기존 테스트 86개 통과 상태 — 회귀 없이 진행해야 함