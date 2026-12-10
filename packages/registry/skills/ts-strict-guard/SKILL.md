# TS Strict Guard

TypeScript 타입 안전성을 개선한다.

## 트리거

사용자가 타입 에러 정리, `any` 제거, strict 모드 전환 등을 요청할 때.

## 절차

1. 현재 타입 상태를 측정한다:
   ```bash
   npx tsc --noEmit 2>&1 | head -50
   grep -rn ": any\|as any\|!" src --include="*.ts" --include="*.tsx" | head -30
   ```
2. `tsconfig.json` 을 확인하고 켜지 않은 strict 계열 플래그를 기록한다:
   `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride` 등.
3. 문제를 우선순위별로 분류해 보고한다:
   - **P1**: 런타임 오류로 이어질 수 있는 비null 단언(`!`), 안전하지 않은 캐스트
   - **P2**: 전염성이 강한 `any` (함수 경계, 공용 타입)
   - **P3**: 지역적 `any`, 미설정 컴파일러 플래그
4. P1부터 하나씩 수정한다:
   - `!` → 런타임 가드(`if (x == null) throw ...`) 또는 옵셔널 체이닝
   - `as any` → 제네릭, 타입 가드, `unknown` 기반 좁히기
   - `any` 파라미터 → 구체적 타입 또는 최소한 `unknown` + 검증
5. 각 단계 후 `npx tsc --noEmit` 으로 회귀가 없음을 확인한다.
6. 마지막에 before/after 통계(에러 수, `any` 개수)를 요약한다.

## 원칙

- 동작을 바꾸는 수정은 하지 않는다. 타입만 단단하게 만든다.
- 라이브러리 타입이 틀린 경우 `as` 남용 대신 별도 타입 선언 파일로 정리한다.
- 사용자 승인 없이 public API 시그니처를 바꾸지 않는다.
