import type { ManagedConnection } from '@ankhorage/connection';
import type { SocialTargetRef } from '@ankhorage/social';

/*** Map one connected, provider-authorized target to the published Social provider vocabulary. */
export function targetForConnection(
  connection: ManagedConnection,
  targetId: string,
): SocialTargetRef | undefined {
  const target = connection.targets.find((candidate) => candidate.targetId === targetId);
  if (!target || connection.status !== 'connected') return undefined;
  const base = { accountId: connection.accountId, destinationId: target.targetId };
  switch (connection.provider) {
    case 'facebook-login':
      return { ...base, provider: 'facebook', accountType: 'page', destinationType: 'page' };
    case 'instagram-login':
      return {
        ...base,
        provider: 'instagram',
        accountType: 'business',
        destinationType: 'instagram-account',
      };
    case 'linkedin':
      return { ...base, provider: 'linkedin', accountType: 'member', destinationType: 'member' };
    case 'pinterest':
      return {
        ...base,
        provider: 'pinterest',
        accountType: 'pinterest-user',
        destinationType: 'board',
      };
  }
}
