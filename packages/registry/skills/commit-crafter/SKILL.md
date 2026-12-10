# Commit Crafter

Conventional Commits 스펙에 맞는 커밋 메시지를 작성한다.

## 트리거

사용자가 커밋 메시지 작성, "커밋해 줘", "commit" 등을 요청할 때.

## 워크플로우

1. `git diff --staged` 로 스테이징된 변경 사항을 확인한다. 비어 있으면 `git status` 로 상태를 확인하고 사용자에게 안내한다.
2. 변경 내역에서 변경의 **성격**을 추론한다:
   - `feat`: 새 기능
   - `fix`: 버그 수정
   - `refactor`: 동작 변화 없는 구조 개선
   - `perf`: 성능 개선
   - `test`: 테스트 추가/수정
   - `docs`: 문서
   - `chore`: 빌드, 설정 등 잡무
3. 변경이 주로 어느 영역인지 보고 **스코프**를 정한다 (예: `feat(auth):`).
4. 제목은 72자 이내, 명령형 현재형으로 작성한다 ("add" not "added").
5. 본문에 변경 **이유**와 영향 범위를 1~3줄로 요약한다.
6. API 시그니처 변경, 설정 키 제거 등 파괴적 변경이 있으면 제목에 `!`를 붙이고 본문에 `BREAKING CHANGE:` 푸터를 추가한다.
7. 커밋 전 메시지 전문을 사용자에게 보여주고 승인을 받는다. 승인 시 `git commit -m` 실행.

## 예시

```
feat(auth): add refresh token rotation

Access tokens now expire in 15 minutes and are renewed via a rotating
refresh token stored in an httpOnly cookie.

BREAKING CHANGE: /auth/login response no longer includes a long-lived
access token; clients must call /auth/refresh.
```
