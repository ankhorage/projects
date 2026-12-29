# Social Manager production host

`createTrustedSocialManagerProductionHost` composes the published Connection, Social, Flow, Projects, and API-Fastify boundaries. The returned host registers the existing authorized HTTP and publication invalidation SSE routes through `registerFastifyAsync`. Start its `startWorkerAsync` worker from the same composition and Flow store.

The embedding server must supply:

- A verified `authenticateCallerAsync` identity and operation-specific `authorizeCallerAsync` policy for the tenant, project, environment, and actor. Neither may trust identity fields from request bodies.
- Durable draft, media, and Connection repositories with atomic Connection attempt consumption and revision updates. The bundled filesystem implementation is private and single-writer; a multi-instance deployment needs a store with cross-instance coordination.
- A trusted Connection delegated-authorization adapter implementing OAuth start, provider callback verification, code exchange, refresh, and credential persistence. Configure provider client credentials, registered redirect URIs, state and PKCE verification, and approved scopes on the server. The adapter returns opaque authorization references and provider-confirmed targets. Configure trusted revocation, credential removal, and health ports against the same authorization.
- A current `targetDiscovery` port that checks provider authorization and destination eligibility at access time. `resolveProviderAsync` must construct the Instagram Professional or LinkedIn Social adapter from that exact connected authorization and verified target. Configure authenticated provider transports, provider-approved product access, media sources, analytics access, and durable operation stores. The host accepts Instagram Login, Facebook Login for Instagram Professional, and LinkedIn connections; provider capabilities remain fail-closed when a grant or product approval is absent.
- A durable Flow runtime store and worker persistence, plus a production `FlowSecurityPort` backed by exact actor grants, approval and operation-claim persistence, audit, rate limiting, and a trusted secret store. The same runtime must serve HTTP and worker operations.

OAuth application credentials, provider access approvals, provider-host URLs, secret-store configuration, and deployment topology are environment-specific. Supply them only through trusted server configuration. The production composition does not supply local authorization fixtures, development tokens, permissive grants, or browser-visible credentials.
