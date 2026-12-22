---
'@ankhorage/projects': minor
---

`projects.social.publications.schedule` now also accepts `localDate` (`YYYY-MM-DD`), `localTime`
(`HH:mm`), and an IANA `timeZone` instead of `runAt`. The trusted host resolves them to the canonical
UTC instant and rejects invalid, past, nonexistent, or ambiguous local times. Existing `runAt` requests
are unchanged.
