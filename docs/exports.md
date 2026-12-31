# Public API

## composeUwmHostApiDefinition

Kind: `function`
Module: `src/features/trusted-uwm-host/domain/composeUwmHostApiDefinition.ts`
Source: `src/features/trusted-uwm-host/domain/composeUwmHostApiDefinition.ts:11:1`

Add the declared host operations to the Urban Water Monitor internal database API.

### Signatures

- `(definition: InternalRestApiDefinition) => InternalRestApiDefinition`
  - definition: `InternalRestApiDefinition`
  - returns: `InternalRestApiDefinition`

## ConnectionFileSystemStore

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/adapters/createConnectionFileSystemStoreAsync.ts`
Source: `src/features/trusted-social-manager-host/adapters/createConnectionFileSystemStoreAsync.ts:23:1`

## createConnectionFileSystemStoreAsync

Kind: `function`
Module: `src/features/trusted-social-manager-host/adapters/createConnectionFileSystemStoreAsync.ts`
Source: `src/features/trusted-social-manager-host/adapters/createConnectionFileSystemStoreAsync.ts:50:1`

Create private single-writer filesystem persistence for Connection's credential-free ports.
The directory is assigned to one process and one adapter instance; cross-process writers are
deliberately unsupported and require a database adapter with external coordination.

### Signatures

- `(directory: string) => Promise<Readonly<{ connectionRepository: ConnectionRepositoryPort; delegatedAuthorizationRepository: DelegatedAuthorizationRepositoryPort; revocationRepository: RevocationRepositoryPort; targetDiscovery: ConnectionTargetDiscoveryPort; listConnectionsAsync: (scope: Readonly<{ actorId: string; environmentId: string; projectId: string; tenantId: string; }>) => Promise<readonly SocialManagerConnectionRecord[]>; }>>`
  - directory: `string`
  - returns: `Promise<Readonly<{ connectionRepository: ConnectionRepositoryPort; delegatedAuthorizationRepository: DelegatedAuthorizationRepositoryPort; revocationRepository: RevocationRepositoryPort; targetDiscovery: ConnectionTargetDiscoveryPort; listConnectionsAsync: (scope: Readonly<{ actorId: string; environmentId: string; projectId: string; tenantId: string; }>) => Promise<readonly SocialManagerConnectionRecord[]>; }>>`

## createExpoProjectMaterializer

Kind: `function`
Module: `src/features/projects/composition/createExpoProjectMaterializer.ts`
Source: `src/features/projects/composition/createExpoProjectMaterializer.ts:83:1`

Create the public, caller-targeted Expo materializer for stored immutable project revisions.

### Signatures

- `(input: CreateExpoProjectMaterializerInput) => ExpoProjectMaterializer`
  - input: `CreateExpoProjectMaterializerInput`
  - returns: `ExpoProjectMaterializer`

## CreateExpoProjectMaterializerInput

Kind: `type`
Module: `src/features/projects/composition/createExpoProjectMaterializer.ts`
Source: `src/features/projects/composition/createExpoProjectMaterializer.ts:28:1`

Inputs fixed by the host before materializing one immutable Projects revision.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| applicationBindingContext | property | `import("@ankhorage/expo-runtime/generated-app").ExpoRuntimeGeneratedAppBindingContextEntry \| undefined` | no |  |
| applicationCapabilityExecutor | property | `import("@ankhorage/expo-runtime/generated-app").ExpoRuntimeGeneratedAppCapabilityExecutorEntry \| undefined` | no |  |
| applicationDependencies | property | `Readonly<Record<string, string>>` | no |  |
| applicationDirectory | property | `string` | no |  |
| componentRegistryEntries | property | `readonly ExpoRuntimeGeneratedAppComponentRegistryEntry[]` | no |  |
| navigator | property | `NavigatorMaterializationInput` | yes |  |
| resolveLockfileAsync | property | `(packageSource: string) => Promise<string>` | no |  |
| sameOriginInternalApiIds | property | `readonly string[] \| undefined` | no |  |
| socialManagerDeclarativeHost | property | `SocialManagerDeclarativeHostMaterialization` | no |  |
| socialManagerProductionServer | property | `SocialManagerProductionServerMaterialization` | no |  |
| targetDirectory | property | `string` | yes |  |
| targetEnvironment | property | `string` | no |  |
| template | property | `Readonly<{ category: import("@ankhorage/contracts").AppCategory; slug: string; }>` | no |  |
| trustedUwmHost | property | `TrustedUwmHostServerMaterialization` | no |  |

## CreateProjectInput

Kind: `unknown`
Module: `src/types/projects.ts`
Source: `src/types/projects.ts:23:1`

## createProjectRepositoryDb

Kind: `function`
Module: `src/features/projects/adapters/createProjectRepositoryDb.ts`
Source: `src/features/projects/adapters/createProjectRepositoryDb.ts:37:1`

Create the project repository port over any published `DbAdapter`, scoped to one tenant.

The canonical `Project` document is stored unchanged in `project`. Mutations are guarded by a
version and incarnation filters so a concurrent writer is detected by the provider's atomic
filtered update. Retries stay within the original record incarnation and never mutate a
delete/recreate successor.

### Signatures

- `(options: Readonly<{ db: DbAdapter; tenantId: string; table?: string; }>) => ProjectRepository`
  - options: `Readonly<{ db: DbAdapter; tenantId: string; table?: string; }>`
  - returns: `ProjectRepository`

## createProjectRepositoryLocalAsync

Kind: `function`
Module: `src/features/projects/composition/createProjectRepositoryLocalAsync.ts`
Source: `src/features/projects/composition/createProjectRepositoryLocalAsync.ts:13:1`

Create local project persistence over db-fs and safely import any legacy project documents.

### Signatures

- `(options: Readonly<{ directory: string; }>) => Promise<ProjectRepository>`
  - options: `Readonly<{ directory: string; }>`
  - returns: `Promise<ProjectRepository>`

## createProjectsApiHandlerResolver

Kind: `function`
Module: `src/features/projects/composition/createProjectsApiHandlerResolver.ts`
Source: `src/features/projects/composition/createProjectsApiHandlerResolver.ts:30:1`

Create the Projects-owned resolver for host-approved server API operations.

### Signatures

- `(input: Readonly<{ repository: ProjectRepository; allowDelete?: boolean; materializer?: ProjectMaterializer; }>) => ApiHandlerResolver`
  - input: `Readonly<{ repository: ProjectRepository; allowDelete?: boolean; materializer?: ProjectMaterializer; }>`
  - returns: `ApiHandlerResolver`

## createSocialManagerCapabilityOperations

Kind: `function`
Module: `src/features/trusted-social-manager-host/composition/createSocialManagerCapabilityOperations.ts`
Source: `src/features/trusted-social-manager-host/composition/createSocialManagerCapabilityOperations.ts:61:1`

Bind capability and content preparation to immutable drafts, and analytics to owned destinations.
Post analytics needs the publication runtime, whose receipts prove that a `contentId` was published.

### Signatures

- `(input: Readonly<{ drafts: SocialManagerDraftStore; now: () => string; resolveAnalyticsBindingAsync: (caller: SocialManagerCaller, destination: SocialManagerDestination) => Promise<SocialManagerAnalyticsBinding | undefined>; resolveBindingAsync: (caller: SocialManagerCaller, destination: SocialManagerDestination) => Promise<SocialManagerPublicationBinding | undefined>; resolveMediaAsync: (caller: SocialManagerCaller, mediaIds: readonly string[]) => Promise<readonly SocialMediaRef[]>; resolveAccountAnalyticsBindingAsync?: (caller: SocialManagerCaller, selection: Pick<SocialManagerDestination, "connectionId" | "targetId">) => Promise<SocialManagerAnalyticsBinding | undefined>; }>, callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined, publications?: { readonly runtime: import("@ankhorage/flow").FlowRuntime; readonly subscribePublicationCommits: (listener: (owner: SocialManagerCaller) => void) => () => void; readonly resolveLocalRunAt: (local: import("../../../types/socialManagerPublication.js").SocialManagerLocalSchedule) => ReturnType<typeof import("../domain/resolveLocalRunAt.js").resolveLocalRunAt>; readonly runDraftDeletionAsync: <Result>(scope: import("../../../types/socialManager.js").SocialManagerScope, draftId: string, operationAsync: () => Promise<Result>) => Promise<import("@ankhorage/utility/concurrency").ExclusiveKeyedAsyncResult<Result>>; readonly scheduleAsync: (request: import("../../../types/socialManagerPublication.js").SocialManagerPublicationRequest) => Promise<{ readonly approvalId: string; readonly run: Awaited<ReturnType<import("@ankhorage/flow").FlowRuntime["triggerAsync"]>>; }>; } | undefined) => Readonly<Record<string, Readonly<{ handler: ApiHandler; intent: "create" | "read"; method: "GET" | "POST"; }>>>`
  - callerOf: `(request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined`
  - input: `Readonly<{ drafts: SocialManagerDraftStore; now: () => string; resolveAnalyticsBindingAsync: (caller: SocialManagerCaller, destination: SocialManagerDestination) => Promise<SocialManagerAnalyticsBinding | undefined>; resolveBindingAsync: (caller: SocialManagerCaller, destination: SocialManagerDestination) => Promise<SocialManagerPublicationBinding | undefined>; resolveMediaAsync: (caller: SocialManagerCaller, mediaIds: readonly string[]) => Promise<readonly SocialMediaRef[]>; resolveAccountAnalyticsBindingAsync?: (caller: SocialManagerCaller, selection: Pick<SocialManagerDestination, "connectionId" | "targetId">) => Promise<SocialManagerAnalyticsBinding | undefined>; }>`
  - publications: `{ readonly runtime: import("@ankhorage/flow").FlowRuntime; readonly subscribePublicationCommits: (listener: (owner: SocialManagerCaller) => void) => () => void; readonly resolveLocalRunAt: (local: import("../../../types/socialManagerPublication.js").SocialManagerLocalSchedule) => ReturnType<typeof import("../domain/resolveLocalRunAt.js").resolveLocalRunAt>; readonly runDraftDeletionAsync: <Result>(scope: import("../../../types/socialManager.js").SocialManagerScope, draftId: string, operationAsync: () => Promise<Result>) => Promise<import("@ankhorage/utility/concurrency").ExclusiveKeyedAsyncResult<Result>>; readonly scheduleAsync: (request: import("../../../types/socialManagerPublication.js").SocialManagerPublicationRequest) => Promise<{ readonly approvalId: string; readonly run: Awaited<ReturnType<import("@ankhorage/flow").FlowRuntime["triggerAsync"]>>; }>; } | undefined` (optional)
  - returns: `Readonly<Record<string, Readonly<{ handler: ApiHandler; intent: "create" | "read"; method: "GET" | "POST"; }>>>`

## createSocialManagerContentOperations

Kind: `function`
Module: `src/features/trusted-social-manager-host/composition/createSocialManagerContentOperations.ts`
Source: `src/features/trusted-social-manager-host/composition/createSocialManagerContentOperations.ts:19:1`

Bind the flat authoritative Content Hub projection to the authenticated caller.

### Signatures

- `(drafts: SocialManagerDraftStore, scope: SocialManagerScope, runtime: { readonly runtime: import("@ankhorage/flow").FlowRuntime; readonly subscribePublicationCommits: (listener: (owner: SocialManagerCaller) => void) => () => void; readonly resolveLocalRunAt: (local: import("../../../index.js").SocialManagerLocalSchedule) => ReturnType<typeof import("../domain/resolveLocalRunAt.js").resolveLocalRunAt>; readonly runDraftDeletionAsync: <Result>(scope: SocialManagerScope, draftId: string, operationAsync: () => Promise<Result>) => Promise<import("@ankhorage/utility/concurrency").ExclusiveKeyedAsyncResult<Result>>; readonly scheduleAsync: (request: import("../../../index.js").SocialManagerPublicationRequest) => Promise<{ readonly approvalId: string; readonly run: Awaited<ReturnType<import("@ankhorage/flow").FlowRuntime["triggerAsync"]>>; }>; } | undefined, callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined) => Readonly<Record<string, Readonly<{ handler: ApiHandler; intent: "read"; method: "GET"; }>>>`
  - callerOf: `(request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined`
  - drafts: `SocialManagerDraftStore`
  - runtime: `{ readonly runtime: import("@ankhorage/flow").FlowRuntime; readonly subscribePublicationCommits: (listener: (owner: SocialManagerCaller) => void) => () => void; readonly resolveLocalRunAt: (local: import("../../../index.js").SocialManagerLocalSchedule) => ReturnType<typeof import("../domain/resolveLocalRunAt.js").resolveLocalRunAt>; readonly runDraftDeletionAsync: <Result>(scope: SocialManagerScope, draftId: string, operationAsync: () => Promise<Result>) => Promise<import("@ankhorage/utility/concurrency").ExclusiveKeyedAsyncResult<Result>>; readonly scheduleAsync: (request: import("../../../index.js").SocialManagerPublicationRequest) => Promise<{ readonly approvalId: string; readonly run: Awaited<ReturnType<import("@ankhorage/flow").FlowRuntime["triggerAsync"]>>; }>; } | undefined`
  - scope: `SocialManagerScope`
  - returns: `Readonly<Record<string, Readonly<{ handler: ApiHandler; intent: "read"; method: "GET"; }>>>`

## createSocialManagerDraftStoreAsync

Kind: `function`
Module: `src/features/trusted-social-manager-host/adapters/createSocialManagerDraftStoreAsync.ts`
Source: `src/features/trusted-social-manager-host/adapters/createSocialManagerDraftStoreAsync.ts:24:1`

Persist immutable draft revisions for one local development host.
The configured directory must be private and trusted. Assign it to one writer
process and one adapter instance; this is not a distributed database adapter.

### Signatures

- `(directory: string) => Promise<SocialManagerDraftStore>`
  - directory: `string`
  - returns: `Promise<SocialManagerDraftStore>`

## createSocialManagerFlowSecurityAsync

Kind: `function`
Module: `src/features/trusted-social-manager-host/adapters/createSocialManagerFlowSecurityAsync.ts`
Source: `src/features/trusted-social-manager-host/adapters/createSocialManagerFlowSecurityAsync.ts:44:1`

Compose Flow's canonical permit boundary with host-owned durable publication approvals and claims.
Approval lookup derives the exact operation identity from the immutable Flow revision.

### Signatures

- `(directory: string, input: Readonly<{ audit: FlowSecurityAuditPort; grants: readonly FlowSecurityGrant[]; rateLimit: FlowRateLimitPort; scope: Readonly<{ environmentId: string; projectId: string; tenantId: string; }>; secretStore: SecretStoreAdapter; store: FlowRuntimeStorePort; }>) => Promise<FlowSecurityPort>`
  - directory: `string`
  - input: `Readonly<{ audit: FlowSecurityAuditPort; grants: readonly FlowSecurityGrant[]; rateLimit: FlowRateLimitPort; scope: Readonly<{ environmentId: string; projectId: string; tenantId: string; }>; secretStore: SecretStoreAdapter; store: FlowRuntimeStorePort; }>`
  - returns: `Promise<FlowSecurityPort>`

## CreateSocialManagerFlowSecurityInput

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/adapters/createSocialManagerFlowSecurityAsync.ts`
Source: `src/features/trusted-social-manager-host/adapters/createSocialManagerFlowSecurityAsync.ts:26:1`

## createSocialManagerLocalProviderFixtures

Kind: `function`
Module: `src/features/trusted-social-manager-host/composition/createSocialManagerLocalProviderFixtures.ts`
Source: `src/features/trusted-social-manager-host/composition/createSocialManagerLocalProviderFixtures.ts:40:1`

Compose deterministic local protocol boundaries for explicitly selected development fixtures.
This factory never receives credentials or network endpoints; production hosts must inject their
own provider boundaries instead.

### Signatures

- `(input: Readonly<{ operations: SocialOperationStores; now: () => string; }>) => Readonly<{ analytics: Readonly<Record<"facebook" | "instagram" | "linkedin" | "pinterest", SocialAnalyticsAdapter>>; authorization: TrustedDelegatedAuthorizationAdapter; providers: Readonly<Record<"facebook" | "instagram" | "linkedin" | "pinterest", SocialProviderPort>>; revocation: Readonly<{ credentials: TrustedCredentialRemovalPort; provider: TrustedProviderRevocationPort; }>; healthAsync: (connection: ManagedConnection) => Promise<AuthorizationHealthSnapshot>; }>`
  - input: `Readonly<{ operations: SocialOperationStores; now: () => string; }>`
  - returns: `Readonly<{ analytics: Readonly<Record<"facebook" | "instagram" | "linkedin" | "pinterest", SocialAnalyticsAdapter>>; authorization: TrustedDelegatedAuthorizationAdapter; providers: Readonly<Record<"facebook" | "instagram" | "linkedin" | "pinterest", SocialProviderPort>>; revocation: Readonly<{ credentials: TrustedCredentialRemovalPort; provider: TrustedProviderRevocationPort; }>; healthAsync: (connection: ManagedConnection) => Promise<AuthorizationHealthSnapshot>; }>`

## createSocialManagerMediaOperations

Kind: `function`
Module: `src/features/trusted-social-manager-host/composition/createSocialManagerMediaOperations.ts`
Source: `src/features/trusted-social-manager-host/composition/createSocialManagerMediaOperations.ts:21:1`

Bind immutable caller-owned media operations to authenticated HTTP delivery.

### Signatures

- `(input: Readonly<{ store: SocialManagerMediaStore; isReferencedAsync: (caller: SocialManagerCaller, mediaId: string) => Promise<boolean>; }>, callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined) => Readonly<Record<string, Readonly<{ handler: ApiHandler; intent: "create" | "delete" | "read"; method: "DELETE" | "GET" | "POST"; }>>>`
  - callerOf: `(request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined`
  - input: `Readonly<{ store: SocialManagerMediaStore; isReferencedAsync: (caller: SocialManagerCaller, mediaId: string) => Promise<boolean>; }>`
  - returns: `Readonly<Record<string, Readonly<{ handler: ApiHandler; intent: "create" | "delete" | "read"; method: "DELETE" | "GET" | "POST"; }>>>`

## createSocialManagerMediaPreflight

Kind: `function`
Module: `src/features/trusted-social-manager-host/adapters/createSocialManagerMediaPreflight.ts`
Source: `src/features/trusted-social-manager-host/adapters/createSocialManagerMediaPreflight.ts:10:1`

Build provider-capability media validation from immutable host-owned media metadata.

### Signatures

- `(media: SocialManagerMediaStore, getCapabilityAsync: (command: SocialActionCommand) => Promise<null | SocialProviderCapability>) => SocialMediaPreflightPort`
  - getCapabilityAsync: `(command: SocialActionCommand) => Promise<null | SocialProviderCapability>`
  - media: `SocialManagerMediaStore`
  - returns: `SocialMediaPreflightPort`

## createSocialManagerMediaStoreAsync

Kind: `function`
Module: `src/features/trusted-social-manager-host/adapters/createSocialManagerMediaStoreAsync.ts`
Source: `src/features/trusted-social-manager-host/adapters/createSocialManagerMediaStoreAsync.ts:44:1`

Persist immutable caller-owned Social media for one private local host directory.
Media identifiers contain both a server-derived scope hash and content hash, so they
remain stable across restarts without making mutable filenames part of publication state.

### Signatures

- `(directory: string) => Promise<SocialManagerMediaStore>`
  - directory: `string`
  - returns: `Promise<SocialManagerMediaStore>`

## createSocialManagerProvider

Kind: `function`
Module: `src/features/trusted-social-manager-host/composition/createSocialManagerProvider.ts`
Source: `src/features/trusted-social-manager-host/composition/createSocialManagerProvider.ts:28:1`

Construct a provider bound to one trusted authorization, never from browser-supplied transport options.

### Signatures

- `(configuration: SocialManagerProviderConfiguration) => { readonly analytics: SocialAnalyticsAdapter; readonly provider: SocialProviderPort; }`
  - configuration: `SocialManagerProviderConfiguration`
  - returns: `{ readonly analytics: SocialAnalyticsAdapter; readonly provider: SocialProviderPort; }`

## createSocialManagerPublicationRuntime

Kind: `function`
Module: `src/features/trusted-social-manager-host/application/createSocialManagerPublicationRuntime.ts`
Source: `src/features/trusted-social-manager-host/application/createSocialManagerPublicationRuntime.ts:35:1`

Compose the released Flow engine with one protected Social operation and immutable draft references.

### Signatures

- `(input: SocialManagerPublicationDependencies) => { readonly runtime: FlowRuntime; readonly subscribePublicationCommits: CommitFeed["subscribe"]; readonly resolveLocalRunAt: (local: SocialManagerLocalSchedule) => ReturnType<typeof resolveLocalRunAt>; readonly runDraftDeletionAsync: <Result>(scope: SocialManagerScope, draftId: string, operationAsync: () => Promise<Result>) => Promise<ExclusiveKeyedAsyncResult<Result>>; readonly scheduleAsync: (request: SocialManagerPublicationRequest) => Promise<{ readonly approvalId: string; readonly run: Awaited<ReturnType<FlowRuntime["triggerAsync"]>>; }>; }`
  - input: `SocialManagerPublicationDependencies`
  - returns: `{ readonly runtime: FlowRuntime; readonly subscribePublicationCommits: CommitFeed["subscribe"]; readonly resolveLocalRunAt: (local: SocialManagerLocalSchedule) => ReturnType<typeof resolveLocalRunAt>; readonly runDraftDeletionAsync: <Result>(scope: SocialManagerScope, draftId: string, operationAsync: () => Promise<Result>) => Promise<ExclusiveKeyedAsyncResult<Result>>; readonly scheduleAsync: (request: SocialManagerPublicationRequest) => Promise<{ readonly approvalId: string; readonly run: Awaited<ReturnType<FlowRuntime["triggerAsync"]>>; }>; }`

## createSocialOperationStoresAsync

Kind: `function`
Module: `src/features/trusted-social-manager-host/adapters/createSocialOperationStoresAsync.ts`
Source: `src/features/trusted-social-manager-host/adapters/createSocialOperationStoresAsync.ts:50:1`

Create filesystem-backed Social provider operation stores for one trusted local host.
The directory is explicitly single-writer: atomic writes and this mutex coordinate one
adapter instance, while multiple processes require an external lock.

### Signatures

- `(directory: string) => Promise<Readonly<{ facebookPages: FacebookPagesOperationStore; instagramProfessional: InstagramProfessionalOperationStore; linkedin: LinkedinOperationStore; pinterest: PinterestOperationStore; }>>`
  - directory: `string`
  - returns: `Promise<Readonly<{ facebookPages: FacebookPagesOperationStore; instagramProfessional: InstagramProfessionalOperationStore; linkedin: LinkedinOperationStore; pinterest: PinterestOperationStore; }>>`

## createTrustedSocialManagerDeclarativeServerAsync

Kind: `function`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerDeclarativeServerAsync.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerDeclarativeServerAsync.ts:19:1`

Run one authenticated HTTP and worker lifecycle from the package-owned composition.

### Signatures

- `(input: Readonly<{ manifest: AppManifest; policy: SocialManagerDeclarativeHostPolicy; projectId: string; supabase: Readonly<{ anonKey: string; url: string; }>; targetEnvironment: string; }>) => Promise<Readonly<{ closeAsync: () => Promise<void>; listenAsync: () => Promise<void>; }>>`
  - input: `Readonly<{ manifest: AppManifest; policy: SocialManagerDeclarativeHostPolicy; projectId: string; supabase: Readonly<{ anonKey: string; url: string; }>; targetEnvironment: string; }>`
  - returns: `Promise<Readonly<{ closeAsync: () => Promise<void>; listenAsync: () => Promise<void>; }>>`

## CreateTrustedSocialManagerDeclarativeServerInput

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerDeclarativeServerAsync.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerDeclarativeServerAsync.ts:10:1`

## createTrustedSocialManagerFileSystemPersistenceAsync

Kind: `function`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerFileSystemPersistenceAsync.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerFileSystemPersistenceAsync.ts:27:1`

Compose the private, single-writer local stores required by a trusted Social Manager host.
Credentials remain behind the injected trusted authorization and provider boundaries.

### Signatures

- `(directory: string) => Promise<Readonly<{ connection: ConnectionFileSystemStore; drafts: SocialManagerDraftStore; media: SocialManagerMediaStore; operations: SocialOperationStores; }>>`
  - directory: `string`
  - returns: `Promise<Readonly<{ connection: ConnectionFileSystemStore; drafts: SocialManagerDraftStore; media: SocialManagerMediaStore; operations: SocialOperationStores; }>>`

## createTrustedSocialManagerHost

Kind: `function`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerHost.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerHost.ts:104:1`

Compose the Social Manager draft operations with authenticated, scoped API delivery.
Unimplemented provider or execution operations are not registered or simulated.

### Signatures

- `(input: Readonly<{ appId: string; definition: InternalRestApiDefinition; drafts: SocialManagerDraftStore; scope: SocialManagerScope; capabilities?: SocialManagerCapabilityHostDependencies; connection?: SocialManagerConnectionHostDependencies; media?: SocialManagerMediaHostDependencies; publication?: SocialManagerPublicationHostDependencies; authenticateCallerAsync: (request: ApiRequest) => Promise<SocialManagerCaller | undefined>; authorizeCallerAsync: (input: Readonly<{ appId: string; caller: SocialManagerCaller; operationId: string; }>) => Promise<boolean>; }>) => Readonly<{ composition: ComposeAuthorizedApiRuntimeOptions; registerFastifyAsync: (server: FastifyInstance, options?: RegisterFastifyApiOptions) => Promise<unknown>; createPublicationInvalidationSourceAsync?: (request: ApiRequest) => Promise<SocialManagerPublicationInvalidationSource | undefined>; startWorkerAsync?: () => Readonly<{ stop: () => Promise<void>; }>; }>`
  - input: `Readonly<{ appId: string; definition: InternalRestApiDefinition; drafts: SocialManagerDraftStore; scope: SocialManagerScope; capabilities?: SocialManagerCapabilityHostDependencies; connection?: SocialManagerConnectionHostDependencies; media?: SocialManagerMediaHostDependencies; publication?: SocialManagerPublicationHostDependencies; authenticateCallerAsync: (request: ApiRequest) => Promise<SocialManagerCaller | undefined>; authorizeCallerAsync: (input: Readonly<{ appId: string; caller: SocialManagerCaller; operationId: string; }>) => Promise<boolean>; }>`
  - returns: `Readonly<{ composition: ComposeAuthorizedApiRuntimeOptions; registerFastifyAsync: (server: FastifyInstance, options?: RegisterFastifyApiOptions) => Promise<unknown>; createPublicationInvalidationSourceAsync?: (request: ApiRequest) => Promise<SocialManagerPublicationInvalidationSource | undefined>; startWorkerAsync?: () => Readonly<{ stop: () => Promise<void>; }>; }>`

## createTrustedSocialManagerHostAsync

Kind: `function`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerHost.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerHost.ts:143:1`

Compose the canonical durable Flow security port and publication runtime before HTTP delivery.
The embedding host supplies its durable store, audit, grant, rate-limit, and secret boundaries.

### Signatures

- `(input: CreateTrustedSocialManagerHostAsyncInput) => Promise<Readonly<{ composition: ComposeAuthorizedApiRuntimeOptions; registerFastifyAsync: (server: FastifyInstance, options?: RegisterFastifyApiOptions) => Promise<unknown>; createPublicationInvalidationSourceAsync?: (request: ApiRequest) => Promise<SocialManagerPublicationInvalidationSource | undefined>; startWorkerAsync?: () => Readonly<{ stop: () => Promise<void>; }>; }>>`
  - input: `CreateTrustedSocialManagerHostAsyncInput`
  - returns: `Promise<Readonly<{ composition: ComposeAuthorizedApiRuntimeOptions; registerFastifyAsync: (server: FastifyInstance, options?: RegisterFastifyApiOptions) => Promise<unknown>; createPublicationInvalidationSourceAsync?: (request: ApiRequest) => Promise<SocialManagerPublicationInvalidationSource | undefined>; startWorkerAsync?: () => Readonly<{ stop: () => Promise<void>; }>; }>>`

## CreateTrustedSocialManagerHostAsyncInput

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerHost.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerHost.ts:65:1`

## CreateTrustedSocialManagerHostInput

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerHost.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerHost.ts:50:1`

## createTrustedSocialManagerLocalServerAsync

Kind: `function`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerLocalServerAsync.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerLocalServerAsync.ts:51:1`

Compose the explicitly enabled loopback-only Social Manager development server.
It shares one durable Flow runtime between authenticated HTTP operations and the worker.

### Signatures

- `(input: Readonly<{ readonly appId: string; readonly caller: SocialManagerCaller; readonly dataDirectory: string; readonly definition: InternalRestApiDefinition; readonly development: Readonly<{ readonly enabled: true; readonly hostname: "127.0.0.1" | "::1"; readonly token: string; }>; readonly scope: SocialManagerScope; }>) => Promise<Readonly<{ readonly closeAsync: () => Promise<void>; readonly listenAsync: (port: number) => Promise<void>; }>>`
  - input: `Readonly<{ readonly appId: string; readonly caller: SocialManagerCaller; readonly dataDirectory: string; readonly definition: InternalRestApiDefinition; readonly development: Readonly<{ readonly enabled: true; readonly hostname: "127.0.0.1" | "::1"; readonly token: string; }>; readonly scope: SocialManagerScope; }>`
  - returns: `Promise<Readonly<{ readonly closeAsync: () => Promise<void>; readonly listenAsync: (port: number) => Promise<void>; }>>`

## CreateTrustedSocialManagerLocalServerAsyncInput

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerLocalServerAsync.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerLocalServerAsync.ts:12:1`

## createTrustedSocialManagerProductionHost

Kind: `function`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerProductionHost.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerProductionHost.ts:71:1`

Wire the trusted production host to Connection's delegated authorization, current target
discovery, Social provider ports, and one durable Flow runtime shared with its worker.
The embedding server owns OAuth protocol verification, credentials, grants, and transports.

### Signatures

- `(input: Readonly<{ appId: string; authorizeCallerAsync: CreateTrustedSocialManagerHostInput["authorizeCallerAsync"]; definition: InternalRestApiDefinition; persistence: Pick<TrustedSocialManagerFileSystemPersistence, "connection" | "drafts" | "media">; publication: Pick<SocialManagerPublicationDependencies, "flow">; scope: SocialManagerScope; targetDiscovery: ConnectionTargetDiscoveryPort; connection?: Pick<Connection, "authorization" | "healthAsync" | "now" | "revocation">; authenticateCallerAsync: (request: ApiRequest) => Promise<SocialManagerCaller | undefined>; resolveProviderAsync: (connection: ManagedConnection, destination: AuthorizedTargetDescriptor) => Promise<Readonly<{ analytics: SocialAnalyticsAdapter; provider: SocialProviderPort; target: SocialTargetRef; }> | undefined>; decidePublicationAuthorizationAsync?: (request: AuthorizationDecisionRequest) => Promise<AuthorizationDecision>; }>) => Readonly<{ composition: import("@ankhorage/api").ComposeAuthorizedApiRuntimeOptions; registerFastifyAsync: (server: import("fastify").FastifyInstance, options?: import("@ankhorage/api-fastify").RegisterFastifyApiOptions) => Promise<unknown>; createPublicationInvalidationSourceAsync?: (request: ApiRequest) => Promise<import("../../../types/socialManagerPublication.js").SocialManagerPublicationInvalidationSource | undefined>; startWorkerAsync?: () => Readonly<{ stop: () => Promise<void>; }>; }>`
  - input: `Readonly<{ appId: string; authorizeCallerAsync: CreateTrustedSocialManagerHostInput["authorizeCallerAsync"]; definition: InternalRestApiDefinition; persistence: Pick<TrustedSocialManagerFileSystemPersistence, "connection" | "drafts" | "media">; publication: Pick<SocialManagerPublicationDependencies, "flow">; scope: SocialManagerScope; targetDiscovery: ConnectionTargetDiscoveryPort; connection?: Pick<Connection, "authorization" | "healthAsync" | "now" | "revocation">; authenticateCallerAsync: (request: ApiRequest) => Promise<SocialManagerCaller | undefined>; resolveProviderAsync: (connection: ManagedConnection, destination: AuthorizedTargetDescriptor) => Promise<Readonly<{ analytics: SocialAnalyticsAdapter; provider: SocialProviderPort; target: SocialTargetRef; }> | undefined>; decidePublicationAuthorizationAsync?: (request: AuthorizationDecisionRequest) => Promise<AuthorizationDecision>; }>`
  - returns: `Readonly<{ composition: import("@ankhorage/api").ComposeAuthorizedApiRuntimeOptions; registerFastifyAsync: (server: import("fastify").FastifyInstance, options?: import("@ankhorage/api-fastify").RegisterFastifyApiOptions) => Promise<unknown>; createPublicationInvalidationSourceAsync?: (request: ApiRequest) => Promise<import("../../../types/socialManagerPublication.js").SocialManagerPublicationInvalidationSource | undefined>; startWorkerAsync?: () => Readonly<{ stop: () => Promise<void>; }>; }>`

## CreateTrustedSocialManagerProductionHostInput

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerProductionHost.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerProductionHost.ts:38:1`

## createTrustedUwmHost

Kind: `function`
Module: `src/features/trusted-uwm-host/composition/createTrustedUwmHost.ts`
Source: `src/features/trusted-uwm-host/composition/createTrustedUwmHost.ts:34:1`

Compose the Urban Water Monitor database and host operations for one project scope. Every request
is authenticated, matched against the scope and explicit role grants, restricted to visible
records and executed by the canonical authorized API runtime.

### Signatures

- `(input: CreateTrustedUwmHostInput) => TrustedUwmHost`
  - input: `CreateTrustedUwmHostInput`
  - returns: `TrustedUwmHost`

## CreateTrustedUwmHostInput

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:243:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| adapter | property | `DbAdapter` | yes |  |
| appId | property | `string` | yes |  |
| authenticateCallerAsync | property | `(request: ApiRequest) => Promise<undefined \| UwmCaller>` | yes |  |
| dataSources | property | `Readonly<Record<string, DatabaseDataSourceConfig>>` | yes |  |
| definition | property | `InternalRestApiDefinition` | yes |  |
| environmental | property | `Readonly<{ fetch: EndpointTestFetch; bafuLiveMaxAgeMinutes?: number; credentialResolver?: EndpointTestCredentialResolver; uwoResources?: Readonly<Record<string, Readonly<{ databasePath: string; datasetId: string; datasetName: string; attribution?: string; license?: string; url?: string; }>>>; }>` | no |  |
| eventRules | property | `UwmEventRules` | yes |  |
| files | property | `UwmFileStorage` | yes |  |
| isRecordVisibleAsync | property | `UwmRecordVisibilityPolicy` | yes |  |
| radar | property | `UwmRadarProvider` | no |  |
| roleGrants | property | `Readonly<Record<string, readonly string[]>>` | yes |  |
| scope | property | `UwmScope` | yes |  |

## createTrustedZefixHost

Kind: `function`
Module: `src/features/trusted-zefix-host/composition/createTrustedZefixHost.ts`
Source: `src/features/trusted-zefix-host/composition/createTrustedZefixHost.ts:45:1`

Compose declared Zefix operations into an authenticated, project-scoped trusted host.

### Signatures

- `(input: Readonly<{ appId: string; definition: InternalRestApiDefinition; environment: string; operations: Readonly<Record<string, TrustedZefixOperation>>; projectId: string; secretStore: SecretStoreAdapter; fetch?: EndpointTestFetch; authenticateCallerAsync: (request: ApiRequest) => Promise<unknown>; authorizeCallerAsync: (input: Readonly<{ appId: string; caller: unknown; environment: string; operationId: string; projectId: string; }>) => Promise<boolean>; }>) => Readonly<{ composition: ComposeAuthorizedApiRuntimeOptions; registerFastifyAsync: (server: FastifyInstance, options?: RegisterFastifyApiOptions) => Promise<unknown>; }>`
  - input: `Readonly<{ appId: string; definition: InternalRestApiDefinition; environment: string; operations: Readonly<Record<string, TrustedZefixOperation>>; projectId: string; secretStore: SecretStoreAdapter; fetch?: EndpointTestFetch; authenticateCallerAsync: (request: ApiRequest) => Promise<unknown>; authorizeCallerAsync: (input: Readonly<{ appId: string; caller: unknown; environment: string; operationId: string; projectId: string; }>) => Promise<boolean>; }>`
  - returns: `Readonly<{ composition: ComposeAuthorizedApiRuntimeOptions; registerFastifyAsync: (server: FastifyInstance, options?: RegisterFastifyApiOptions) => Promise<unknown>; }>`

## CreateTrustedZefixHostInput

Kind: `unknown`
Module: `src/features/trusted-zefix-host/composition/createTrustedZefixHost.ts`
Source: `src/features/trusted-zefix-host/composition/createTrustedZefixHost.ts:16:1`

## createTrustedZefixWorkerEntry

Kind: `function`
Module: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerEntry.ts`
Source: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerEntry.ts:66:1`

Compose the deployable Worker entry from injected adapters and server-side bindings. Declared
database operations are served on their REST routes, as the generated client addresses them, and
on the broker route.

### Signatures

- `(input: Readonly<{ appId: string; environment: string; operations: Readonly<Record<string, TrustedWorkerExternalOperation>>; projectId: string; database?: TrustedZefixWorkerDatabase; createCallerAuthentication: (env: TrustedZefixWorkerEnvironment) => TrustedZefixWorkerCallerAuthentication; createRequestBudget: (env: TrustedZefixWorkerEnvironment) => TrustedZefixWorkerRequestBudget; }>) => TrustedZefixWorkerEntry`
  - input: `Readonly<{ appId: string; environment: string; operations: Readonly<Record<string, TrustedWorkerExternalOperation>>; projectId: string; database?: TrustedZefixWorkerDatabase; createCallerAuthentication: (env: TrustedZefixWorkerEnvironment) => TrustedZefixWorkerCallerAuthentication; createRequestBudget: (env: TrustedZefixWorkerEnvironment) => TrustedZefixWorkerRequestBudget; }>`
  - returns: `TrustedZefixWorkerEntry`

## CreateTrustedZefixWorkerEntryInput

Kind: `unknown`
Module: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerEntry.ts`
Source: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerEntry.ts:41:1`

## createTrustedZefixWorkerHandler

Kind: `function`
Module: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerHandler.ts`
Source: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerHandler.ts:75:1`

Compose the Fetch-standard Zefix Worker handler from injected, provider-neutral host ports.

### Signatures

- `(input: Readonly<{ appId: string; environment: string; operations: Readonly<Record<string, TrustedWorkerExternalOperation>>; projectId: string; requestBudget: PersistentExternalRequestBudgetPort; database?: TrustedWorkerDatabaseComposition; databaseRequestRateLimit?: PersistentExternalRequestBudgetPort; fetch?: TrustedZefixWorkerFetch; authenticateCallerAsync: (request: Request) => Promise<unknown>; authorizeCallerAsync: (input: Readonly<{ appId: string; caller: unknown; environment: string; operationId: string; projectId: string; }>) => Promise<boolean>; resolveCredentialsAsync: () => Promise<TrustedZefixWorkerCredentials | undefined>; }>) => (request: Request) => Promise<Response>`
  - input: `Readonly<{ appId: string; environment: string; operations: Readonly<Record<string, TrustedWorkerExternalOperation>>; projectId: string; requestBudget: PersistentExternalRequestBudgetPort; database?: TrustedWorkerDatabaseComposition; databaseRequestRateLimit?: PersistentExternalRequestBudgetPort; fetch?: TrustedZefixWorkerFetch; authenticateCallerAsync: (request: Request) => Promise<unknown>; authorizeCallerAsync: (input: Readonly<{ appId: string; caller: unknown; environment: string; operationId: string; projectId: string; }>) => Promise<boolean>; resolveCredentialsAsync: () => Promise<TrustedZefixWorkerCredentials | undefined>; }>`
  - returns: `(request: Request) => Promise<Response>`

## CreateTrustedZefixWorkerHandlerInput

Kind: `unknown`
Module: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerHandler.ts`
Source: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerHandler.ts:42:1`

## deriveProjectIdentity

Kind: `function`
Module: `src/features/projects/domain/deriveProjectIdentity.ts`
Source: `src/features/projects/domain/deriveProjectIdentity.ts:4:1`

Derive the canonical path-safe project identity from a project name.

### Signatures

- `(name: string) => string`
  - name: `string`
  - returns: `string`

## ExpoProjectMaterializationResult

Kind: `type`
Module: `src/features/projects/composition/createExpoProjectMaterializer.ts`
Source: `src/features/projects/composition/createExpoProjectMaterializer.ts:66:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| files | property | `readonly string[]` | yes |  |
| projectId | property | `string` | yes |  |
| revisionId | property | `string` | yes |  |
| targetDirectory | property | `string` | yes |  |

## ExpoProjectMaterializer

Kind: `type`
Module: `src/features/projects/composition/createExpoProjectMaterializer.ts`
Source: `src/features/projects/composition/createExpoProjectMaterializer.ts:73:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| materializeAsync | method | `(input: Readonly<{ project: Project; revision: ProjectManifestRevision; }>) => Promise<ExpoProjectMaterializationResult>` | yes |  |

## findTrustedSocialManagerApiDefinition

Kind: `function`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerLocalServerAsync.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerLocalServerAsync.ts:35:1`

Find the manifest-declared internal API that binds one or more Social Manager capabilities.

### Signatures

- `(manifest: AppManifest) => InternalRestApiDefinition | undefined`
  - manifest: `AppManifest`
  - returns: `InternalRestApiDefinition | undefined`

## listSocialManagerContentRowsAsync

Kind: `function`
Module: `src/features/trusted-social-manager-host/application/listSocialManagerContentRowsAsync.ts`
Source: `src/features/trusted-social-manager-host/application/listSocialManagerContentRowsAsync.ts:18:1`

List uncovered current drafts and current caller-owned publication runs as authoritative Content Hub rows.

### Signatures

- `(drafts: SocialManagerDraftStore, scope: SocialManagerScope, runtime: { readonly runtime: import("@ankhorage/flow").FlowRuntime; readonly subscribePublicationCommits: (listener: (owner: SocialManagerCaller) => void) => () => void; readonly resolveLocalRunAt: (local: import("../../../index.js").SocialManagerLocalSchedule) => ReturnType<typeof import("../domain/resolveLocalRunAt.js").resolveLocalRunAt>; readonly runDraftDeletionAsync: <Result>(scope: SocialManagerScope, draftId: string, operationAsync: () => Promise<Result>) => Promise<import("@ankhorage/utility/concurrency").ExclusiveKeyedAsyncResult<Result>>; readonly scheduleAsync: (request: import("../../../index.js").SocialManagerPublicationRequest) => Promise<{ readonly approvalId: string; readonly run: Awaited<ReturnType<import("@ankhorage/flow").FlowRuntime["triggerAsync"]>>; }>; } | undefined, caller: SocialManagerCaller | undefined) => Promise<readonly SocialManagerContentRow[]>`
  - caller: `SocialManagerCaller | undefined`
  - drafts: `SocialManagerDraftStore`
  - runtime: `{ readonly runtime: import("@ankhorage/flow").FlowRuntime; readonly subscribePublicationCommits: (listener: (owner: SocialManagerCaller) => void) => () => void; readonly resolveLocalRunAt: (local: import("../../../index.js").SocialManagerLocalSchedule) => ReturnType<typeof import("../domain/resolveLocalRunAt.js").resolveLocalRunAt>; readonly runDraftDeletionAsync: <Result>(scope: SocialManagerScope, draftId: string, operationAsync: () => Promise<Result>) => Promise<import("@ankhorage/utility/concurrency").ExclusiveKeyedAsyncResult<Result>>; readonly scheduleAsync: (request: import("../../../index.js").SocialManagerPublicationRequest) => Promise<{ readonly approvalId: string; readonly run: Awaited<ReturnType<import("@ankhorage/flow").FlowRuntime["triggerAsync"]>>; }>; } | undefined`
  - scope: `SocialManagerScope`
  - returns: `Promise<readonly SocialManagerContentRow[]>`

## materializePlainExpoAppAsync

Kind: `function`
Module: `src/features/projects/composition/materializePlainExpoAppAsync.ts`
Source: `src/features/projects/composition/materializePlainExpoAppAsync.ts:21:1`

Materialize the released Runtime-owned plain Expo scaffold into an empty caller-owned directory.

### Signatures

- `(input: MaterializePlainExpoAppInput) => Promise<PlainExpoAppMaterializationResult>`
  - input: `MaterializePlainExpoAppInput`
  - returns: `Promise<PlainExpoAppMaterializationResult>`

## MaterializePlainExpoAppInput

Kind: `type`
Module: `src/features/projects/composition/materializePlainExpoAppAsync.ts`
Source: `src/features/projects/composition/materializePlainExpoAppAsync.ts:9:1`

Inputs for materializing the released minimal universal Expo application scaffold.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| project | property | `Readonly<{ name: string; slug: string; version: string; }>` | yes |  |
| targetDirectory | property | `string` | yes |  |

## MaterializeProjectRevisionInput

Kind: `unknown`
Module: `src/types/projects.ts`
Source: `src/types/projects.ts:62:1`

## PlainExpoAppMaterializationResult

Kind: `type`
Module: `src/features/projects/composition/materializePlainExpoAppAsync.ts`
Source: `src/features/projects/composition/materializePlainExpoAppAsync.ts:15:1`

The caller-owned target and exact owner-generated file inventory for a plain Expo application.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| files | property | `readonly string[]` | yes |  |
| targetDirectory | property | `string` | yes |  |

## Project

Kind: `unknown`
Module: `src/types/projects.ts`
Source: `src/types/projects.ts:3:1`

## ProjectAssetReference

Kind: `unknown`
Module: `src/types/projectTransfer.ts`
Source: `src/types/projectTransfer.ts:9:1`

Stable, provider-neutral identity of one app-owned asset referenced by a project.

## ProjectAssetTransferAuthorizationRequest

Kind: `unknown`
Module: `src/types/projectTransfer.ts`
Source: `src/types/projectTransfer.ts:30:1`

## ProjectManifest

Kind: `unknown`
Module: `src/types/projects.ts`
Source: `src/types/projects.ts:28:1`

Persisted draft pointer and immutable AppManifest revision history for one project.

## ProjectManifestDraft

Kind: `unknown`
Module: `src/types/projects.ts`
Source: `src/types/projects.ts:34:1`

A persisted draft always points at the immutable revision produced by its last save.

## ProjectManifestRevision

Kind: `unknown`
Module: `src/types/projects.ts`
Source: `src/types/projects.ts:41:1`

An immutable, project-local AppManifest snapshot.

## ProjectMaterializer

Kind: `type`
Module: `src/features/projects/ports/ProjectRepository.ts`
Source: `src/features/projects/ports/ProjectRepository.ts:3:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| materializeAsync | method | `(input: Readonly<{ project: Project; revision: ProjectManifestRevision; }>) => Promise<unknown>` | yes |  |

## ProjectRepository

Kind: `type`
Module: `src/features/projects/ports/ProjectRepository.ts`
Source: `src/features/projects/ports/ProjectRepository.ts:9:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| createAsync | method | `(project: Project) => Promise<void>` | yes |  |
| deleteAsync | method | `(id: string) => Promise<null \| Project>` | yes |  |
| listAsync | method | `() => Promise<readonly Project[]>` | yes |  |
| readAsync | method | `(id: string) => Promise<null \| Project>` | yes |  |
| updateAsync | method | `(id: string, update: (project: Project) => Project) => Promise<null \| Project>` | yes |  |

## projects

Kind: `value`
Module: `src/features/projects/application/projects.ts`
Source: `src/features/projects/application/projects.ts:18:14`

Expose the project repository actions through an explicit port.

## ProjectTemplateSelection

Kind: `unknown`
Module: `src/types/projects.ts`
Source: `src/types/projects.ts:14:1`

## ProjectTemplateSelector

Kind: `unknown`
Module: `src/types/projects.ts`
Source: `src/types/projects.ts:17:1`

## ProjectTransferAuthorizationRequest

Kind: `unknown`
Module: `src/types/projectTransfer.ts`
Source: `src/types/projectTransfer.ts:24:1`

Which side of a transfer a trusted host is asked to authorize.

## ProjectTransferDestination

Kind: `unknown`
Module: `src/types/projectTransfer.ts`
Source: `src/types/projectTransfer.ts:18:1`

The trusted destination of a transfer: project persistence plus verified asset writes.

## ProjectTransferResult

Kind: `unknown`
Module: `src/types/projectTransfer.ts`
Source: `src/types/projectTransfer.ts:46:1`

## ProjectTransferSource

Kind: `unknown`
Module: `src/types/projectTransfer.ts`
Source: `src/types/projectTransfer.ts:12:1`

The trusted source of a transfer: project persistence plus caller-scoped asset reads.

## ReloadProjectManifestInput

Kind: `unknown`
Module: `src/types/projects.ts`
Source: `src/types/projects.ts:60:1`

## RestoreProjectManifestRevisionInput

Kind: `unknown`
Module: `src/types/projects.ts`
Source: `src/types/projects.ts:54:1`

Restore one project-local immutable revision by saving its manifest as the next revision.

## SaveProjectManifestInput

Kind: `unknown`
Module: `src/types/projects.ts`
Source: `src/types/projects.ts:47:1`

## SocialManagerAccountAnalyticsSelection

Kind: `unknown`
Module: `src/types/socialManagerAnalytics.ts`
Source: `src/types/socialManagerAnalytics.ts:16:1`

A connection and one of its discovered destinations, for account analytics without a draft. The
host accepts it only when the authenticated caller owns the connection and the destination is
currently discovered on it.

## SocialManagerAnalyticsCapabilitiesRequest

Kind: `unknown`
Module: `src/types/socialManagerAnalytics.ts`
Source: `src/types/socialManagerAnalytics.ts:46:1`

Query of `projects.social.analytics.capabilities`. `providerMetricIds` holds provider-native metric
names, repeated or comma-separated.

## SocialManagerAnalyticsCapabilitiesResponse

Kind: `unknown`
Module: `src/types/socialManagerAnalytics.ts`
Source: `src/types/socialManagerAnalytics.ts:62:1`

Canonical Social support or unavailability for every requested metric, with unit and provenance.

## SocialManagerAnalyticsError

Kind: `unknown`
Module: `src/types/socialManagerAnalytics.ts`
Source: `src/types/socialManagerAnalytics.ts:72:1`

Redacted failure body. Status 400 reports `invalid_social_capability_request`, 404
`social_destination_not_found`, and 502 `social_analytics_unavailable` when the provider adapter
fails or returns data that Social rejects.

## SocialManagerAnalyticsRetrieveRequest

Kind: `unknown`
Module: `src/types/socialManagerAnalytics.ts`
Source: `src/types/socialManagerAnalytics.ts:54:1`

JSON body of `projects.social.analytics.retrieve`; `maximumAgeMs` is the caller's freshness policy.
`window` is the requested reporting period, for providers that measure over a selected one. The
provider authorization is resolved by the host and cannot be supplied.

## SocialManagerAnalyticsRetrieveResponse

Kind: `unknown`
Module: `src/types/socialManagerAnalytics.ts`
Source: `src/types/socialManagerAnalytics.ts:65:1`

Canonical Social observations with availability, provenance, unit, window and freshness.

## SocialManagerAnalyticsSelection

Kind: `unknown`
Module: `src/types/socialManagerAnalytics.ts`
Source: `src/types/socialManagerAnalytics.ts:39:1`

Exactly one of the two analytics sources; mixed selections are rejected.

## SocialManagerAuthorizationProvenance

Kind: `unknown`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:111:1`

Which authorization boundary the trusted host composes: deterministic local development fixtures,
or a real provider. The server declares it; a request can never supply it.

## SocialManagerCaller

Kind: `type`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:121:1`

Identity obtained from a trusted authenticator, not from operation input.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| actorId | property | `string` | yes |  |
| environmentId | property | `string` | yes |  |
| projectId | property | `string` | yes |  |
| tenantId | property | `string` | yes |  |

## SocialManagerCapabilityHostDependencies

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/composition/createSocialManagerCapabilityOperations.ts`
Source: `src/features/trusted-social-manager-host/composition/createSocialManagerCapabilityOperations.ts:35:1`

## SocialManagerConnectionRecord

Kind: `unknown`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:117:1`

Durable connection state owned by this host. The provenance is recorded when an authorization
completes; records without it have unknown provenance and are never treated as provider accounts.

## SocialManagerContentDraftRow

Kind: `type`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:39:1`

A current draft row in the authoritative flat Content Hub read projection.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| createdAt | property | `string` | yes |  |
| draftId | property | `string` | yes |  |
| id | property | `string` | yes |  |
| kind | property | `"draft"` | yes |  |
| mediaIds | property | `readonly string[]` | yes |  |
| revision | property | `number` | yes |  |
| title | property | `string` | yes |  |
| updatedAt | property | `string` | yes |  |

## SocialManagerContentPublicationRow

Kind: `type`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:51:1`

A caller-owned publication run row in the authoritative flat Content Hub read projection.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| approvalStatus | property | `"approved" \| "cancelled" \| "expired" \| "pending" \| "rejected"` | no | Flow's approval decision; `status` stays the execution status. Absent without an approval. |
| channel | property | `string` | yes |  |
| connectionId | property | `string` | yes |  |
| destination | property | `string` | yes |  |
| destinationIndex | property | `number` | yes |  |
| draftId | property | `string` | yes |  |
| id | property | `string` | yes |  |
| kind | property | `"publication"` | yes |  |
| mediaIds | property | `readonly string[]` | yes |  |
| plannedAt | property | `string` | yes |  |
| provider | property | `string` | yes |  |
| receipt | property | `Readonly<Record<string, unknown>>` | no |  |
| revision | property | `number` | yes |  |
| runId | property | `string` | yes |  |
| status | property | `string` | yes |  |
| title | property | `string` | yes |  |

## SocialManagerContentRow

Kind: `unknown`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:72:1`

A Content Hub row retaining the exact identity and available authority of its source record.

## SocialManagerDeclarativeHostMaterialization

Kind: `type`
Module: `src/types/socialManagerDeclarativeHost.ts`
Source: `src/types/socialManagerDeclarativeHost.ts:18:1`

Canonical provisioned outputs and non-secret policy supplied by the deployment owner.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| infraLedger | property | `InfraLedger` | yes |  |
| policy | property | `SocialManagerDeclarativeHostPolicy` | yes |  |

## SocialManagerDeclarativeHostPolicy

Kind: `type`
Module: `src/types/socialManagerDeclarativeHost.ts`
Source: `src/types/socialManagerDeclarativeHost.ts:5:1`

Server-only deployment policy for one authenticated Social Manager project environment.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| dataDirectory | property | `string` | yes |  |
| environment | property | `string` | yes |  |
| grants | property | `readonly Readonly<{ operations: readonly string[]; subject: string; }>[]` | yes |  |
| hostname | property | `string` | yes |  |
| port | property | `number` | yes |  |
| projectId | property | `string` | yes |  |
| rateLimit | property | `Readonly<{ maximum: number; windowMilliseconds: number; }>` | yes |  |
| sqlConnectionReference | property | `InfraSecretReference` | yes |  |
| tenantId | property | `string` | yes |  |

## SocialManagerDestination

Kind: `type`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:12:1`

An untrusted selection, not an authorization grant. Resolve it before provider execution.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| connectionId | property | `string` | yes |  |
| link | property | `string` | no |  |
| mediaIds | property | `readonly string[]` | yes |  |
| targetId | property | `string` | yes |  |
| text | property | `string` | yes |  |

## SocialManagerDraft

Kind: `type`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:30:1`

An immutable draft revision suitable for binding subsequent approval to exact content.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| content | property | `SocialManagerDraftContent` | yes |  |
| createdAt | property | `string` | yes |  |
| id | property | `string` | yes |  |
| revision | property | `number` | yes |  |
| updatedAt | property | `string` | yes |  |

## SocialManagerDraftContent

Kind: `type`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:21:1`

Editable content contains opaque destination and media references, never credentials.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| destinations | property | `readonly SocialManagerDestination[]` | yes |  |
| link | property | `string` | no |  |
| mediaIds | property | `readonly string[]` | yes |  |
| text | property | `string` | yes |  |
| title | property | `string` | yes |  |

## SocialManagerDraftDelete

Kind: `unknown`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:80:1`

Result of removing a draft from the editable content projection.

## SocialManagerDraftStore

Kind: `type`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:83:1`

Durable host-owned draft persistence; scope is supplied by the trusted server, never the body.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| createAsync | property | `(scope: SocialManagerScope, content: SocialManagerDraftContent) => Promise<SocialManagerDraft>` | yes |  |
| deleteAsync | property | `(scope: SocialManagerScope, id: string) => Promise<SocialManagerDraftDelete>` | yes |  |
| isMediaReferencedAsync | property | `(scope: SocialManagerScope, mediaId: string) => Promise<boolean>` | yes |  |
| listAsync | property | `(scope: SocialManagerScope) => Promise<readonly SocialManagerDraft[]>` | yes |  |
| readAsync | property | `(scope: SocialManagerScope, id: string, revision?: number) => Promise<SocialManagerDraft \| undefined>` | yes |  |
| updateAsync | property | `(scope: SocialManagerScope, id: string, expectedRevision: number, content: SocialManagerDraftContent) => Promise<SocialManagerDraftUpdate>` | yes |  |

## SocialManagerDraftUpdate

Kind: `unknown`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:75:1`

## SocialManagerLocalProviderFixtures

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/composition/createSocialManagerLocalProviderFixtures.ts`
Source: `src/features/trusted-social-manager-host/composition/createSocialManagerLocalProviderFixtures.ts:20:1`

## SocialManagerLocalSchedule

Kind: `type`
Module: `src/types/socialManagerPublication.ts`
Source: `src/types/socialManagerPublication.ts:42:1`

A civil `YYYY-MM-DD` date and `HH:mm` time observed in a named IANA time zone such as `Europe/Zurich`.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| localDate | property | `string` | yes |  |
| localTime | property | `string` | yes |  |
| timeZone | property | `string` | yes |  |

## SocialManagerMedia

Kind: `type`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:126:1`

Immutable metadata for host-owned media selected by a Social Manager draft.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| byteLength | property | `number` | yes |  |
| contentType | property | `string` | yes |  |
| createdAt | property | `string` | yes |  |
| kind | property | `"image" \| "video"` | yes |  |
| mediaId | property | `string` | yes |  |
| name | property | `string` | yes |  |

## SocialManagerMediaHostDependencies

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/composition/createSocialManagerMediaOperations.ts`
Source: `src/features/trusted-social-manager-host/composition/createSocialManagerMediaOperations.ts:15:1`

## SocialManagerMediaStore

Kind: `type`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:143:1`

Durable caller-scoped media persistence with immutable content references.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| listAsync | property | `(caller: SocialManagerCaller) => Promise<readonly SocialManagerMedia[]>` | yes |  |
| loadAsync | property | `(caller: SocialManagerCaller, mediaId: string) => Promise<Readonly<{ bytes: Uint8Array; media: SocialManagerMedia; }> \| undefined>` | yes |  |
| readAsync | property | `(caller: SocialManagerCaller, mediaId: string) => Promise<SocialManagerMedia \| undefined>` | yes |  |
| readForPublicationAsync | property | `(input: Readonly<{ actorId: string; mediaId: string; tenantId: string; }>) => Promise<SocialManagerMedia \| undefined>` | yes |  |
| removeAsync | property | `(caller: SocialManagerCaller, mediaId: string, isReferencedAsync: (media: SocialManagerMedia) => Promise<boolean>) => Promise<"not-found" \| "referenced" \| "removed">` | yes |  |
| uploadAsync | property | `(caller: SocialManagerCaller, upload: SocialManagerMediaUpload) => Promise<SocialManagerMedia>` | yes |  |

## SocialManagerMediaUpload

Kind: `type`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:136:1`

Raw upload content accepted only at the trusted Social Manager host boundary.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| bytes | property | `Uint8Array<ArrayBufferLike>` | yes |  |
| contentType | property | `string` | yes |  |
| name | property | `string` | no |  |

## SocialManagerProviderConfiguration

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/composition/createSocialManagerProvider.ts`
Source: `src/features/trusted-social-manager-host/composition/createSocialManagerProvider.ts:9:1`

## SocialManagerPublicationAnalyticsSelection

Kind: `unknown`
Module: `src/types/socialManagerAnalytics.ts`
Source: `src/types/socialManagerAnalytics.ts:29:1`

An immutable publication destination. `contentId` selects post analytics and must equal the
`resourceId` of a receipt of the caller's own publication of this revision and destination.

## SocialManagerPublicationBinding

Kind: `type`
Module: `src/types/socialManagerPublication.ts`
Source: `src/types/socialManagerPublication.ts:17:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| connection | property | `ManagedConnection` | yes |  |
| provider | property | `SocialProviderPort` | yes |  |
| target | property | `SocialTargetRef` | yes |  |

## SocialManagerPublicationDependencies

Kind: `type`
Module: `src/types/socialManagerPublication.ts`
Source: `src/types/socialManagerPublication.ts:23:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| discovery | property | `ConnectionTargetDiscoveryPort` | yes |  |
| drafts | property | `SocialManagerDraftStore` | yes |  |
| flow | property | `Omit<FlowRuntimeDependencies, "nodeRegistry" \| "security"> & { readonly security: FlowSecurityPort; }` | yes |  |
| mediaPreflight | property | `SocialMediaPreflightPort` | yes |  |
| resolveBindingAsync | property | `(caller: SocialManagerCaller, destination: SocialManagerDestination) => Promise<SocialManagerPublicationBinding \| undefined>` | yes |  |
| resolveMediaAsync | property | `(caller: SocialManagerCaller, mediaIds: readonly string[]) => Promise<readonly SocialMediaRef[]>` | yes |  |
| scope | property | `SocialManagerScope` | yes |  |

## SocialManagerPublicationInvalidation

Kind: `unknown`
Module: `src/types/socialManagerPublication.ts`
Source: `src/types/socialManagerPublication.ts:76:1`

Names the publication read capabilities whose previous results are no longer authoritative. It
carries no publication, actor, or state data; consumers read the authorized projections again.

## SocialManagerPublicationInvalidationSource

Kind: `unknown`
Module: `src/types/socialManagerPublication.ts`
Source: `src/types/socialManagerPublication.ts:81:1`

Trusted-host subscription of one authorized caller to its committed publication changes.

## SocialManagerPublicationRequest

Kind: `type`
Module: `src/types/socialManagerPublication.ts`
Source: `src/types/socialManagerPublication.ts:64:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| caller | property | `SocialManagerCaller` | yes |  |
| destinationIndex | property | `number` | yes |  |
| draftId | property | `string` | yes |  |
| revision | property | `number` | yes |  |
| runAt | property | `string` | no |  |

## SocialManagerPublicationScheduleBody

Kind: `unknown`
Module: `src/types/socialManagerPublication.ts`
Source: `src/types/socialManagerPublication.ts:54:1`

JSON request body of `projects.social.publications.schedule`. Send either a canonical UTC `runAt`
or all local schedule fields, never both. The host resolves local fields to `runAt` and rejects them
with status 400 and `invalid_local_time`, `invalid_time_zone`, `nonexistent_local_time`,
`ambiguous_local_time`, or `past_local_time`.

## SocialManagerScope

Kind: `type`
Module: `src/types/socialManager.ts`
Source: `src/types/socialManager.ts:5:1`

The server-resolved boundary within which collaborators may access drafts.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| environmentId | property | `string` | yes |  |
| projectId | property | `string` | yes |  |
| tenantId | property | `string` | yes |  |

## SocialOperationStores

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/adapters/createSocialOperationStoresAsync.ts`
Source: `src/features/trusted-social-manager-host/adapters/createSocialOperationStoresAsync.ts:19:1`

## transferProjectAsync

Kind: `function`
Module: `src/features/projects/application/transferProjectAsync.ts`
Source: `src/features/projects/application/transferProjectAsync.ts:19:1`

Transfer one project and its referenced assets between two trusted compositions.

The same explicit operation serves local-to-cloud and cloud-to-local transfer. Both sides are
authorized before any read or write, the canonical project is validated, assets are copied before
the project becomes visible, and an existing destination project is replaced only when its
complete mutable state is proven to be an ancestor of the source.

### Signatures

- `(input: Readonly<{ destination: import("../../../types/projectTransfer.js").ProjectTransferDestination; id: string; source: import("../../../types/projectTransfer.js").ProjectTransferSource; authorizeAssetAsync: (request: import("../../../types/projectTransfer.js").ProjectAssetTransferAuthorizationRequest) => Promise<boolean>; authorizeAsync: (request: import("../../../types/projectTransfer.js").ProjectTransferAuthorizationRequest) => Promise<boolean>; }>) => Promise<Readonly<{ assets: readonly ProjectAssetReference[]; outcome: "created" | "fast-forwarded" | "unchanged"; project: Project; }>>`
  - input: `Readonly<{ destination: import("../../../types/projectTransfer.js").ProjectTransferDestination; id: string; source: import("../../../types/projectTransfer.js").ProjectTransferSource; authorizeAssetAsync: (request: import("../../../types/projectTransfer.js").ProjectAssetTransferAuthorizationRequest) => Promise<boolean>; authorizeAsync: (request: import("../../../types/projectTransfer.js").ProjectTransferAuthorizationRequest) => Promise<boolean>; }>`
  - returns: `Promise<Readonly<{ assets: readonly ProjectAssetReference[]; outcome: "created" | "fast-forwarded" | "unchanged"; project: Project; }>>`

## TransferProjectInput

Kind: `unknown`
Module: `src/types/projectTransfer.ts`
Source: `src/types/projectTransfer.ts:36:1`

## TrustedSocialManagerFileSystemPersistence

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerFileSystemPersistenceAsync.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerFileSystemPersistenceAsync.ts:16:1`

## TrustedSocialManagerHost

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerHost.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerHost.ts:78:1`

## TrustedSocialManagerLocalServer

Kind: `unknown`
Module: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerLocalServerAsync.ts`
Source: `src/features/trusted-social-manager-host/composition/createTrustedSocialManagerLocalServerAsync.ts:25:1`

## TrustedUwmHost

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:281:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| registerFastifyAsync | property | `(server: Parameters<typeof registerFastifyApiAsync>[0], options?: RegisterFastifyApiOptions) => Promise<unknown>` | yes |  |
| runtime | property | `ApiRuntime` | yes |  |

## TrustedUwmHostServerMaterialization

Kind: `type`
Module: `src/features/projects/composition/createTrustedUwmHostServerFiles.ts`
Source: `src/features/projects/composition/createTrustedUwmHostServerFiles.ts:21:1`

The server-only source module that supplies one environment's trusted UWM host inputs.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| environment | property | `string` | yes |  |
| inputModuleSource | property | `Readonly<{ relativePath: string; source: string; }>` | yes |  |
| inputModuleSpecifier | property | `string` | yes |  |

## TrustedZefixHost

Kind: `unknown`
Module: `src/features/trusted-zefix-host/composition/createTrustedZefixHost.ts`
Source: `src/features/trusted-zefix-host/composition/createTrustedZefixHost.ts:36:1`

## TrustedZefixWorkerCallerAuthentication

Kind: `type`
Module: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerEntry.ts`
Source: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerEntry.ts:21:1`

Provider-neutral caller verification port, structurally compatible with `@ankhorage/auth`.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| authenticateCaller | method | `(input: Readonly<{ credential?: string; }>) => Promise<Readonly<{ status: string; caller?: Readonly<{ id: string; }>; }>>` | yes |  |

## TrustedZefixWorkerCredentials

Kind: `unknown`
Module: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerHandler.ts`
Source: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerHandler.ts:34:1`

Basic credentials resolved by the trusted host, for example from a Worker secret binding.

## TrustedZefixWorkerEntry

Kind: `type`
Module: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerEntry.ts`
Source: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerEntry.ts:57:1`

A Cloudflare Worker module whose fetch handler resolves every binding server-side.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| fetch | method | `(request: Request, env: TrustedZefixWorkerEnvironment) => Promise<Response>` | yes |  |

## TrustedZefixWorkerEnvironment

Kind: `unknown`
Module: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerEntry.ts`
Source: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerEntry.ts:18:1`

Worker bindings; every value is resolved server-side and never reaches the client bundle.

## TrustedZefixWorkerFetch

Kind: `unknown`
Module: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerHandler.ts`
Source: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerHandler.ts:37:1`

Outbound transport that receives the reservation's abort signal and must not follow redirects.

## TrustedZefixWorkerRequestBudget

Kind: `type`
Module: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerEntry.ts`
Source: `src/features/trusted-zefix-host/composition/createTrustedZefixWorkerEntry.ts:28:1`

Durable request budget with its explicit schema and connection lifecycle.

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| close | method | `() => Promise<void>` | yes |  |
| ensureSchemaAsync | method | `() => Promise<void>` | yes |  |
| reserveAsync | method | `(input: { readonly operation: TrustedExternalApiOperation; readonly scope: TrustedExternalApiBrokerContext["scope"]; }) => Promise<PersistentExternalRequestReservation \| undefined>` | yes |  |

## UpdateProjectInput

Kind: `unknown`
Module: `src/types/projects.ts`
Source: `src/types/projects.ts:25:1`

## UWM_ENVIRONMENTAL_SOURCE_CAPABILITIES

Kind: `value`
Module: `src/capabilities/uwmEnvironmentalSources.ts`
Source: `src/capabilities/uwmEnvironmentalSources.ts:4:14`

Publish separately granted official-source discovery and retrieval.

## UWM_FILE_UPLOAD_POLICY

Kind: `value`
Module: `src/features/trusted-uwm-host/constants/uwmHost.ts`
Source: `src/features/trusted-uwm-host/constants/uwmHost.ts:2:14`

Bound one decoded upload; the JSON request limit covers its base64 form.

## UWM_HOST_OPERATIONS

Kind: `value`
Module: `src/features/trusted-uwm-host/constants/uwmOperations.ts`
Source: `src/features/trusted-uwm-host/constants/uwmOperations.ts:4:14`

Declare the public host operations. Each operation id equals its capability id.

## UWM_RADAR_CAPABILITIES

Kind: `value`
Module: `src/capabilities/uwmRadar.ts`
Source: `src/capabilities/uwmRadar.ts:4:14`

Publish the separately granted trusted radar retrieval and recording capabilities.

## UwmCaller

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:21:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| actorId | property | `string` | yes |  |
| environmentId | property | `string` | yes |  |
| projectId | property | `string` | yes |  |
| roles | property | `readonly string[]` | yes |  |
| tenantId | property | `string` | yes |  |

## UwmCandidateRule

Kind: `unknown`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:56:1`

## UwmContextWindow

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:65:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| basis | property | `string` | yes |  |
| minutesAfter | property | `number` | yes |  |
| minutesBefore | property | `number` | yes |  |

## UwmEventCandidatesRequest

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:185:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| rules | property | `readonly UwmCandidateRule[]` | yes |  |

## UwmEventEvidenceRequest

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:190:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| eventId | property | `string` | yes |  |
| window | property | `UwmContextWindow` | yes |  |

## UwmEventRules

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:75:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| assessEvent | method | `(input: { readonly estimates: readonly UwmRecord[]; readonly event: UwmRecord; readonly events: readonly UwmRecord[]; readonly observations: readonly UwmRecord[]; readonly samples: readonly UwmRecord[]; readonly window: UwmContextWindow; }) => unknown` | yes |  |
| compareModelEstimates | method | `(estimates: readonly UwmRecord[], observations: readonly UwmRecord[]) => readonly unknown[]` | yes |  |
| createCandidates | method | `(observations: readonly UwmRecord[], rules: readonly UwmCandidateRule[]) => readonly unknown[]` | yes |  |
| rankSamplingLocations | method | `(event: UwmRecord, locations: readonly UwmRecord[], samples: readonly UwmRecord[]) => readonly unknown[]` | yes |  |

## UwmFileDownload

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:126:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| expires_at | property | `string` | no |  |
| url | property | `string` | yes |  |

## UwmFileDownloadRequest

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:121:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| uri | property | `string` | yes |  |

## UwmFileReference

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:110:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| byte_length | property | `number` | yes |  |
| checksum | property | `string` | yes |  |
| file_name | property | `string` | no |  |
| media_type | property | `string` | yes |  |
| uploaded_at | property | `string` | yes |  |
| uploaded_by | property | `string` | yes |  |
| uri | property | `string` | yes |  |

## UwmFileStorage

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:49:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| adapter | property | `Pick<StorageAdapter, "upload"> & StorageResolveAdapter` | yes |  |
| bucket | property | `string` | yes |  |
| storageId | property | `string \| undefined` | no |  |

## UwmFileUploadRequest

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:103:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| base64 | property | `string` | yes |  |
| contentType | property | `string` | yes |  |
| name | property | `string` | no |  |

## UwmLabImportError

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:138:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| message | property | `string` | yes |  |
| row | property | `number` | yes |  |

## UwmLabImportResult

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:132:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| file | property | `UwmFileReference` | yes |  |
| imported | property | `number` | yes |  |

## UwmMeasurementComparisonRequest

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:196:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| eventId | property | `string` | no |  |

## UwmRadarObservation

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:223:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| accumulationMinutes | property | `number \| undefined` | no |  |
| asset | property | `Readonly<{ id: string; checksum?: string; }>` | yes |  |
| grid | property | `import("@ankhorage/data-sources").MeteoSwissRadarGrid` | yes |  |
| interval | property | `{ readonly end: string; readonly start: string; }` | yes |  |
| product | property | `"combiprecip" \| "precip"` | yes |  |
| quality | property | `readonly import("@ankhorage/data-sources").MeteoSwissRadarQuality[]` | yes |  |
| sample | property | `import("@ankhorage/data-sources").MeteoSwissRadarGridSample` | yes |  |
| source | property | `import("@ankhorage/data-sources").MeteoSwissSource` | yes |  |
| unit | property | `"mm" \| "mm/h"` | yes |  |

## UwmRadarProvider

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:214:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| decodeAsync | property | `(input: MeteoSwissRadarDecodeInput) => Promise<MeteoSwissRadarDecodeResult>` | no |  |
| fetch | property | `EndpointTestFetch` | yes |  |

## UwmRadarRecordRequest

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:209:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| locationId | property | `string` | yes |  |
| product | property | `"combiprecip" \| "precip"` | yes |  |
| sourceDatasetId | property | `string` | yes |  |
| timeEnd | property | `string` | yes |  |
| timeStart | property | `string` | yes |  |

## UwmRadarRequest

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:201:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| locationId | property | `string` | yes |  |
| product | property | `"combiprecip" \| "precip"` | yes |  |
| timeEnd | property | `string` | yes |  |
| timeStart | property | `string` | yes |  |

## UwmRadarRetrieval

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:236:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| locationId | property | `string` | yes |  |
| observations | property | `readonly UwmRadarObservation[]` | yes |  |
| sourceDataset | property | `Readonly<{ provider: "meteoswiss"; sourceId: string; }>` | yes |  |

## UwmRecord

Kind: `unknown`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:36:1`

## UwmRecordVisibilityPolicy

Kind: `unknown`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:39:1`

## UwmRoleGrants

Kind: `unknown`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:33:1`

## UwmScienceExportRequest

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:144:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| format | property | `"csv" \| "xlsx"` | yes |  |
| representation | property | `"normalized" \| "raw"` | yes |  |
| resource | property | `string` | yes |  |

## UwmScientificMetadataExchangeRequest

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:151:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| profile | property | `string` | yes |  |
| version | property | `string` | yes |  |

## UwmScientificMetadataIdentity

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:157:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| fields | property | `Readonly<Record<string, string>>` | yes |  |

## UwmScientificMetadataImportRecord

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:168:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| identity | property | `UwmScientificMetadataIdentity` | yes |  |
| record | property | `Readonly<Record<string, unknown>>` | yes |  |
| relationships | property | `Readonly<Record<string, UwmScientificMetadataRelationship>>` | no |  |
| resource | property | `string` | yes |  |

## UwmScientificMetadataImportRequest

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:179:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| profile | property | `UwmScientificMetadataExchangeRequest` | yes |  |
| records | property | `readonly UwmScientificMetadataImportRecord[]` | yes |  |

## UwmScientificMetadataRelationship

Kind: `type`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:162:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| identity | property | `UwmScientificMetadataIdentity` | yes |  |
| resource | property | `string` | yes |  |

## UwmScope

Kind: `unknown`
Module: `src/types/uwm.ts`
Source: `src/types/uwm.ts:30:1`
