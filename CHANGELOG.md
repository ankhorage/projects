# Changelog

## 2.25.1

### Patch Changes

- 0c1055f: Register the authenticated Social Manager connection operations with durable caller-scoped storage when provider OAuth is unavailable, and return typed unavailable responses for provider actions.

## 2.25.0

### Minor Changes

- b3bb3bb: Read bounded UWO field observations from explicitly configured local SQLite resources and reconcile confirmed numeric rows through the existing authorized scientific metadata operation.

## 2.24.0

### Minor Changes

- 3765634: Compose authenticated Social Manager hosts from scoped deployment policy, canonical Infra outputs, and privileged secret references without caller-authored server source.

## 2.23.1

### Patch Changes

- 68dc68f: Persist calibrated UWM effect predictions in canonical model estimate fields and reconstruct comparable estimates from authorized sample and provenance reads.

## 2.23.0

### Minor Changes

- c60fd30: The trusted host admits two new credential-free LINDAS Zefix operations,
  `lindas-zefix.company.search-by-text` and `lindas-zefix.company.search-by-uid`, and materializes
  them when the `lindas-zefix` API declares `company.search-by-text` or `company.search-by-uid` on its
  `company-discovery` endpoint. Both return published company facts only.

## 2.22.0

### Minor Changes

- ce7b69c: Forward the typed `applicationBindingContext` host extension of `createExpoProjectMaterializer` to
  Expo Runtime 11.11.0, and add `applicationDependencies` to declare the packages of application-owned
  modules in the generated package and its lockfile. Synchronize Ankhorage packages and managed files,
  including Devtools 4.

## 2.21.1

### Patch Changes

- 402a418: Render the external request budget that the target environment declares as `requestBudget` in the generated trusted host, keep the lifetime budget of ten requests without it, and require `@ankhorage/db-postgres` 0.4.

## 2.21.0

### Minor Changes

- 19fddb1: `createExpoProjectMaterializer` accepts Expo Runtime's optional `componentRegistryEntries` and forwards them to the generated component registry, so an application can render its own components. Requires `@ankhorage/expo-runtime` 11.10.4 or later.

## 2.20.0

### Minor Changes

- 1ce287c: `createExpoProjectMaterializer` accepts Expo Runtime's optional `sameOriginInternalApiIds` and
  `applicationCapabilityExecutor` host extensions and forwards them to the generated app scaffold.
  Requires `@ankhorage/expo-runtime` 11.10.2.

## 2.19.4

### Patch Changes

- 7fd1b7a: Compose the canonical trusted UWM host operations into the generated Expo client manifest and Runtime sources without changing the persisted project revision.

## 2.19.3

### Patch Changes

- 339e822: Database operations of the Trusted Worker no longer spend the durable external request budget, which
  closed the database API for good after ten requests. They have their own rate limit of 120 operations
  per API and sliding minute, held per Worker isolate. External provider operations keep the durable
  budget. Generated Worker packages now require this release.

## 2.19.2

### Patch Changes

- 886ae5c: Serve declared database REST routes from the production Trusted Worker. The generated client
  addresses internal database operations on their REST routes, which the Worker answered with 405 or
  400 because it only accepted the broker route. Generated Worker packages now require this release.

## 2.19.1

### Patch Changes

- 9c82668: Materialize the trusted Social Manager host for local targets with Auth when environment-matched server-only inputs are supplied.

## 2.19.0

### Minor Changes

- b9510fa: `createExpoProjectMaterializer` accepts `applicationDirectory` to materialize an application's own
  AppManifest and its bundled assets without catalog-template provenance.

## 2.18.0

### Minor Changes

- 67bd036: Materialize the trusted host of a Minikube target with Neon Auth, and export `createTrustedZefixLocalHost` from `@ankhorage/projects/worker`. The Worker materialization is unchanged.

  Require `@ankhorage/expo-runtime` `^11.9.1`, so that a generated `local` application sends database operations with the session.

