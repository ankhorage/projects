/*** Read capabilities whose projections include publication lifecycle or approval state. */
export const SOCIAL_MANAGER_PUBLICATION_READ_CAPABILITIES = [
  'projects.social.content.list',
  'projects.social.drafts.list',
  'projects.social.publications.approval.status',
  'projects.social.publications.calendar.list',
  'projects.social.publications.execution.status',
  'projects.social.publications.history.list',
  'projects.social.publications.receipts.list',
  'projects.social.publications.scheduled.list',
] as const;

/*** Subscription registry identifier of the publication invalidations; not a capability or role. */
export const SOCIAL_MANAGER_PUBLICATION_INVALIDATION_SUBSCRIPTION_ID =
  'projects.social.publications.invalidation';
