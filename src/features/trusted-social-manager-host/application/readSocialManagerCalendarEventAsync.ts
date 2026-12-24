import type { FlowRunSnapshot } from '@ankhorage/contracts/flow';

import type { SocialManagerCaller } from '../../../types/socialManager.js';
import { readPublicationConfig } from '../domain/publicationConfig.js';

import type { createSocialManagerPublicationRuntime } from './createSocialManagerPublicationRuntime.js';
import type { SocialManagerContentPublication } from './listSocialManagerContentPublicationsAsync.js';

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;

/*** Convert a configured durable publication run into a short UTC Calendar appointment. */
export async function readSocialManagerCalendarEventAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller,
  run: FlowRunSnapshot,
  publication: SocialManagerContentPublication | undefined,
) {
  const workflow = await runtime.runtime.getWorkflowAsync(
    { tenantId: caller.tenantId, projectId: caller.projectId },
    run.flow.id,
    run.flow.version,
  );
  const node = workflow?.definition.nodes.find((candidate) => candidate.id === 'publication');
  if (!node) return [];
  try {
    const { runAt } = readPublicationConfig(node, caller);
    return [
      {
        id: run.id,
        title: publication?.title ?? 'Social publication',
        status: run.status === 'pending' ? 'tentative' : 'confirmed',
        range: { allDay: false, start: runAt, duration: 'PT1M', timeZone: 'Etc/UTC' },
        // Without its pinned revision a run stays visible and cancellable, but gains no details.
        ...(publication === undefined
          ? {}
          : {
              metadata: {
                provider: publication.provider,
                channel: publication.channel,
                mediaIds: publication.mediaIds,
                publicationStatus: run.status,
              },
            }),
      },
    ];
  } catch {
    return [];
  }
}
