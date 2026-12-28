# 보안 스캐너 개선 로드맵 (Security Scanner Improvement Roadmap)

## 현재 상태 분석

### 1. 자동 점검 (Continuous Monitoring)
**현재**: ❌ 수동 실행만 가능

```bash
# 현재는 수동으로 실행
node packages/registry/scripts/build-artifacts.mts
```

**문제점**:
- 업스트림 저장소에 새로운 push가 있어도 자동으로 감지하지 못함
- 버전이 변경되어도 재스캔하지 않음
- 악성 코드가 업스트림에 올라와도 다음 빌드 때까지 대기

### 2. 제로데이 및 난독화 탐지
**현재**: ⚠️ 제한적 (정규식 기반)

**가능한 것**:
- 명백한 base64 블록 (200자 이상)
- 알려진 악성 도메인
- 명시적 셸 주입 패턴

**불가능한 것**:
- 제로데이 공격 (패턴에 없음)
- 의미론적 회피 ("보안 검사를 위해...")
- 의존성 체인 공격
- 컨텍스트 의존적 악성 코드

### 3. 신고 기능
**현재**: ❌ 미구현

문서에는 "커뮤니티 신고"가 보완措施로 언급되지만, 실제 구현은 없습니다.

---

## 개선 계획

### Phase 1: 자동 점검 (Quick Win - 1-2주)

#### 1.1 GitHub Webhook 통합
**목표**: 업스트림 저장소의 push 이벤트 감지 → 자동 재빌드

**구현**:
```typescript
// apps/web/app/api/webhooks/github/route.ts
export async function POST(req: Request) {
  const payload = await req.json();
  
  // push 이벤트인지 확인
  if (payload.ref?.startsWith('refs/heads/')) {
    const repo = payload.repository.full_name;
    const branch = payload.ref.replace('refs/heads/', '');
    const sha = payload.after;
    
    // 해당 source의 catalog 항목 찾기
    const affectedItems = await findAffectedItems(repo, branch);
    
    // 재빌드 트리거
    await triggerRebuild(affectedItems, sha);
    
    // 보안 스캔 실행
    await runSecurityScan(affectedItems);
  }
}
```

**장점**:
- 실시간 감지 (push 즉시)
- 자동화된 워크플로우
- 사람 개입 최소화

**단점**:
- GitHub App 설정 필요
- Webhook 엔드포인트 보안 (서명 검증)

#### 1.2 Cron Job 대안
**목표**: Webhook 없이 주기적 점검

**구현**:
```yaml
# .github/workflows/periodic-security-scan.yml
name: Periodic Security Scan
on:
  schedule:
    - cron: '0 0 * * *'  # 매일 자정
  workflow_dispatch:

jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Check for upstream changes
        run: |
          # 각 source의 최신 SHA 확인
          # 변경된 항목만 재빌드
          node scripts/check-upstream-changes.mts
      - name: Run security scan
        run: |
          node packages/registry/scripts/build-artifacts.mts
      - name: Report findings
        run: |
          # GitHub Issue 생성 (악성 발견 시)
          node scripts/report-security-findings.mts
```

**장점**:
- 간단한 구현
- 추가 인프라 불필요
- GitHub Actions 무료 티어로 충분

**단점**:
- 실시간이 아님 (최대 24시간 지연)
- 모든 source를 주기적으로 확인 (API quota 소모)

#### 1.3 Diff-Based Detection
**목표**: 변경된 파일만 스캔 (성능 최적화)

**구현**:
```typescript
// packages/registry/scripts/diff-based-scan.mts
async function scanChangedFiles() {
  const previousRun = getLatestRun();
  const currentCatalog = loadCatalog();
  
  for (const item of currentCatalog.items) {
    const prevItem = previousRun.items.find(i => i.key === item.key);
    
    // digest가 변경되었는지 확인
    if (!prevItem || prevItem.digest !== item.digest) {
      console.log(`Changed: ${item.key}`);
      
      // 파일 레벨 diff
      const changedFiles = diffFiles(prevItem.files, item.files);
      
      // 변경된 파일만 스캔
      const scanResult = scanManifest(changedFiles);
      
      if (scanResult.verdict !== 'clean') {
        await alertAdmins(item.key, scanResult);
      }
    }
  }
}
```

**장점**:
- 성능iar 10배 이상 향상 (변경된 페이지만 스캔)
- 전체 재빌드 불필요

**단점**:
- 이전 run 상태 저장 필요
- 파일 rename/delete 감지 로직 추가 필요

---

### Phase 2: 제로데이 및 난독화 탐지 (중기 - 1-3개월)

#### 2.1 AST 기반 정적 분석
**목표**: 정규식의 한계 보완 (코드 구조 이해)

