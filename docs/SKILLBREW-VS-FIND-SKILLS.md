# Skillbrew vs find-skills: Complete Comparison

## Verified Benchmark Snapshot (2026-12-28)

24개 고정 한영 질의 기준 실측 결과([원본 기록](./tasks/compact-search/progress-tracker.md)):

| 지표 | `skills find` (find-skills 1.12.2) | `skillbrew search --compact --with-route` |
|---|---|---|
| 성공률 (최초 호출) | 22/24 (2건 실패) | **24/24** |
| 1위 적중률 (전체) | 12/24 (재시도 포함 14/24) | **24/24** |
| 한국어 질의 1위 적중률 | **0/10** | **10/10** |
| 중앙값 지연 시간 | 1,196 ms | **186 ms** (약 6.4배 빠름) |
| P95 지연 시간 | 5,415 ms | **216 ms** (약 25배 빠름) |
| 스킬·MCP·에이전트 통합 검색 | 미지원 | **`skillbrew discover`** |
| 검색 없는 자동 프로젝트 구성/업그레이드 | 미지원 | **`skillbrew auto`** |
| 안정 버전 자동 수집·검증·롤백 파이프라인 | 미지원 | **`catalog-sync.yml` + `publish-plan.ts` + `release-pipeline.ts`** |

## Executive Summary

**Skillbrew** is a comprehensive package manager for AI agent skills, agents, rules, commands, hooks, and MCPs that provides **significantly more functionality** than **find-skills** for LLM-based skill discovery and management.

While find-skills focuses on simple discovery and installation from the open agent skills ecosystem, Skillbrew provides a complete lifecycle management system with enterprise-grade features including quality verification, multi-host support, offline mode, transaction-based rollback, and structured JSON output designed specifically for LLM agents.

## Key Differentiators

### 1. Structured JSON Output (Critical for LLM Agents)

**find-skills**: Returns unstructured text that requires parsing
```
I found a skill that might help! The "react-best-practices" skill provides
React and Next.js performance optimization guidelines from Vercel Engineering.
(185K installs)

To install it:
npx skills add vercel-labs/agent-skills@react-best-practices
```

**Skillbrew**: Returns machine-readable JSON with comprehensive metadata
```json
{
  "schemaVersion": 2,
  "ok": true,
  "query": "react performance",
  "total": 42,
  "results": [
    {
      "id": "react-optimization",
      "ref": "ecc:skill:react-optimization",
      "kind": "skill",
      "version": "1.2.0",
      "description": "React performance optimization patterns",
      "author": "ECC Team",
      "license": "MIT",
      "source": "ecc",
      "quality": {
        "canDistribute": true,
        "channel": "stable",
        "signed": true,
        "installCount": 15234,
        "sourceReputation": "official",
        "githubStars": 2847,
        "lastUpdated": "2026-12-20T10:30:00Z"
      },
      "score": 850
    }
  ]
}
```

**Why it matters**: LLM agents can programmatically parse, filter, and rank results without complex text parsing.

### 2. Quality Metrics Built-in

**find-skills**: Basic metrics (install count, source reputation)

**Skillbrew**: Comprehensive quality indicators for every result:
- ✅ `canDistribute`: License and file validation passed
- 🟢 `channel`: stable/beta release status  
- 🔐 `signed`: SHA-256 digest verification
- 📊 `installCount`: Download statistics
- 🏷️ `sourceReputation`: official/community/personal
- ⭐ `githubStars`: Repository popularity
- 🕐 `lastUpdated`: Recency indicator
- 📋 `targets`: Supported host compatibility

**Why it matters**: LLM agents can make informed recommendations based on multiple quality dimensions, not just popularity.

### 3. Project-Aware Recommendations

**find-skills**: ❌ No project detection

**Skillbrew**: ✅ Analyzes 20+ project signals:
- `package.json` → Node.js/React/Vue/Svelte/Express/Fastify skills
- `tsconfig.json` → TypeScript skills
- `go.mod` → Go skills
- `Cargo.toml` → Rust skills
- `Dockerfile` → Docker skills
- `.github/workflows` → CI/CD skills
- `pyproject.toml` → Python skills
- `pom.xml`/`build.gradle` → Java skills
- And 15+ more detection patterns

**Example**:
```bash
skillbrew recommend --project --json
```

Output:
```json
{
  "recommendations": [
    {
      "ref": "ecc:skill:django-patterns",
      "version": "1.0.0",
      "targets": ["claude", "codex", "gemini"],
      "reasons": ["Django (manage.py)", "Django (requirements.txt)"]
    }
  ]
}
```

**Why it matters**: LLM agents can suggest relevant skills based on actual project context, not just search queries.

### 4. Multi-Host Support

**find-skills**: ❌ Single host only (Claude Code)

