---
'@ankhorage/projects': patch
---

Serve declared database REST routes from the production Trusted Worker. The generated client
addresses internal database operations on their REST routes, which the Worker answered with 405 or
400 because it only accepted the broker route. Generated Worker packages now require this release.
