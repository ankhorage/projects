---
'@ankhorage/projects': minor
---

The trusted host admits two new credential-free LINDAS Zefix operations,
`lindas-zefix.company.search-by-text` and `lindas-zefix.company.search-by-uid`, and materializes
them when the `lindas-zefix` API declares `company.search-by-text` or `company.search-by-uid` on its
`company-discovery` endpoint. Both return published company facts only.
