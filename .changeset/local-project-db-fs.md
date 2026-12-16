---
'@ankhorage/projects': major
---

Replace the legacy `createProjectRepositoryFileSystemAsync` export with
`createProjectRepositoryLocalAsync`, which uses `@ankhorage/db-fs` through the canonical database
repository and safely imports retained W1/W2 project files.
