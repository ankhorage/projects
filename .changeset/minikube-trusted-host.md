---
'@ankhorage/projects': minor
---

Materialize the trusted host of a Minikube target with Neon Auth, and export `createTrustedZefixLocalHost` from `@ankhorage/projects/worker`. The Worker materialization is unchanged.

Require `@ankhorage/expo-runtime` `^11.9.1`, so that a generated `local` application sends database operations with the session.
