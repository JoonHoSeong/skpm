# Verified skill installation

## Planned

```text
Catalog and resolver   change   M1   Verify original skill files against bundled manifests.
Discovery              change   M2   Expose matching installation routes in search and info.
Meta-skill             touch    M2   Describe verification, approval and recovery.
```

## Actual

```text
Catalog and resolver   change   catalog.ts, resolver.ts
                                 Pinned Markdown and license downloads with hash checks and plan approval.
Discovery              change   search.ts, interface.ts, recommend.ts
                                 Consistent installation references, route filtering and recommendations.
Meta-skill             touch    SKILL.md
                                 Capability checks and approval workflow.
Registry               change   sync-catalog.mts, build-artifacts.mts, catalog.json
                                 Preserve source metadata and verify the complete file set.
Security scanner       change   security.ts
                                 Differentiate variable names and ASCII from sensitive paths and Unicode tags.
```

## Drift

The original catalog omitted referenced documents. Rebuilding the complete skills also exposed scanner false positives. Both modules were added to scope after reproducing those failures.
