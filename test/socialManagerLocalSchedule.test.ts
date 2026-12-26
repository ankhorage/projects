import { composeAuthorizedApiRuntime } from '@ankhorage/api';
import { expect, test } from 'bun:test';

import {
  createSocialManagerPublicationRuntime,
  createTrustedSocialManagerHost,
  type SocialManagerPublicationRequest,
} from '../src/index.js';

const caller = {
  actorId: 'actor',
  tenantId: 'tenant',
  projectId: 'project',
  environmentId: 'local',
};
const operationId = 'projects.social.publications.schedule';
const selection = { draftId: 'draft', revision: 3, destinationIndex: 1 };
const zurich = { localDate: '2027-01-15', localTime: '09:30', timeZone: 'Europe/Zurich' };

/*** Dispatch one schedule body through the authorized host and capture what reaches scheduling. */
async function dispatchAsync(body: unknown, authorized = true) {
  const scheduled: SocialManagerPublicationRequest[] = [];
  const unused = () => Promise.reject(new Error('Unexpected dependency use.'));
  const drafts = {
    createAsync: unused,
    deleteAsync: unused,
    isMediaReferencedAsync: unused,
    listAsync: unused,
    readAsync: unused,
    updateAsync: unused,
  };
  const publication = createSocialManagerPublicationRuntime({
    scope: caller,
    drafts,
    flow: {
      store: {} as never,
      persistence: {} as never,
      security: {} as never,
      clock: { now: () => new Date('2027-01-01T10:00:00.000Z') },
    },
    discovery: { discoverAuthorizedTargetsAsync: unused, resolveAuthorizedTargetAsync: unused },
    mediaPreflight: { preflightAsync: unused },
    resolveBindingAsync: unused,
    resolveMediaAsync: unused,
  });
  const host = createTrustedSocialManagerHost({
    appId: 'social-manager',
    scope: caller,
    drafts,
    publication: {
      runtime: {
        ...publication,
        scheduleAsync: (request) => {
          scheduled.push(request);
          return Promise.resolve({ approvalId: 'approval', run: {} as never });
        },
      },
    },
    definition: {
      id: 'social-manager-schedule',
      origin: 'internal',
      protocol: 'rest',
      basePath: '/internal',
      endpoints: {
        [operationId]: {
          id: operationId,
          kind: 'http',
          operations: {
            [operationId]: {
              id: operationId,
              protocol: 'http',
              intent: 'create',
              method: 'POST',
            },
          },
        },
      },
      handlers: { [operationId]: { operationId, capability: operationId } },
    },
    authenticateCallerAsync: async () => caller,
    authorizeCallerAsync: async () => authorized,
  });
  const response = await composeAuthorizedApiRuntime(host.composition).dispatchAsync({
    operationId,
    method: 'POST',
    params: {},
    query: {},
    headers: {},
    body,
  });
  return { response, scheduled };
}

test.each([
  ['Europe/Zurich', '2027-01-15', '09:30', '2027-01-15T08:30:00.000Z'],
  ['Europe/Zurich', '2027-07-15', '09:30', '2027-07-15T07:30:00.000Z'],
  ['America/New_York', '2027-01-15', '09:30', '2027-01-15T14:30:00.000Z'],
  ['America/New_York', '2027-07-15', '09:30', '2027-07-15T13:30:00.000Z'],
  ['Europe/Zurich', '2027-03-28', '01:59', '2027-03-28T00:59:00.000Z'],
  ['Europe/Zurich', '2027-03-28', '03:00', '2027-03-28T01:00:00.000Z'],
  ['Europe/Zurich', '2027-10-31', '01:59', '2027-10-30T23:59:00.000Z'],
  ['Europe/Zurich', '2027-10-31', '03:00', '2027-10-31T02:00:00.000Z'],
  ['Australia/Lord_Howe', '2027-01-15', '09:30', '2027-01-14T22:30:00.000Z'],
])('schedules %s %s %s as %s', async (timeZone, localDate, localTime, runAt) => {
  const { response, scheduled } = await dispatchAsync({
    ...selection,
    localDate,
    localTime,
    timeZone,
  });
  expect(response.status).toBe(202);
  expect(scheduled).toEqual([{ ...selection, caller, runAt }]);
});

test.each([
  ['nonexistent_local_time', { localDate: '2027-03-28', localTime: '02:30' }],
  ['ambiguous_local_time', { localDate: '2027-10-31', localTime: '02:30' }],
  ['past_local_time', { localDate: '2026-12-31' }],
  ['past_local_time', { localDate: '2027-01-01', localTime: '11:00' }],
  ['invalid_local_time', { localDate: '2027-02-30' }],
  ['invalid_local_time', { localTime: '24:00' }],
  ['invalid_local_time', { localTime: '9:30' }],
  ['invalid_local_time', { localDate: '' }],
  ['invalid_time_zone', { timeZone: 'Europe/Nowhere' }],
  ['invalid_time_zone', { timeZone: '+01:00' }],
  ['invalid_publication_request', { timeZone: undefined }],
  ['invalid_publication_request', { localTime: undefined }],
  ['invalid_publication_request', { runAt: '2027-01-15T08:30:00.000Z' }],
])('rejects with %s for %j', async (code, override) => {
  const { response, scheduled } = await dispatchAsync({ ...selection, ...zurich, ...override });
  expect(response).toMatchObject({ status: 400, body: { error: { code } } });
  expect(scheduled).toEqual([]);
});

test('keeps the UTC runAt request unchanged', async () => {
  const runAt = '2027-01-15T08:30:00.000Z';
  const { response, scheduled } = await dispatchAsync({ ...selection, runAt });
  expect(response.status).toBe(202);
  expect(scheduled).toEqual([{ ...selection, caller, runAt }]);
});

test('does not schedule a local time for an unauthorized caller', async () => {
  const { response, scheduled } = await dispatchAsync({ ...selection, ...zurich }, false);
  expect(response.status).toBe(403);
  expect(scheduled).toEqual([]);
});
