# Skillbrew LLM Agent Guide

## Why Skillbrew is Better than find-skills for LLM Agents

### 1. **Structured JSON Output**
Unlike find-skills which returns unstructured text, Skillbrew provides machine-readable JSON:

```bash
skillbrew search "react performance" --json
```

Output:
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

### 2. **Quality Metrics Built-in**
Every search result includes comprehensive quality metrics:
- ✅ `canDistribute`: License and file validation passed
- 🟢 `channel`: stable/beta release status
- 🔐 `signed`: SHA-256 digest verification
- 📊 `installCount`: Download statistics
- 🏷️ `sourceReputation`: official/community/personal
- ⭐ `githubStars`: Repository popularity
- 🕐 `lastUpdated`: Recency indicator

### 3. **Project-Aware Recommendations**
Skillbrew analyzes your project structure to suggest relevant skills:

```bash
skillbrew recommend --project --json
```

Detects:
- `package.json` → Node.js/React/Vue/Svelte skills
- `tsconfig.json` → TypeScript skills
- `go.mod` → Go skills
- `Cargo.toml` → Rust skills
- `Dockerfile` → Docker skills
- `.github/workflows` → CI/CD skills
- And 20+ more detection signals

### 4. **Multi-Host Support**
Install to 15 different AI hosts simultaneously:

```bash
skillbrew add ecc:skill:code-reviewer \
  --target codex,claude,gemini,copilot \
  --project \
  --dry-run --json
```

### 5. **Complete Lifecycle Management**
Unlike find-skills which only installs, Skillbrew manages the full lifecycle:

```bash
# Install
skillbrew add <skill-id> --target <host> --project

# Verify installation
skillbrew verify <skill-id> --target <host> --observed success

# Check for updates
skillbrew upgrade --check --json

# Upgrade
skillbrew upgrade --json

# Rollback if needed
skillbrew history --json
skillbrew rollback <transaction-id> --json

# Remove
skillbrew remove <skill-id> --target <host> --project
```

### 6. **Offline Mode**
Work without network connectivity:

```bash
skillbrew search react --offline --json
skillbrew add ecc:skill:django-patterns --target codex --project --offline --json
```

### 7. **Inventory & Comparison**
Compare local catalog with remote registry:

```bash
skillbrew inventory \
  --catalog packages/registry/catalog.json \
  --remote-url https://api.registry \
  --json
```

Classifies items into 6 states:
- `published`: Already in production
- `ready`: Ready to publish
- `review`: Needs manual review
- `blocked`: Cannot distribute
- `failed`: Build/publish failed
- `excluded`: Intentionally excluded

## LLM Agent Workflow

### Discovering Skills

```bash
# 1. Search with quality filters
skillbrew search "test automation" \
  --leaderboard \
  --min-installs 1000 \
  --verify-quality \
  --lang ko \
  --json

# 2. Get detailed info
skillbrew info ecc:skill:test-automation --json

# 3. Check compatibility
skillbrew compatibility --target codex,claude --project --json
```

### Installing Skills

```bash
# 1. Preview installation plan
skillbrew add ecc:skill:test-automation \
  --target codex \
  --project \
  --dry-run \
  --json

# 2. Review the plan (check files, permissions, warnings)
# Parse the JSON output to understand what will be installed

# 3. Install with trust approval
skillbrew add ecc:skill:test-automation \
  --target codex \
  --project \
  --trust <planId> \
  --expected <planId> \
  --json

# 4. Verify installation
skillbrew verify ecc:skill:test-automation \
  --target codex \
  --observed success \
  --json
```

### Managing Installed Skills

```bash
# List installed skills
skillbrew list --json

# Check for updates
skillbrew upgrade --check --json

# Upgrade all skills
skillbrew upgrade --json

# View history
skillbrew history --json

# Rollback if needed
skillbrew rollback <transaction-id> --json
```

## Comparison: Skillbrew vs find-skills

