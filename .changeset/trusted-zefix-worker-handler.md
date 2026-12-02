---
'@ankhorage/projects': minor
---

Add `createTrustedZefixWorkerHandler`, a Fetch-standard Zefix host for Cloudflare Workers composed from injected verified-caller authentication, an application operation allowlist, a durable request budget and server-side Basic credentials. Every admitted request is bounded by the reservation's abort signal and issues exactly one upstream request: redirects are rejected and a second call is refused.

Add the Worker-safe `@ankhorage/projects/worker` entrypoint with `createTrustedZefixWorkerEntry`, which resolves Neon Auth verification, the PostgreSQL budget, `ANKH_AUTH_ALLOWED_SUBJECTS` and the Zefix credentials from Worker bindings server-side and fails closed.

`createExpoProjectMaterializer` now generates the server-only Worker entry `src/worker/index.ts` and the `build:web` (`dist/web`) and `build:worker` (`dist/worker/index.js`) scripts for manifests with a Workers environment, through the canonical materialization pipeline.
