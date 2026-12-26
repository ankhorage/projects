---
'@ankhorage/projects': minor
---

Social Manager publication projections now carry Flow's approval decision as `approvalStatus`
beside the unchanged execution status: content and draft publications, calendar event metadata,
scheduled and history lists, and the execution status and cancel responses. A rejected publication
is now distinguishable from a failed one. Scheduled and history entries and calendar metadata also
identify the pinned draft id, revision and destination index, and scheduled and history entries carry
the post title.

Requires `@ankhorage/flow` 0.12.1 or newer, so a publication that fails after retries reports its
terminal execution status.