## 2.17.0

### Minor Changes

- 8ae2ce0: Allow explicitly authorized collaborators to read and resolve individual publication runs through a trusted resource decision port.
- 2cabf74: Materialize the production Social Manager Trusted Host server from explicit server-only inputs for non-local environments while retaining the local development server.

## 2.16.0

### Minor Changes

- 79288c0: Add a trusted Social Manager production host composition for delegated provider authorization, current destination resolution, and durable Flow publication and worker operations.

## 2.15.0

### Minor Changes

- 2f53ada: Expose every scientific metadata import outcome through the declared Runtime failure detail, preserving stable input row indexes and the existing HTTP response semantics.

## 2.14.0

### Minor Changes

- 37f1dbc: Expose the authenticated Urban Water Monitor project, environment, and authorized roles through a declared Trusted Host read operation.

## 2.13.0

### Minor Changes

- a3609fd: Reconcile confirmed BAFU Hydrology, SwissMetNet, and Datalakes observations from bounded official retrieval through explicit authorized UWM recording.

## 2.12.0

### Minor Changes

- a1f87f6: Accept bounded UTF-8 JSON scientific metadata envelopes through the existing canonical upload contract while preserving structured input and the same profile validation, caller scope, identity, relationship and permission boundaries.

## 2.11.0

### Minor Changes

- 204cdf8: Add bounded, classified official environmental source retrieval to the trusted Urban Water Monitor host, plus explicit NAWA Trend observation reconciliation through the published scientific metadata import.

## 2.10.0

### Minor Changes

- 8a2cbf3: Add trusted MeteoSwiss radar retrieval and explicit UWM observation recording using the released Data Sources 2.15.0 STAC, bounded binary transport, and WGS84 ODIM decoder.

## 2.9.0

### Minor Changes

- dc7cc13: Add trusted, profile-versioned UWM scientific metadata exchange and bounded reconciliation.

## 2.8.0

### Minor Changes

- 26a2373: Expose trusted UWM pollutant-load scenario and effect-analysis operations through published Templates rules.

## 2.7.1

### Patch Changes

- 0eda5db: Materialize the canonical trusted Urban Water Monitor server host from the complete manifest-declared Projects capability set and explicit environment-scoped server inputs.

## 2.7.0

### Minor Changes

- 371f4e3: Serve the Social Manager publication invalidations over the authorized Fastify SSE transport at
  `<prefix><definition.basePath>/subscriptions/projects.social.publications.invalidation`, including on
  the local development server. Requires `@ankhorage/api` 0.12.0 and `@ankhorage/api-fastify` 0.5.0.

## 2.6.3

### Patch Changes

- 96d9bff: Declare the existing UWM file upload and laboratory import validation error codes for host API consumers.

## 2.6.2

### Patch Changes

- e2649f4: Expose safe, typed laboratory import failure details for rejected and incomplete imports.

## 2.6.1

### Patch Changes

- 70f81fd: Require published dataset copies to retain their referenced version's provenance and file snapshot.

## 2.6.0

### Minor Changes

- 201d55d: The trusted Social Manager host now announces committed publication changes. `createPublicationInvalidationSourceAsync(request)` returns an authorized, in-process subscription that names the publication read capabilities to load again.

## 2.5.0

### Minor Changes

- 186ec2e: Add the trusted Urban Water Monitor host: role- and record-authorized database operations with
  server-generated ids, receipt times and audit actors, private file uploads and signed downloads,
  laboratory CSV/XLSX import, scientific export, and event and measurement operations over injected
  template rules. Require `@ankhorage/api` 0.11.0 and `@ankhorage/utility` 1.15.0.

## 2.4.0

### Minor Changes

- 9e6c37b: Expose trusted-host deletion for eligible Social Manager drafts while retaining immutable draft revisions and publication records.

  Deletion is refused while any actor in the same project environment has an active publication of the
  draft, and a deleted draft can no longer be prepared, published or scheduled.

