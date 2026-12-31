import { isAbsolute } from 'node:path';

import type { AppManifest } from '@ankhorage/contracts';

import type { SocialManagerDeclarativeHostPolicy } from '../../../types/socialManagerDeclarativeHost.js';

/*** Validate the non-secret deployment policy against exact authored identities and operations. */
export function validateSocialManagerDeclarativeHostPolicy(
  manifest: AppManifest,
  policy: SocialManagerDeclarativeHostPolicy,
  projectId: string,
  environment: string,
): void {
  const selected = Object.entries(manifest.infra.environments).find(
    ([name]) => name === environment,
  )?.[1];
  const declaredOperations = new Set(
    Object.values(manifest.infra.apis ?? {}).flatMap((api) =>
      api.origin === 'internal'
        ? Object.values(api.handlers ?? {}).map((handler) => handler.operationId)
        : [],
    ),
  );
  if (
    selected?.auth?.provider !== 'supabase' ||
    !manifest.metadata.slug.trim() ||
    !validScope(policy, projectId, environment) ||
    !validListenerAndStorage(policy) ||
    !validGrants(policy, declaredOperations) ||
    !validRateLimit(policy)
  )
    throw new Error('Social Manager deployment policy is invalid or outside the selected scope.');
}

/*** Require the privileged reference and scope to name the selected project environment. */
function validScope(
  policy: SocialManagerDeclarativeHostPolicy,
  projectId: string,
  environment: string,
): boolean {
  const reference = policy.sqlConnectionReference;
  return (
    !!projectId.trim() &&
    policy.projectId === projectId &&
    policy.environment === environment &&
    !!policy.tenantId.trim() &&
    reference.projectId === projectId &&
    reference.environment === environment &&
    !!reference.ref.trim() &&
    !!reference.key.trim()
  );
}

/*** Require a mounted store location and an explicit valid listener. */
function validListenerAndStorage(policy: SocialManagerDeclarativeHostPolicy): boolean {
  return (
    isAbsolute(policy.dataDirectory) &&
    !!policy.hostname.trim() &&
    Number.isSafeInteger(policy.port) &&
    policy.port >= 1 &&
    policy.port <= 65_535
  );
}

/*** Allow only unique verified subjects with exact declared Social Manager operation grants. */
function validGrants(
  policy: SocialManagerDeclarativeHostPolicy,
  declared: ReadonlySet<string>,
): boolean {
  return (
    policy.grants.length > 0 &&
    new Set(policy.grants.map((grant) => grant.subject)).size === policy.grants.length &&
    policy.grants.every(
      (grant) =>
        !!grant.subject.trim() &&
        grant.operations.length > 0 &&
        new Set(grant.operations).size === grant.operations.length &&
        grant.operations.every(
          (operation) => operation.startsWith('projects.social.') && declared.has(operation),
        ),
    )
  );
}

/*** Require a bounded positive window and count for actual publication effects. */
function validRateLimit(policy: SocialManagerDeclarativeHostPolicy): boolean {
  return (
    Number.isSafeInteger(policy.rateLimit.maximum) &&
    policy.rateLimit.maximum > 0 &&
    Number.isSafeInteger(policy.rateLimit.windowMilliseconds) &&
    policy.rateLimit.windowMilliseconds > 0
  );
}
