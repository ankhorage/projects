import type { FlowRunSnapshot } from '@ankhorage/contracts/flow';

import type { SocialManagerCaller } from '../../../types/socialManager.js';
import { readPublicationConfig } from '../domain/publicationConfig.js';

import type { createSocialManagerPublicationRuntime } from './createSocialManagerPublicationRuntime.js';
import type { SocialManagerContentPublication } from './listSocialManagerContentPublicationsAsync.js';
import { readPublicationNodeAsync } from './readPublicationNodeAsync.js';
import { readSocialManagerApprovalAsync } from './readSocialManagerApprovalAsync.js';

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;

/*** Convert a configured durable publication run into a short UTC Calendar appointment. */
export async function readSocialManagerCalendarEventAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller,
  run: FlowRunSnapshot,
  publication: SocialManagerContentPublication | undefined,
) {
  const node = await readPublicationNodeAsync(runtime, caller, run);
  if (!node) return [];
  try {
    const { runAt } = readPublicationConfig(node, caller);
    const approvalStatus =
      publication?.approvalStatus ??
      (await readSocialManagerApprovalAsync(runtime, caller, run))?.status;
    const metadata = {
      ...(approvalStatus === undefined ? {} : { approvalStatus }),
      // Without its pinned revision a run stays visible and cancellable, but gains no post details.
      ...(publication === undefined
        ? {}
        : {
            draftId: publication.draftId,
            revision: publication.revision,
            destinationIndex: publication.destinationIndex,
            provider: publication.provider,
            channel: publication.channel,
            mediaIds: publication.mediaIds,
            publicationStatus: run.status,
          }),
    };
    return [
      {
        id: run.id,
        title: publication?.title ?? 'Social publication',
        status: run.status === 'pending' ? 'tentative' : 'confirmed',
        range: { allDay: false, start: runAt, duration: 'PT1M', timeZone: 'Etc/UTC' },
        ...(Object.keys(metadata).length === 0 ? {} : { metadata }),
      },
    ];
  } catch {
    return [];
  }
}