## 2.3.0

### Minor Changes

- b34a497: Materialized Expo projects now declare Bun as their package manager and include a resolved `bun.lock`, so APM can plan updates for them. Materialization needs Bun and registry access on the host unless `resolveLockfileAsync` is provided.

## 2.2.1

### Patch Changes

- cb5653c: The local Social Manager host now returns a publication binding only for a connection owned by the authenticated caller's exact tenant, project, environment and actor.

## 2.2.0

### Minor Changes

- 905545d: Social Manager publication projections now carry Flow's approval decision as `approvalStatus`
  beside the unchanged execution status: content and draft publications, calendar event metadata,
  scheduled and history lists, and the execution status and cancel responses. A rejected publication
  is now distinguishable from a failed one. Scheduled and history entries and calendar metadata also
  identify the pinned draft id, revision and destination index, and scheduled and history entries carry
  the post title.

  Requires `@ankhorage/flow` 0.12.1 or newer, so a publication that fails after retries reports its
  terminal execution status.

## 2.1.1

### Patch Changes

- 10dbd61: Serve deterministic local-fixture Instagram account and media Insights through the published Social
  analytics adapter.

## 2.1.0

### Minor Changes

- 4108a37: Serve Social Manager analytics for a caller-owned connection and discovered destination without a draft,
  and publish the analytics request and response types. Hosts enable account analytics with the new
  optional `resolveAccountAnalyticsBindingAsync`; `resolveAnalyticsBindingAsync` is unchanged. Analytics
  bindings must be owned by the authenticated caller. A `contentId` is now accepted only when a receipt of
  the caller's publication of that revision and destination names it; direct users of
  `createSocialManagerCapabilityOperations` pass the publication runtime as the third argument, and without
  it every `contentId` is not found. Malformed or missing selections return 400 or 404, provider failures
  return `social_analytics_unavailable`, and the local Facebook fixture answers insight requests.

  Retrieval accepts an optional reporting `window` and passes it to Social 0.8.0, together with the
  authorization reference of the server-resolved connection. Clients cannot supply that reference.

## 2.0.0

### Major Changes

- 43c55a5: Social Manager connections now record, when an authorization completes, whether the trusted host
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

## 1.9.4

### Patch Changes

- 55e7e6f: Require Devtools 3.4.46 or newer in applications generated by the Expo materializer.

## 1.9.3

### Patch Changes

- 74bfbb9: Move to the current owner releases (Contracts 31, Expo Runtime 11, Templates 13.32.9, Runtime 6.8.11, Navigator 3.16, Permissions 0.4.22). Installing Projects no longer pulls in `@ankhorage/studio-authoring`.

## 1.9.2

### Patch Changes

- a74761c: Align Projects with the published Contracts and Templates materialization contract so release builds resolve compatible theme types.
- 286d07a: Keep historical publication attempts out of `projects.social.content.list`: cancelled runs,
  superseded failed or timed-out runs, and failed or timed-out runs of a post whose editable draft is
  listed. All attempts remain available from the publication history and each draft's publications.

## 1.9.1

### Patch Changes

- a3957be: Show the pinned draft title in Social Manager calendar events and add `provider`, `channel`, `mediaIds`, and `publicationStatus` as event metadata.
- a4c92f2: Omit the redundant draft row from `projects.social.content.list` when every destination of the current draft revision has a pending, running, approval-waiting or succeeded publication run.

## 1.9.0

### Minor Changes

- f4e638f: `projects.social.publications.schedule` now also accepts `localDate` (`YYYY-MM-DD`), `localTime`
  (`HH:mm`), and an IANA `timeZone` instead of `runAt`. The trusted host resolves them to the canonical
  UTC instant and rejects invalid, past, nonexistent, or ambiguous local times. Existing `runAt` requests
  are unchanged.

## 1.8.0

### Minor Changes

