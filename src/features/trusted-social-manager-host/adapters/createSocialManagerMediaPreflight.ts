import type {
  SocialActionCommand,
  SocialMediaPreflightPort,
  SocialProviderCapability,
} from '@ankhorage/social';

import type { SocialManagerMediaStore } from '../../../types/socialManager.js';

/*** Build provider-capability media validation from immutable host-owned media metadata. */
export function createSocialManagerMediaPreflight(
  media: SocialManagerMediaStore,
  getCapabilityAsync: (command: SocialActionCommand) => Promise<SocialProviderCapability | null>,
): SocialMediaPreflightPort {
  return {
    preflightAsync: async (command, references) => {
      const capability = await getCapabilityAsync(command);
      if (!capability || !capability.enabled || !capability.publishingAllowed)
        return rejected('social-provider-capability-unavailable');
      if (capability.maxMediaItems !== undefined && references.length > capability.maxMediaItems)
        return rejected('social-media-item-limit-exceeded');
      const persisted = await Promise.all(
        references.map((reference) =>
          media
            .readForPublicationAsync({
              tenantId: command.tenantId,
              actorId: command.actorId,
              mediaId: reference.mediaId,
            })
            .then((stored) => ({ reference, stored })),
        ),
      );
      if (
        persisted.some(
          ({ reference, stored }) =>
            !stored ||
            stored.kind !== reference.kind ||
            stored.contentType !== reference.contentType ||
            stored.byteLength !== reference.byteLength,
        )
      ) {
        return rejected('social-media-reference-unavailable');
      }
      return references.every((reference) => supportsMedia(capability, reference))
        ? { accepted: true }
        : rejected('social-media-unsupported-by-provider');
    },
  };
}

/*** Check the exact kind, content type, and byte size declared by the current provider capability. */
function supportsMedia(
  capability: SocialProviderCapability,
  media: Readonly<{ kind: string; contentType: string; byteLength: number }>,
): boolean {
  return capability.media.some(
    (supported) =>
      supported.kind === media.kind &&
      supported.contentTypes.includes(media.contentType) &&
      media.byteLength <= supported.maxByteLength,
  );
}

/*** Keep rejected media results explicit without exposing trusted storage details. */
function rejected(
  code: string,
): Exclude<Awaited<ReturnType<SocialMediaPreflightPort['preflightAsync']>>, { accepted: true }> {
  return { accepted: false, diagnostic: { code } };
}
