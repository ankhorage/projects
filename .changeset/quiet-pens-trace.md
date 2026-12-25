---
'@ankhorage/projects': major
---

Social Manager connections now record, when an authorization completes, whether the trusted host
used a `local-fixture` or a `provider` authorization boundary. `list`, `complete` and `refresh`
return that stored value as `authorizationProvenance`; records without one are `unknown`.

Breaking changes:

- Hosts that compose `connection` must pass `authorizationProvenance`.
- `complete` and `refresh` return the same redacted projection as `list`, so they no longer expose
  `authorizationId`, `authorizationRef`, scope identity or targets.
- `refresh`, `health` and `destinations.list` answer `409 connection_provenance_mismatch` when the
  stored provenance differs from the host's, including existing records with unknown provenance.
  Reconnect those accounts to use them.

Generated applications now depend on `@ankhorage/projects@^2.0.0`.