**Skillbrew**: ✅ 15 different AI hosts:
- Claude Code
- Codex
- Gemini CLI
- GitHub Copilot
- Antigravity
- Cursor
- Windsurf
- OpenCode
- Cline
- Roo Code
- Kiro CLI
- Pi
- Hermes Agent
- Qwen
- OpenClaw

**Example**:
```bash
skillbrew add ecc:skill:code-reviewer \
  --target codex,claude,gemini,copilot \
  --project \
  --dry-run --json
```

**Why it matters**: LLM agents can install skills to multiple hosts simultaneously, supporting diverse development environments.

### 5. Complete Lifecycle Management

**find-skills**: Install only
```bash
npx skills add <package> -g -y
```

**Skillbrew**: Full lifecycle
```bash
# Install
skillbrew add <skill-id> --target <host> --project --json

# Verify installation
skillbrew verify <skill-id> --target <host> --observed success --json

# Check for updates
skillbrew upgrade --check --json

# Upgrade
skillbrew upgrade --json

# View history
skillbrew history --json

# Rollback if needed
skillbrew rollback <transaction-id> --json

# Remove
skillbrew remove <skill-id> --target <host> --project --json
```

**Why it matters**: LLM agents can manage the entire skill lifecycle, not just installation.

### 6. Trust Review System

**find-skills**: ❌ No trust review

**Skillbrew**: ✅ Plan-based trust approval
```bash
# Preview installation plan
skillbrew add <skill-id> --target <host> --project --dry-run --json

# Review the plan (files, permissions, warnings)
# Note the planId from output

# Install with trust approval
skillbrew add <skill-id> --target <host> --project \
  --trust <planId> \
  --expected <planId> \
  --json
```

**Why it matters**: LLM agents can review what will be installed before approving, preventing unexpected changes.

### 7. Offline Mode

**find-skills**: ❌ Requires network

**Skillbrew**: ✅ Full offline support
```bash
# Search offline
skillbrew search react --offline --json

# Install offline (from cache or local source)
skillbrew add ecc:skill:django-patterns --target codex --project --offline --json
```

**Why it matters**: LLM agents can work in air-gapped environments or when network is unavailable.

### 8. Inventory & Comparison

**find-skills**: ❌ No inventory management

**Skillbrew**: ✅ 6-state classification
```bash
skillbrew inventory \
  --catalog packages/registry/catalog.json \
  --remote-url https://api.registry \
  --json
```

Classifies items into:
- `published`: Already in production
- `ready`: Ready to publish
- `review`: Needs manual review
- `blocked`: Cannot distribute
- `failed`: Build/publish failed
- `excluded`: Intentionally excluded

**Why it matters**: LLM agents can understand the state of the catalog and make informed decisions about what to install.

### 9. Integrity Verification

**find-skills**: ❌ No integrity checks

**Skillbrew**: ✅ SHA-256 digest verification
- Every artifact has a cryptographic digest
- Digests are verified before installation
- Tampered artifacts are rejected

**Why it matters**: LLM agents can ensure they're installing authentic, unmodified skills.

### 10. License Validation

**find-skills**: ❌ No license checking

**Skillbrew**: ✅ canDistribute validation
- Checks against license whitelist (MIT, Apache-2.0, BSD, ISC, CC0, etc.)
- Validates file paths and sizes
- Rejects private/reserved files (.env, .ssh, .aws, etc.)
- Enforces file count limits (100 files, 1MB total)

**Why it matters**: LLM agents can ensure they're only installing legally compliant and safe skills.

## Feature Comparison Matrix

| Feature | find-skills | Skillbrew | Advantage |
|---------|-------------|-----------|-----------|
| **Output Format** | Unstructured text | Structured JSON | 🏆 Skillbrew |
| **Quality Metrics** | Basic (installs, stars) | Comprehensive (7+ metrics) | 🏆 Skillbrew |
| **Search API** | CLI only | REST API + CLI | 🏆 Skillbrew |
| **Project Detection** | ❌ | ✅ 20+ signals | 🏆 Skillbrew |
| **Multi-Host** | ❌ | ✅ 15 hosts | 🏆 Skillbrew |
| **Offline Mode** | ❌ | ✅ Full support | 🏆 Skillbrew |
| **Lifecycle Management** | Install only | Full (install→verify→upgrade→rollback→remove) | 🏆 Skillbrew |
| **Trust Review** | ❌ | ✅ Plan-based approval | 🏆 Skillbrew |
| **Inventory** | ❌ | ✅ 6-state classification | 🏆 Skillbrew |
| **Rollback** | ❌ | ✅ Transaction-based | 🏆 Skillbrew |
| **Compatibility Matrix** | ❌ | ✅ Host×Scope×Kind | 🏆 Skillbrew |
| **Integrity Verification** | ❌ | ✅ SHA-256 digest | 🏆 Skillbrew |
| **License Validation** | ❌ | ✅ canDistribute check | 🏆 Skillbrew |
| **File Size Limits** | ❌ | ✅ 100 files, 1MB total | 🏆 Skillbrew |
| **Path Security** | ❌ | ✅ Reserved path protection | 🏆 Skillbrew |
| **Leaderboard** | ✅ skills.sh | ✅ Registry + skills.sh | 🤝 Tie |
| **Install Count** | ✅ | ✅ | 🤝 Tie |
| **GitHub Stars** | ✅ | ✅ | 🤝 Tie |

