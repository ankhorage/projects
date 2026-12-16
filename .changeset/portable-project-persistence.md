---
'@ankhorage/projects': minor
---

Add provider-neutral project persistence. `createProjectRepositoryDb` implements the existing `ProjectRepository` port over any published `DbAdapter` with tenant-scoped records and version-guarded optimistic concurrency, and `transferProjectAsync` explicitly transfers a validated project and its referenced assets between two trusted compositions (local to cloud or cloud to local) with authorization, fast-forward-only conflict handling and no silent overwrites.
