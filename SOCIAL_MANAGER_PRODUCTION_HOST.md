# Social Manager production host

`createTrustedSocialManagerProductionHost` composes the published Connection, Social, Flow, Projects, and API-Fastify boundaries. The returned host registers the existing authorized HTTP and publication invalidation SSE routes through `registerFastifyAsync`. Start its `startWorkerAsync` worker from the same composition and Flow store.

The embedding server must supply:

- A verified `authenticateCallerAsync` identity and operation-specific `authorizeCallerAsync` policy for the tenant, project, environment, and actor. Neither may trust identity fields from request bodies.
- Durable draft, media, and Connection repositories with atomic Connection attempt consumption and revision updates. The bundled filesystem implementation is private and single-writer; a multi-instance deployment needs a store with cross-instance coordination.
- A trusted Connection delegated-authorization adapter implementing OAuth start, provider callback verification, code exchange, refresh, and credential persistence. Configure provider client credentials, registered redirect URIs, state and PKCE verification, and approved scopes on the server. The adapter returns opaque authorization references and provider-confirmed targets. Configure trusted revocation, credential removal, and health ports against the same authorization.
- A current `targetDiscovery` port that checks provider authorization and destination eligibility at access time. `resolveProviderAsync` must construct the Instagram Professional or LinkedIn Social adapter from that exact connected authorization and verified target. Configure authenticated provider transports, provider-approved product access, media sources, analytics access, and durable operation stores. The host accepts Instagram Login, Facebook Login for Instagram Professional, and LinkedIn connections; provider capabilities remain fail-closed when a grant or product approval is absent.
- A durable Flow runtime store and worker persistence, plus a production `FlowSecurityPort` backed by exact actor grants, approval and operation-claim persistence, audit, rate limiting, and a trusted secret store. The same runtime must serve HTTP and worker operations.

OAuth application credentials, provider access approvals, provider-host URLs, secret-store configuration, and deployment topology are environment-specific. Supply them only through trusted server configuration. The production composition does not supply local authorization fixtures, development tokens, permissive grants, or browser-visible credentials.

## Generated server

For the standard authenticated Social Manager, pass `socialManagerDeclarativeHost` to
`createExpoProjectMaterializer` with a `policy` and the canonical `infraLedger` for the selected
Project and environment. No application server module is required. The policy is server-only,
serializable deployment configuration:

- `projectId` equals the persisted Project ID, `environment` equals `targetEnvironment`, and
  `tenantId` is the exact tenant scope. `grants` list verified Supabase subject IDs with exact
  manifest-declared Social Manager operation IDs. Omitted subjects and operations are denied.
- `dataDirectory` identifies the mounted persistent directory owned by one writer. `hostname` and
  `port` select the listener. `rateLimit.maximum` and `rateLimit.windowMilliseconds` bound each
  actor and capability's durable publication effect rate.
- `sqlConnectionReference` is an operator-authorized `InfraSecretReference` for a privileged,
  server-only SQL URL with access to Supabase Vault. It must have the same Project and environment
  identity. Infra's published `createEnvironmentInfraSecretPort` resolves it at server startup;
  the SQL URL never enters generated source or the manifest. Supabase provisioning does not supply
  this privileged SQL connection automatically.

Projects obtains `url` and `anonKey` only from the scoped, public `supabase` Infra outputs in the
canonical ledger. The generated server passes those public values and the non-secret policy to
`createTrustedSocialManagerDeclarativeServerAsync`. That composition verifies bearer credentials
with the published Supabase Auth server port, binds subject grants, opens the scoped filesystem
stores and Vault adapter, and shares one durable Flow runtime between HTTP/SSE and the worker.
OAuth connection handlers are unavailable when no authorized live OAuth adapter is configured;
the host does not manufacture targets, credentials, or provider success. Publication execution
still requires the existing exact approval, operation claim, and provider verification boundaries.

The lower-level `socialManagerProductionServer` remains available for deployments that supply
their own authorized provider ports. Its `environment` must equal the target, and
`inputModuleSource` and `inputModuleSpecifier` must identify a deployment-owned server-only module.

That module exports `createSocialManagerProductionServerInput({ manifest, targetEnvironment })`
and returns `{ host, hostname, port }`. The `host` value implements
`CreateTrustedSocialManagerProductionHostInput`; `hostname` and `port` are required listener
configuration. The generated entrypoint checks the app, project, environment, API definition,
and listener port before starting the production host and its Flow worker. A deployment selecting
this path must obtain real authorization, persistence, provider, and Flow ports from its trusted
environment.
