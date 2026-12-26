---
'@ankhorage/projects': minor
---

Expose trusted-host deletion for eligible Social Manager drafts while retaining immutable draft revisions and publication records.

Deletion is refused while any actor in the same project environment has an active publication of the
draft, and a deleted draft can no longer be prepared, published or scheduled.
