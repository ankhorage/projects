# Project revision materialization

`projects.materialize` is deliberately separate from `projects.save`. It accepts only a project-local
immutable revision and delegates its execution through `ProjectMaterializer`; it does not read a live
draft and it does not implement a generator.

The filesystem repository provides the required persistence foundation: project path isolation,
no-follow reads, atomic replacement, validation on every read, and a per-adapter, per-project
single-writer mutex. A storage directory therefore has one designated adapter writer. Separate
processes or adapter instances still require external locking.

## Published Expo composition

`createExpoProjectMaterializer` is the Projects-owned concrete composition for one immutable
revision and one caller-owned empty target directory. It uses only released owner APIs:

- Templates materializes the selected template's manifest metadata and packaged assets into an
  isolated staging directory.
- Expo Runtime resolves the generated package, native config, and runtime shell sources.
- Navigator resolves and emits the deterministic Expo Router layout and routes.

The generated package declares Bun as its package manager and ships with a `bun.lock`, so update
tooling has complete evidence. The lockfile is resolved in an isolated temporary directory with
`bun install --lockfile-only --ignore-scripts`: nothing is installed and no lifecycle script runs.
The host therefore needs Bun and registry access; `resolveLockfileAsync` replaces that resolver.
A failed resolution fails materialization and leaves the target empty.

Projects validates the target before writing, rejects owner diagnostics and output collisions, and
uses exclusive file creation for every final file. It does not import Studio source or recreate an
owner emitter. Hosts still provide the selected published template and the narrow Navigator module
bindings that represent their screen/guard implementations.

## Application-owned manifests

An application that owns its AppManifest passes `applicationDirectory` instead of a template
selector. The output then contains the revision's manifest as `ankh.config.json` and the
`kind: 'bundled'` media that the manifest declares, read from that directory. No template files,
`ankh.template.json` or template identity are produced. Each asset must be a regular file inside the
directory, under Expo Runtime's `assets/images/` path rule.

Without `applicationDirectory`, the verified template provenance requirements apply unchanged. A
materializer with `applicationDirectory` rejects a project or input that also names a template.

## Host extensions

The optional `sameOriginInternalApiIds`, `applicationCapabilityExecutor` and
`applicationBindingContext` inputs are Expo Runtime's generated-app host extensions. Projects passes them unchanged to the Runtime scaffold
generator, which validates them and composes the generated shell. The executor is imported from its
`moduleSpecifier`; Projects does not write that module into the target.

The optional `componentRegistryEntries` input lists application-owned components. Projects passes it
unchanged to the Runtime source generator, which validates the entries and composes the generated
component registry. The application provides the imported modules, as for the executor.

The optional `applicationDependencies` input maps the packages those modules import to their version
ranges. Projects declares them in the generated `package.json` before resolving `bun.lock`, so no
application import relies on a transitive dependency. A range that differs from a generated one fails
materialization.

## Trusted Worker database routes

The `workers` trusted host serves every declared database operation on its REST route, as the
generated client addresses it, and on the broker route
`/api/runtime/external/{apiId}/{endpointId}/{operationId}`. Both pass the same authentication,
subject allow-list and database rate limit.

Database operations do not spend the durable request budget, which covers only external provider
operations. Each API is admitted 120 database operations per sliding minute. The limit is held in
memory, so a Worker enforces it per isolate, not globally.

## Trusted host on Minikube

A target environment with the `minikube` runtime, Neon Auth and declared Zefix, LINDAS or database
operations gets `src/server/trustedHost.ts` and the `trusted-host:server` script. It serves the same
operations as the Worker, including the declared database REST routes, with the same
authentication, subject allow-list, external request budget and database rate limit.

The server process reads `DATABASE_URL`, `ANKH_AUTH_ALLOWED_SUBJECTS`, `ZEFIX_CREDENTIALS`,
`NEON_AUTH_BASE_URL` and `NEON_AUTH_JWKS_URL`. None of them belongs in an `EXPO_PUBLIC_` variable.

- `ANKH_HOST_HOSTNAME` and `ANKH_HOST_PORT` default to `127.0.0.1` and `3333`. A container has to
  listen on `0.0.0.0`.
- `ANKH_HOST_ALLOWED_ORIGINS` lists the exact browser origins of the application, for example
  `http://localhost:8081`.
- The application reaches the host through the public `EXPO_PUBLIC_ANKH_RUNTIME_HOST_URL` and sends
  the session of the signed-in user.