| Feature | find-skills | Skillbrew |
|---------|-------------|-----------|
| **Output Format** | Unstructured text | Structured JSON |
| **Quality Metrics** | Basic (installs, stars) | Comprehensive (7+ metrics) |
| **Search API** | CLI only | REST API + CLI |
| **Project Detection** | ❌ | ✅ 20+ signals |
| **Multi-Host** | ❌ | ✅ 15 hosts |
| **Offline Mode** | ❌ | ✅ Full support |
| **Lifecycle Management** | Install only | Full (install→verify→upgrade→rollback→remove) |
| **Trust Review** | ❌ | ✅ Plan-based approval |
| **Inventory** | ❌ | ✅ 6-state classification |
| **Rollback** | ❌ | ✅ Transaction-based |
| **Compatibility Matrix** | ❌ | ✅ Host×Scope×Kind |
| **Integrity Verification** | ❌ | ✅ SHA-256 digest |
| **License Validation** | ❌ | ✅ canDistribute check |
| **File Size Limits** | ❌ | ✅ 100 files, 1MB total |
| **Path Security** | ❌ | ✅ Reserved path protection |

## Best Practices for LLM Agents

### 1. Always Use JSON Output
```bash
skillbrew search "query" --json
```

### 2. Check Quality Before Recommending
```bash
skillbrew search "query" --verify-quality --json
```

Look for:
- `quality.canDistribute: true`
- `quality.channel: "stable"`
- `quality.signed: true`
- `quality.sourceReputation: "official"` (preferred)

### 3. Use Dry-Run First
```bash
skillbrew add <skill-id> --target <host> --project --dry-run --json
```

Review the plan before actual installation.

### 4. Verify After Installation
```bash
skillbrew verify <skill-id> --target <host> --observed success --json
```

### 5. Handle Errors Gracefully
All errors include structured information:
```json
{
  "schemaVersion": 2,
  "ok": false,
  "error": {
    "code": "TRUST",
    "message": "Review trust: fixture:mcp:demo",
    "next": "Check --dry-run and approve with --trust <planId>"
  }
}
```

Parse `error.code` and `error.next` to provide helpful guidance.

## API Endpoints

### Search API
```
GET /api/v3/search?q=<query>&kind=<kind>&limit=<n>&offset=<n>
```

### Registry API
```
GET /api/v3/registry?channel=<channel>&cursor=<cursor>&limit=<n>
GET /api/v3/registry/history?channel=<channel>&cursor=<cursor>
GET /api/v3/registry/withdrawn?channel=<channel>
```

All endpoints return structured JSON with pagination support.

## Migration from find-skills

If you're currently using find-skills, here's how to migrate:

### Old (find-skills):
```bash
npx skills find react
npx skills add vercel-labs/agent-skills@react-best-practices -g -y
```

### New (Skillbrew):
```bash
# Search with quality metrics
skillbrew search react --leaderboard --verify-quality --json

# Install with multi-host support
skillbrew add ecc:skill:react-best-practices \
  --target claude,codex,gemini \
  --global \
  --dry-run --json

# Verify installation
skillbrew verify ecc:skill:react-best-practices \
  --target claude \
  --observed success \
  --json
```

## Troubleshooting

### "Uncached artifact" error in offline mode
```bash
# Solution: Allow network access or use local source
skillbrew add <skill-id> --target <host> --project --online --json
```

### "Missing installation" error on upgrade
```bash
# Solution: Install first, then upgrade
skillbrew add <skill-id> --target <host> --project --json
skillbrew upgrade <skill-id> --target <host> --project --json
```

### Trust review required
```bash
# Solution: Review dry-run plan and approve
skillbrew add <skill-id> --target <host> --project --dry-run --json
# Note the planId from output
skillbrew add <skill-id> --target <host> --project --trust <planId> --expected <planId> --json
```

## Resources

- **Documentation**: https://skillbrew.slothprogrammer.cloud/docs
- **Registry**: https://skillbrew.slothprogrammer.cloud/api/v3/registry
- **GitHub**: https://github.com/JoonHoSeong/skpm
- **CLI Source**: `packages/cli/src/`
- **Web UI**: `apps/web/`

---

**Skillbrew**: The complete package manager for AI agent skills, agents, rules, commands, hooks, and MCPs.