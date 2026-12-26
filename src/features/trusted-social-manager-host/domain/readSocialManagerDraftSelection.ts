import { isRecord } from '@ankhorage/utility/object';

/*** Read one immutable draft destination selector from either API query values or a JSON body. */
export function readSocialManagerDraftSelection(value: unknown) {
  if (!isRecord(value)) return undefined;
  const { draftId, revision, destinationIndex } = value;
  return typeof draftId === 'string' && draftId.trim().length > 0 && typeof revision === 'string'
    ? readNumberSelection(
        draftId,
        Number(revision),
        typeof destinationIndex === 'string' ? Number(destinationIndex) : destinationIndex,
      )
    : typeof draftId === 'string' && draftId.trim().length > 0 && typeof revision === 'number'
      ? readNumberSelection(draftId, revision, destinationIndex)
      : undefined;
}

/*** Reject malformed revision and destination indexes before storage or provider work. */
function readNumberSelection(draftId: string, revision: number, destinationIndex: unknown) {
  return Number.isSafeInteger(revision) &&
    revision > 0 &&
    typeof destinationIndex === 'number' &&
    Number.isSafeInteger(destinationIndex) &&
    destinationIndex >= 0
    ? { draftId, revision, destinationIndex }
    : undefined;
}
