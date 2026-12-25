---
'@ankhorage/projects': patch
---

Keep cancelled and superseded publication attempts out of `projects.social.content.list`. After a
cancellation the editable draft is listed again, and publishing afterwards lists only the current
run. All attempts remain available from the publication history and each draft's publications.
