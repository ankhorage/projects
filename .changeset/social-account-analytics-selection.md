---
'@ankhorage/projects': minor
---

Serve Social Manager analytics for a caller-owned connection and discovered destination without a draft,
and publish the analytics request and response types. Hosts enable account analytics with the new
optional `resolveAccountAnalyticsBindingAsync`; `resolveAnalyticsBindingAsync` is unchanged. Analytics
bindings must be owned by the authenticated caller. A `contentId` is now accepted only when a receipt of
the caller's publication of that revision and destination names it; direct users of
`createSocialManagerCapabilityOperations` pass the publication runtime as the third argument, and without
it every `contentId` is not found. Malformed or missing selections return 400 or 404, provider failures
return `social_analytics_unavailable`, and the local Facebook fixture answers insight requests.

Retrieval accepts an optional reporting `window` and passes it to Social 0.8.0, together with the
authorization reference of the server-resolved connection. Clients cannot supply that reference.
