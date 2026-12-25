---
'@ankhorage/projects': minor
---

Social Manager connection responses (`list`, `complete`, `refresh`) now include a server-declared
`authorizationProvenance` of `local-fixture` or `provider`. `complete` and `refresh` return the same
redacted connection projection as `list`, so they no longer expose `authorizationId`,
`authorizationRef`, scope identity or targets. Custom hosts that compose `connection` must now pass
`authorizationProvenance` matching their authorization adapter and connection store.
