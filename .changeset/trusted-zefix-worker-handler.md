---
'@ankhorage/projects': minor
---

Add `createTrustedZefixWorkerHandler`, a Fetch-standard Zefix host for Cloudflare Workers composed from injected verified-caller authentication, an application operation allowlist, a durable atomic request budget and server-side Basic credentials. Every admitted request is bounded by the reservation's abort signal.