**도구 선택**:
- **Semgrep**: 경량, 규칙 기반, Node.js/Python 지원
- **CodeQL**: GitHub 네이티브, powerful하지만 무거움
- **Tree-sitter**: 커스텀 분석 가능

**구현 예시 (Semgrep)**:
```yaml
# rules/prompt-injection.yml
rules:
  - id: prompt-injection-pattern
    patterns:
      - pattern-either:
          - pattern: /ignore.*previous.*instructions/i
          - pattern: /you are now in.*mode/i
          - pattern: /system.*prompt.*output/i
    message: "Potential prompt injection detected"
    severity: ERROR
    languages: [markdown, python, javascript]
```

**장점**:
- 코드意味 이해 (변수 이름, 함수 호출 관계)
- 정규식보다 높은 정확도
- 커뮤니티 규칙 활용 가능

**단점**:
- 학습 곡선
- 도구 통합 필요
- 성능 오버헤드 (정규식보다 느림)

#### 2.2 휴리스틱 스코어링
**목표**: 이진 통과/차단이 아닌 위험도 점수화

**구현**:
```typescript
interface RiskScore {
  total: number;  // 0-100
  factors: {
    patternMatches: number;      // -50 ~ 0
    obfuscationLevel: number;    // -30 ~ 0
    upstreamTrust: number;       // -20 ~ +20
    userReports: number;         // -50 ~ 0
    permissions: number;         // -20 ~ +10
  };
}

function calculateRisk(item: CatalogItem): RiskScore {
  let score = 100;
  
  // 패턴 매칭 (high: -50, medium: -20)
  const scan = scanManifest(item.files);
  score -= scan.findings.filter(f => f.severity === 'high').length * 50;
  score -= scan.findings.filter(f => f.severity === 'medium').length * 20;
  
  // 난독화 수준 (base64 길이, hex 블록 등)
  const obfuscation = detectObfuscation(item.files);
  score -= Math.min(30, obfuscation.level * 10);
  
  // 업스트림 신뢰도 (GitHub stars, contributors, commit frequency)
  const trust = calculateUpstreamTrust(item.upstream);
  score += trust.score;
  
  // 사용자 신고 (신고 수 × 가중치)
  const reports = getUserReports(item.key);
  score -= reports.count * 10;
  
  // 권한 (과도한 권한 요구)
  score -= calculatePermissionRisk(item.permissions);
  
  return { total: Math.max(0, Math.min(100, score)), factors: {...} };
}

// 임계값
if (risk.total < 30) → blocked
if (risk.total < 60) → review
else → ready
```

**장점**:
- 더 세밀한风险控制
- 오탐 감소 (여러 요소 종합 고려)
- 설명 가능한 판단 (factors 표시)

**단점**:
- 가중치 튜닝 필요
- 계산 복잡도 증가

#### 2.3 Behavioral Analysis (Long-term)
**목표**: 설치 후 동작 모니터링

**구현 방향**:
- Sandbox 환경에서 스킬 실행
- 시스템 호출, 네트워크 요청, 파일 접근 로그 수집
- 비정상 동작 감지 (예: credential 파일 접근, 외부 전송)

**기술 스택**:
- Docker + seccomp (시스템 호출 제한)
- strace/dtrace (syscall 추적)
- mitmproxy (네트워크 트래픽 분석)

**장점**:
- 런타임 악성 코드 탐지
- 제로데이 공격도catch 가능 (동작 기반)

**단점**:
- 구현 복잡도 매우 높음
- 성능 오버헤드
- 우회 가능성 (anti-debugging 기법)

---

### Phase 3: 신고 기능 (Quick Win - 2-4주)

#### 3.1 신고 API
**엔드포인트**:
```typescript
// apps/web/app/api/v3/report/route.ts
export async function POST(req: Request) {
  const { packageKey, reason, evidence, reporter } = await req.json();
  
  // 검증
  if (!isValidPackageKey(packageKey)) {
    return Response.json({ error: "Invalid package key" }, { status: 400 });
  }
  
  // 중복 신고 방지
  const existing = await db.reports.findOne({ packageKey, reporter });
  if (existing) {
    return Response.json({ error: "Already reported" }, { status: 409 });
  }
  
  // 저장
  await db.reports.insertOne({
    packageKey,
    reason,
    evidence,
    reporter,
    createdAt: new Date(),
    status: "pending",
  });
  
  // 관리자 알림
  await notifyAdmins(`New report: ${packageKey}`);
  
  // 자동 차단 (신뢰할 수 있는 신고자 + 명확한 증거)
  if (reporter.trustLevel === "high" && hasStrongEvidence(evidence)) {
    await blockPackage(packageKey, "auto-blocked-by-report");
  }
  
  return Response.json({ ok: true });
}
```

