import { expect, test } from 'bun:test';

import { createSocialManagerPublicationOperations } from '../src/features/trusted-social-manager-host/composition/createSocialManagerPublicationOperations.js';

type OperationsInput = Parameters<typeof createSocialManagerPublicationOperations>;
type Runtime = OperationsInput[0]['runtime'];
type Drafts = OperationsInput[2];

const caller = {
  actorId: 'actor',
  tenantId: 'tenant',
  projectId: 'project',
  environmentId: 'local',
};
const runAt = '2027-01-01T11:00:00.000Z';
const range = { allDay: false, start: runAt, duration: 'PT1M', timeZone: 'Etc/UTC' };

/*** Describe one durable publication run and the immutable config its workflow pinned. */
function publicationFixture(id: string, status: string, actorId = caller.actorId) {
  return {
    run: { id, status, flow: { id: `social-${id}`, version: '1' }, createdAt: runAt, steps: [] },
    config: {
      caller: { ...caller, actorId },
      draftId: 'draft',
      revision: 1,
      destinationIndex: 0,
      runAt,
      connectionRevision: '1',
      target: {
        provider: 'instagram',
        accountId: 'account',
        accountType: 'business',
        destinationId: 'destination',
        destinationType: 'profile',
      },
    },
  };
}

/*** Serve the calendar operation from in-memory run and draft ports. */
async function listCalendarAsync(
  fixtures: readonly ReturnType<typeof publicationFixture>[],
  drafts: Drafts,
) {
  const runtime = {
    runtime: {
      listRunsAsync: async () => fixtures.map((fixture) => fixture.run),
      getApprovalAvailabilityAsync: async () => ({ status: 'pending' }),
      getWorkflowAsync: async (_scope: unknown, flowId: string) => {
        const fixture = fixtures.find((candidate) => candidate.run.flow.id === flowId);
        const publication = { kind: 'inline', value: fixture?.config };
        return { definition: { nodes: [{ id: 'publication', config: { publication } }] } };
      },
    },
  } as unknown as Runtime;
  const operation = createSocialManagerPublicationOperations({ runtime }, () => caller, drafts)[
    'projects.social.publications.calendar.list'
  ];
  return operation?.handler({} as never, {} as never);
}

/*** Offer two revisions so that reading the current draft instead of the pinned one is visible. */
const draftStore = {
  readAsync: async (_scope: unknown, id: string, revision?: number) => ({
    id,
    revision: revision ?? 2,
    content: {
      title: revision === 1 ? 'Test' : 'Edited later',
      mediaIds: ['image'],
      destinations: [{ connectionId: 'connection', mediaIds: ['destination-image'] }],
    },
  }),
} as unknown as Drafts;

test('projects the pinned revision and redacted metadata of active caller-owned runs', async () => {
  const response = await listCalendarAsync(
    [
      publicationFixture('pending', 'pending'),
      publicationFixture('running', 'running'),
      publicationFixture('done', 'succeeded'),
      publicationFixture('foreign', 'pending', 'other-actor'),
    ],
    draftStore,
  );
  const metadata = {
    approvalStatus: 'pending',
    draftId: 'draft',
    revision: 1,
    destinationIndex: 0,
    provider: 'instagram',
    channel: 'profile',
    mediaIds: ['image', 'destination-image'],
  };

  expect(response?.body).toStrictEqual([
    {
      id: 'pending',
      title: 'Test',
      status: 'tentative',
      range,
      metadata: { ...metadata, publicationStatus: 'pending' },
    },
    {
      id: 'running',
      title: 'Test',
      status: 'confirmed',
      range,
      metadata: { ...metadata, publicationStatus: 'running' },
    },
  ]);
});

test('keeps a run visible without invented details when its pinned revision is missing', async () => {
  const response = await listCalendarAsync([publicationFixture('pending', 'pending')], {
    readAsync: async () => undefined,
  } as unknown as Drafts);

  expect(response?.body).toStrictEqual([
    {
      id: 'pending',
      title: 'Social publication',
      status: 'tentative',
      range,
      metadata: { approvalStatus: 'pending' },
    },
  ]);
});