- 4535ee0: Add an authoritative flat Social Manager Content Hub read projection for current drafts and publication runs.

## 1.7.0

### Minor Changes

- 7ba8e4a: Expose redacted, exact-revision publication details on Social Manager draft lists for Content Hub reads.

## 1.6.1

### Patch Changes

- b42e390: Support bounded multi-megabyte Social Manager media uploads on the local trusted host.

## 1.6.0

### Minor Changes

- 6e2b20a: Persist verified Templates provenance on template-based Projects and materialize only that selector.

## 1.5.3

### Patch Changes

- 82d1755: Reject unsupported Cognito authentication when composing trusted Workers.

## 1.5.2

### Patch Changes

- 4a5868b: Emit Worker imports and operation-map keys in canonical lint order.

## 1.5.1

### Patch Changes

- 8909eed: Emit lint-clean generated Worker sources and canonically ordered package manifests.

## 1.5.0

### Minor Changes

- 6e3d1cc: Add the `projects.restore` operation to restore a project-local AppManifest revision as a new immutable revision with optimistic concurrency protection.

## 1.4.0

### Minor Changes

- 560ee93: Add credential-free, bounded LINDAS Zefix company discovery to the trusted Worker composition.

## 1.3.2

### Patch Changes

- 457adc6: Update Expo materialization to use current published owner dependencies and Worker dependency floors.

## 1.3.1

### Patch Changes

- 07fafd9: Include Navigator's published dependency requirements in the generated Expo application `package.json`.

## 1.3.0

### Minor Changes

- eb897ab: Compose declared database operations in the generated Worker through the published `@ankhorage/api` 0.10.0 authorized runtime. The Worker resolves data sources, collections and internal database operations from the AppManifest, binds the configured `DbAdapter` through the Postgres provider boundary, and keeps the authenticated Worker transport and Zefix integration.

## 1.2.0

### Minor Changes

- 017e0da: Publish `deriveProjectIdentity` so trusted hosts derive the canonical project identity from the owner implementation.

## 1.1.0

### Minor Changes

- f386e8d: Compose the published Zefix legal-form descriptor through the trusted host and Worker materialization, and write current Projects dependencies into generated applications.

## 1.0.0

### Major Changes

- e96c06f: Replace the legacy `createProjectRepositoryFileSystemAsync` export with
  `createProjectRepositoryLocalAsync`, which uses `@ankhorage/db-fs` through the canonical database
  repository and safely imports retained W1/W2 project files.

## 0.12.0

### Minor Changes

- 1eb314b: Add provider-neutral project persistence. `createProjectRepositoryDb` implements the existing `ProjectRepository` port over any published `DbAdapter` with tenant-scoped records and version-guarded optimistic concurrency, and `transferProjectAsync` explicitly transfers a validated project and its referenced assets between two trusted compositions (local to cloud or cloud to local) with authorization, fast-forward-only conflict handling and no silent overwrites.

## 0.11.5

### Patch Changes

- 45ff97f: Consume the published Expo SDK 58 and ZORA 29 generation contract by updating `@ankhorage/expo-runtime` to 9.0.0 and `@ankhorage/templates` to 13.1.9.

## 0.11.4

### Patch Changes

- 1782b50: Consume the published Expo SDK 58 platform contract (Expo Runtime 8, Navigator 3.9.11, Runtime 5.10.3, Templates 13.1.7).

## 0.11.3

### Patch Changes

- de5c6a8: Accept canonical Social Manager media identifiers in the trusted local server's bounded route parameters.

## 0.11.2

### Patch Changes

- c017bd8: Update Templates to support materializing the Social Media Manager template.
- 09f8e15: Update Templates to support materializing the Social Media Manager template.

## 0.11.1

### Patch Changes

- 4e0d849: Generate Social Manager applications with the Projects release that owns their publication calendar projection.

## 0.11.0

### Minor Changes

- a9abab1: Publish caller-scoped social publication Calendar events from durable scheduled publication runs.

