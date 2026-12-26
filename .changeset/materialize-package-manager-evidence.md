---
'@ankhorage/projects': minor
---

Materialized Expo projects now declare Bun as their package manager and include a resolved `bun.lock`, so APM can plan updates for them. Materialization needs Bun and registry access on the host unless `resolveLockfileAsync` is provided.
