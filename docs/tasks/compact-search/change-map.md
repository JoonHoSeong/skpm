# Compact search

## Planned

```text
CLI search    change   M1   Return bounded Korean metadata and repository stars when present.
Meta-skill    touch    M1   Explain optional fields and verification.
```

## Actual

```text
CLI search    change   search.ts, interface.ts, discovery.test.mts
                       Compact metadata and catalogOnly from resolver candidates.
Meta-skill    touch    SKILL.md
                       Verify descriptions and availability before installation.
```

## Drift

Installation failures exposed catalog-only results. Search now retains candidate provenance from the CLI entry point. No changes to resolution, ranking or installation.
