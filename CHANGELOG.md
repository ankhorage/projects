# Changelog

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
