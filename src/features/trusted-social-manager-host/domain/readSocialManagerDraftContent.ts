import { isRecord } from '@ankhorage/utility/object';

import type {
  SocialManagerDestination,
  SocialManagerDraftContent,
} from '../../../types/socialManager.js';

/*** Validate and project only the permitted draft fields; selections confer no authorization. */
export function readSocialManagerDraftContent(
  value: unknown,
): SocialManagerDraftContent | undefined {
  if (
    !isRecord(value) ||
    typeof value.title !== 'string' ||
    typeof value.text !== 'string' ||
    !isStringList(value.mediaIds) ||
    !Array.isArray(value.destinations) ||
    (value.link !== undefined && typeof value.link !== 'string')
  ) {
    return undefined;
  }
  const destinations = value.destinations.map(readDestination);
  if (!destinations.every((destination) => destination !== undefined)) return undefined;
  return {
    title: value.title,
    text: value.text,
    mediaIds: value.mediaIds,
    ...(value.link === undefined ? {} : { link: value.link }),
    destinations,
  };
}

/*** Read a credential-free destination selection and its channel-specific content. */
function readDestination(value: unknown): SocialManagerDestination | undefined {
  if (
    !isRecord(value) ||
    typeof value.connectionId !== 'string' ||
    !value.connectionId.trim() ||
    typeof value.targetId !== 'string' ||
    !value.targetId.trim() ||
    typeof value.text !== 'string' ||
    !isStringList(value.mediaIds) ||
    (value.link !== undefined && typeof value.link !== 'string')
  ) {
    return undefined;
  }
  return {
    connectionId: value.connectionId,
    targetId: value.targetId,
    text: value.text,
    mediaIds: value.mediaIds,
    ...(value.link === undefined ? {} : { link: value.link }),
  };
}

/*** Accept only opaque, non-empty string identifiers in a media selection. */
function isStringList(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every((item: unknown) => typeof item === 'string' && item.trim().length > 0)
  );
}