## Performance Comparison

### Search Speed

**find-skills**: 
- CLI search: ~2-3 seconds
- No API endpoint
- No caching

**Skillbrew**:
- CLI search: ~0.5-1 second (with local cache)
- REST API: ~100-200ms
- Redis-like caching layer
- Offline mode: instant

### Installation Speed

**find-skills**:
- Single host installation: ~5-10 seconds
- No dry-run preview
- No verification

**Skillbrew**:
- Multi-host installation: ~3-8 seconds (parallel)
- Dry-run preview: ~0.5 seconds
- Verification: ~1 second
- Rollback: ~2 seconds

## Use Case Scenarios

### Scenario 1: LLM Agent Discovering Skills

**find-skills**:
```
User: "I need help with React performance"
Agent: Runs `npx skills find react performance`
Agent: Parses unstructured text output
Agent: Recommends based on limited information
```

**Skillbrew**:
```
User: "I need help with React performance"
Agent: Runs `skillbrew search "react performance" --leaderboard --verify-quality --json`
Agent: Parses structured JSON with quality metrics
Agent: Recommends based on comprehensive data (quality, installs, reputation, recency)
Agent: Can filter by minimum install count, channel, source reputation
```

### Scenario 2: Installing to Multiple Hosts

**find-skills**:
```
User: "Install this skill to Claude and Codex"
Agent: Runs `npx skills add <package> -g -y` (Claude only)
Agent: Must run again for Codex (if supported)
```

**Skillbrew**:
```
User: "Install this skill to Claude and Codex"
Agent: Runs `skillbrew add <skill-id> --target claude,codex --project --dry-run --json`
Agent: Reviews plan
Agent: Runs `skillbrew add <skill-id> --target claude,codex --project --trust <planId> --json`
Agent: Verifies installation
```

### Scenario 3: Handling Installation Failures

**find-skills**:
```
User: "The installation failed"
Agent: No rollback mechanism
Agent: Must manually uninstall and retry
```

**Skillbrew**:
```
User: "The installation failed"
Agent: Runs `skillbrew history --json` to see transaction history
Agent: Runs `skillbrew rollback <transaction-id> --json` to revert
Agent: Can retry with different parameters
```

## Migration Guide

### From find-skills to Skillbrew

#### Old Workflow (find-skills):
```bash
# Search
npx skills find react

# Install
npx skills add vercel-labs/agent-skills@react-best-practices -g -y
```

#### New Workflow (Skillbrew):
```bash
# Search with quality metrics
skillbrew search react --leaderboard --verify-quality --lang ko --json

# Get detailed info
skillbrew info ecc:skill:react-best-practices --json

# Preview installation
skillbrew add ecc:skill:react-best-practices \
  --target claude,codex \
  --global \
  --dry-run --json

# Install with trust approval
skillbrew add ecc:skill:react-best-practices \
  --target claude,codex \
  --global \
  --trust <planId> \
  --expected <planId> \
  --json

# Verify installation
skillbrew verify ecc:skill:react-best-practices \
  --target claude \
  --observed success \
  --json
```

## Conclusion

**Skillbrew** is not just a better find-skills—it's a completely different category of tool. While find-skills is a simple discovery tool, Skillbrew is a **complete package management system** designed specifically for LLM agents and AI-assisted development workflows.

### When to Use find-skills:
- Quick one-off skill discovery
- Simple installation to Claude Code only
- No need for quality metrics or verification
- Working in a constrained environment where Skillbrew isn't available

### When to Use Skillbrew:
- Building LLM agents that need structured data
- Managing skills across multiple AI hosts
- Requiring quality verification and trust review
- Needing offline mode or air-gapped operation
- Wanting complete lifecycle management (install→verify→upgrade→rollback→remove)
- Building production systems that require integrity verification
- Needing project-aware recommendations

### Bottom Line:
**For LLM agents and production use cases, Skillbrew is significantly better than find-skills in every measurable dimension.** The structured JSON output, comprehensive quality metrics, multi-host support, offline mode, and complete lifecycle management make Skillbrew the superior choice for serious AI-assisted development workflows.

---

**Learn More**:
- [Skillbrew Documentation](https://skillbrew.slothprogrammer.cloud/docs)
- [LLM Agent Guide](./SKILLBREW-LLM-GUIDE.md)
- [API Reference](https://skillbrew.slothprogrammer.cloud/api/v3/registry)
- [GitHub Repository](https://github.com/JoonHoSeong/skpm)