## 0.10.1

### Patch Changes

- 772eb52: Deliver authenticated immutable Social Manager media bytes and meaningful media display names.

## 0.10.0

### Minor Changes

- db9519d: Add a public plain universal Expo application materializer backed by Expo Runtime's released scaffold.

## 0.9.5

### Patch Changes

- 8498df7: Emit bounded, JSON-backed generated manifest modules so materialized applications satisfy source-size and serialization lint rules.

## 0.9.4

### Patch Changes

- 1b083ab: Resolve provider-native Instagram and Pinterest target identities for authorized local Social Manager previews.

## 0.9.3

### Patch Changes

- 30936d6: Resolve generated Runtime screen imports through the Expo application alias at every route depth.

## 0.9.2

### Patch Changes

- e297618: Correct the local Social Manager API route registration and permit authenticated Expo Web development requests.

## 0.9.1

### Patch Changes

- fdf768d: Serialize optional manifest fields with standard JSON object semantics during Expo project materialization.

## 0.9.0

### Minor Changes

- 572c462: Add `createTrustedZefixWorkerHandler`, a Fetch-standard Zefix host for Cloudflare Workers composed from injected verified-caller authentication, an application operation allowlist, a durable request budget and server-side Basic credentials. Every admitted request is bounded by the reservation's abort signal and issues exactly one upstream request: redirects are rejected and a second call is refused.

  Add the Worker-safe `@ankhorage/projects/worker` entrypoint with `createTrustedZefixWorkerEntry`, which resolves Neon Auth verification, the PostgreSQL budget, `ANKH_AUTH_ALLOWED_SUBJECTS` and the Zefix credentials from Worker bindings server-side and fails closed.

  `createExpoProjectMaterializer` now generates the server-only Worker entry `src/worker/index.ts` and the `build:web` (`dist/web`) and `build:worker` (`dist/worker/index.js`) scripts for manifests with a Workers environment, through the canonical materialization pipeline.

## 0.8.0

### Minor Changes

- 7ea9bfb: Add durable Flow permit security composition for trusted Social Manager publication hosts.
- 8001230: Add trusted Social Manager media, provider capability, preview, analytics, and explicit local provider fixture compositions.
- 7c1dd85: Add authenticated Social Manager draft operations and durable private local stores for draft,
  Connection, and Social provider operation state.
- 542b668: Generate a manifest-declared, loopback-only trusted Social Manager development server with durable Flow worker lifecycle composition.

## 0.7.3

### Patch Changes

- 66ee5bf: Adopt Contracts 27 for project lifecycle contracts.

## 0.7.2

### Patch Changes

- 49890b0: Emit formatter-compliant TypeScript for generated application manifests.

## 0.7.1

### Patch Changes

- 2a3a145: Generate the opt-in public root redirect and Runtime provider wrapper for Expo project materializations.

## 0.7.0

### Minor Changes

- 6a34f31: Materialize standalone Expo projects with the canonical TypeScript and Devtools toolchain, including the local Devtools synchronization command.

## 0.6.0

### Minor Changes

- 3acac07: Materialize Expo Runtime manifest screen bindings and their declared runtime dependencies into standalone Expo projects.

## 0.5.0

### Minor Changes

- b4e4636: Add a trusted, project-scoped Zefix host composition for authenticated Fastify deployments.

## 0.4.0

### Minor Changes

- 732e90d: Add a public Expo project materializer composed from published Templates, Navigator, and Expo Runtime APIs.

## 0.3.0

### Minor Changes

- 1b58709: Expose the approved API handler resolver for scoped project actions and immutable revision lookup.

## 0.2.1

### Patch Changes

- a6d9b3f: chore: add canonical repository metadata

## 0.2.0

### Minor Changes

- b99d896: Persist validated AppManifest drafts as conflict-safe immutable project revisions and add explicit revision materialization delegation.

All notable changes to this project are documented through Changesets.
