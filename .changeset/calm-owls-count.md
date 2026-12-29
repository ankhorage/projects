---
'@ankhorage/projects': patch
---

Database operations of the Trusted Worker no longer spend the durable external request budget, which
closed the database API for good after ten requests. They have their own rate limit of 120 operations
per API and sliding minute, held per Worker isolate. External provider operations keep the durable
budget. Generated Worker packages now require this release.
