---
'@ankhorage/projects': minor
---

Serve Social Manager analytics for a caller-owned connection and discovered destination without a draft,
and publish the analytics request and response types. `resolveAnalyticsBindingAsync` now receives only
`connectionId` and `targetId`; hosts that typed it with `SocialManagerDestination` must narrow the
parameter. Analytics bindings must be owned by the authenticated caller, malformed or missing selections
return 400 or 404, provider failures return `social_analytics_unavailable`, and the local Facebook
fixture answers insight requests.