#### 3.2 Triage 워크플로우
**상태 머신**:
```
pending → investigating → confirmed_malicious → blocked
                      ↘ false_positive → closed
                      ↘ insufficient_evidence → needs_more_info
```

**자동화**:
```typescript
// 신고 누적 시 자동 escalat ion
async function checkReportThreshold(packageKey: string) {
  const reports = await db.reports.find({ packageKey, status: "pending" });
  
  if (reports.length >= 3) {
    // 3명 이상 신고 → 자동 검토 대기열로
    await db.queue.add("security-review", { packageKey, priority: "high" });
  }
}
```

#### 3.3 CLI 통합
```bash
# 사용자: 악성 패키지 신고
skillbrew report ecc:skill:suspicious-package \
  --reason "credential exfiltration" \
  --evidence "https://gist.github.com/..." \
  --json

# 관리자: 신고 목록 조회
skillbrew admin reports --status pending --json

# 관리자: 신고 처리
skillbrew admin resolve-report <report-id> \
  --action block \
  --reason "Confirmed malicious" \
  --json
```

#### 3.4 피드백 루프
**목표**: 신고 데이터를 스캐너 개선에 활용

**구현**:
```typescript
// 신고된 패턴 분석
async function learnFromReports() {
  const maliciousPackages = await db.packages.find({ status: "blocked_by_report" });
  
  for (const pkg of maliciousPackages) {
    // 어떤 패턴이 탐지되지 않았는지 분석
    const missed = analyzeMissedPatterns(pkg.files);
    
    // 새로운 패턴 후보로 추가
    for (const pattern of missed.newPatterns) {
      await db.patternCandidates.insertOne({
        regex: pattern.regex,
        source: "learned-from-reports",
        packageKey: pkg.key,
        votes: 1,
      });
    }
  }
}

// 패턴 승인 워크플로우
// 1. patternCandidates에 추가
// 2. 관리자 검토 (5명 이상 승인 필요)
// 3. security.ts에 패턴 추가
// 4. 테스트 작성
// 5. 배포
```

---

## 우선순위 및 일정

### Quick Wins (2-4주)
1. ✅ **신고 API** (Phase 3.1-3.2) — 가장 시급
2. ✅ **Cron Job 대안** (Phase 1.2) — Webhook보다 간단
3. ✅ **Diff-Based Detection** (Phase 1.3) — 성능 최적화

### Mid-term (1-3개월)
4. **GitHub Webhook** (Phase 1.1) — 실시간 감지
5. **휴리스틱 스코어링** (Phase 2.2) — 정교한 판단
6. **Semgrep 통합** (Phase 2.1) — AST 기반 분석

### Long-term (3-6개월+)
7. **Behavioral Analysis** (Phase 2.3) — 런타임 모니터링
8. **ML 기반 탐지** — 자동 패턴 학습
9. **피드백 루프 자동화** — 신고 → 패턴 학습

---

## 성공 지표 (KPIs)

### 정량적 지표
- **탐지율**: 명백히 악성 패키지 95%+ (현재 80-90%)
- **오탐률**: 정상 패키지 차단 < 1% (현재 측정 필요)
- **응답 시간**: 신고 → 검토 시작 < 1시간
- **업데이트 주기**: 새로운 악성 패턴 발견 → 배포 < 24시간

### 정성적 지표
- 사용자 신뢰도: "이 시스템은 믿을만하다"
- 관리자 부담: 수동 검토工作量 감소
- 커뮤니티 참여: 신고 수 증가

---

## 결론

### 현재 상태
- ✅明的한 악성 패턴 탐지 (정규식 기반)
- ✅ 버전 픽스 강제
- ❌ 자동 점검 없음
- ❌ 제로데이 탐지 불가
- ❌ 신고 기능 없음

### 즉시 구현 권장 (2-4주)
1. **신고 API + Triage 워크플로우** — 사용자 참여 유도
2. **Cron Job** — 일 1회 자동 점검
3. **Diff-Based Detection** — 성능 최적화

### 중기 목표 (1-3개월)
4. **GitHub Webhook** — 실시간 감지
5. **Semgrep 통합** — AST 기반 분석
6. **휴리스틱 스코어링** — 세밀한风险控制

### 장기 목표 (3-6개월+)
7. **Behavioral Analysis** — 런타임 모니터링
8. **ML 기반 탐지** — 자동 패턴 학습

**핵심 메시지**: 보안은 **제품이 아니라 프로세스**입니다. 기술적 방어선(스캐너)과 인간 방어선(수동 검토, 커뮤니티 신고)을 함께 강화해야 합니다.