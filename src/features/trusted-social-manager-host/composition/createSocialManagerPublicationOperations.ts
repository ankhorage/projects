import type { ApiHandler } from '@ankhorage/api';
import type {
  AuthorizationDecision,
  AuthorizationDecisionRequest,
} from '@ankhorage/contracts/authorization';
import type { FlowRunSnapshot } from '@ankhorage/contracts/flow';
import { isRecord } from '@ankhorage/utility/object';

import type { SocialManagerCaller, SocialManagerDraftStore } from '../../../types/socialManager.js';
import type { SocialManagerPublicationRequest } from '../../../types/socialManagerPublication.js';
import type { createSocialManagerPublicationRuntime } from '../application/createSocialManagerPublicationRuntime.js';
import {
  listSocialManagerContentPublicationsAsync,
  type SocialManagerContentPublication,
} from '../application/listSocialManagerContentPublicationsAsync.js';
import { readAuthorizedSocialManagerPublicationAsync } from '../application/readAuthorizedSocialManagerPublicationAsync.js';
import { readSocialManagerApprovalAsync } from '../application/readSocialManagerApprovalAsync.js';
import { readSocialManagerCalendarEventAsync } from '../application/readSocialManagerCalendarEventAsync.js';
import { readSocialManagerPublicationOwnerAsync } from '../application/readSocialManagerPublicationOwnerAsync.js';
import { isSameSocialManagerCaller } from '../domain/isSameSocialManagerCaller.js';
import { normalizeScheduleBody } from '../domain/normalizeScheduleBody.js';

type PublicationRuntime = ReturnType<typeof createSocialManagerPublicationRuntime>;
type PublicationOperation = Readonly<{
  handler: ApiHandler;
  intent: 'create' | 'delete' | 'read' | 'update';
  method: 'DELETE' | 'GET' | 'POST';
}>;

export type SocialManagerPublicationHostDependencies = Readonly<{
  runtime: PublicationRuntime;
  decideAuthorizationAsync?: (
    request: AuthorizationDecisionRequest,
  ) => Promise<AuthorizationDecision>;
}>;

/*** Bind protected Flow publication lifecycle operations to the authenticated caller. */
export function createSocialManagerPublicationOperations(
  input: SocialManagerPublicationHostDependencies,
  callerOf: (request: Parameters<ApiHandler>[0]) => SocialManagerCaller | undefined,
  drafts: SocialManagerDraftStore,
): Readonly<Record<string, PublicationOperation>> {
  return {
    'projects.social.publications.prepare': createOperation((request) =>
      schedulePublicationAsync(input.runtime, callerOf(request), request.body, true),
    ),
    'projects.social.publications.publish': createOperation((request) =>
      schedulePublicationAsync(input.runtime, callerOf(request), request.body, false),
    ),
    'projects.social.publications.schedule': createOperation((request) => {
      const normalized = normalizeScheduleBody(request.body, input.runtime.resolveLocalRunAt);
      return 'code' in normalized
        ? Promise.resolve(invalidResponse(normalized.code))
        : schedulePublicationAsync(input.runtime, callerOf(request), normalized.body, true);
    }),
    'projects.social.publications.cancel': deleteOperation((request) =>
      cancelPublicationAsync(input.runtime, callerOf(request), request.params.runId),
    ),
    'projects.social.publications.execution.status': readOperation((request) =>
      readPublicationAsync(input, callerOf(request), request.params.runId),
    ),
    'projects.social.publications.approval.status': readOperation((request) =>
      readApprovalAsync(input, callerOf(request), request.params.runId),
    ),
    'projects.social.publications.approval.resolve': updateOperation((request) =>
      resolveApprovalAsync(input, callerOf(request), request.params.runId, request.body),
    ),
    'projects.social.publications.scheduled.list': readOperation((request) =>
      listPublicationsAsync(input.runtime, callerOf(request), drafts, true),
    ),
    'projects.social.publications.calendar.list': readOperation((request) =>
      listPublicationCalendarEventsAsync(input.runtime, callerOf(request), drafts),
    ),
    'projects.social.publications.history.list': readOperation((request) =>
      listPublicationsAsync(input.runtime, callerOf(request), drafts, false),
    ),
    'projects.social.publications.receipts.list': readOperation((request) =>
      listReceiptsAsync(input.runtime, callerOf(request)),
    ),
  };
}

/*** Prepare a server-owned Flow run and its exact approval without trusting caller identity JSON. */
async function schedulePublicationAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller | undefined,
  body: unknown,
  scheduled: boolean,
) {
  const request = caller && readPublicationRequest(body, caller, scheduled);
  if (!request) return invalidResponse();
  try {
    return { status: 202, body: await runtime.scheduleAsync(request) };
  } catch {
    return invalidResponse();
  }
}

/*** Cancel only a nonterminal Social publication run in the authenticated caller scope. */
async function cancelPublicationAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller | undefined,
  runId: string | undefined,
) {
  const run =
    caller && runId ? await readCallerPublicationAsync(runtime, caller, runId) : undefined;
  if (!caller || !run) return missingResponse();
  const cancelled = await runtime.runtime.cancelRunAsync(scopeOf(caller), run.id);
  if (!cancelled) return missingResponse();
  return { body: await projectRunAsync(runtime, caller, cancelled) };
}

/*** Project one caller-owned Social publication execution without exposing Flow node configuration. */
async function readPublicationAsync(
  input: SocialManagerPublicationHostDependencies,
  caller: SocialManagerCaller | undefined,
  runId: string | undefined,
) {
  const run =
    caller && runId
      ? await readAuthorizedSocialManagerPublicationAsync(input, caller, runId, 'read')
      : undefined;
  return caller && run
    ? { body: await projectRunAsync(input.runtime, caller, run) }
    : missingResponse();
}

/*** Read approval availability only after resolving the caller-owned durable publication run. */
async function readApprovalAsync(
  input: SocialManagerPublicationHostDependencies,
  caller: SocialManagerCaller | undefined,
  runId: string | undefined,
) {
  const run =
    caller && runId
      ? await readAuthorizedSocialManagerPublicationAsync(input, caller, runId, 'read')
      : undefined;
  if (!caller || !run) return missingResponse();
  const approval = await readSocialManagerApprovalAsync(input.runtime, caller, run);
  return approval ? { body: approval } : missingResponse();
}

/*** Resolve the exact pending approval as the authenticated actor, never an actor supplied by JSON. */
async function resolveApprovalAsync(
  input: SocialManagerPublicationHostDependencies,
  caller: SocialManagerCaller | undefined,
  runId: string | undefined,
  body: unknown,
) {
  const run =
    caller && runId
      ? await readAuthorizedSocialManagerPublicationAsync(input, caller, runId, 'resolve')
      : undefined;
  const approved = isRecord(body) && typeof body.approved === 'boolean' ? body.approved : undefined;
  if (!caller || !run || approved === undefined) return missingResponse();
  const approval = await input.runtime.runtime.resolveApprovalAsync({
    scope: scopeOf(caller),
    actorId: caller.actorId,
    approvalId: `social-approval:${run.id}`,
    approved,
  });
  return approval ? { body: approval } : missingResponse();
}

/*** List only the caller's Social runs, partitioned into active queue and completed history. */
async function listPublicationsAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller | undefined,
  drafts: SocialManagerDraftStore,
  scheduled: boolean,
) {
  if (!caller) return { body: [] };
  const runs = await listCallerPublicationRunsAsync(runtime, caller);
  const publications = await listSocialManagerContentPublicationsAsync(runtime, caller, drafts);
  const publicationByRunId = new Map(publications.map((item) => [item.runId, item]));
  return {
    body: await Promise.all(
      runs
        .filter((run) => isActive(run) === scheduled)
        .map((run) => projectRunAsync(runtime, caller, run, publicationByRunId.get(run.id))),
    ),
  };
}

/*** Project active caller-owned durable publications into ZORA's canonical timed Calendar events. */
async function listPublicationCalendarEventsAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller | undefined,
  drafts: SocialManagerDraftStore,
) {
  if (!caller) return { body: [] };
  const runs = await listCallerPublicationRunsAsync(runtime, caller);
  const publications = await listSocialManagerContentPublicationsAsync(runtime, caller, drafts);
  const publicationByRunId = new Map(publications.map((item) => [item.runId, item]));
  const events = await Promise.all(
    runs
      .filter(isActive)
      .map((run) =>
        readSocialManagerCalendarEventAsync(runtime, caller, run, publicationByRunId.get(run.id)),
      ),
  );
  return { body: events.flat() };
}

/*** Project redacted Social receipts from terminal or active publication run outputs. */
async function listReceiptsAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller | undefined,
) {
  if (!caller) return { body: [] };
  const runs = await listCallerPublicationRunsAsync(runtime, caller);
  return {
    body: runs.flatMap((run) => receiptOf(run) ?? []),
  };
}

/*** Parse only the serializable request fields whose ownership begins at the authenticated caller. */
function readPublicationRequest(
  body: unknown,
  caller: SocialManagerCaller,
  scheduled: boolean,
): SocialManagerPublicationRequest | undefined {
  if (!isRecord(body) || typeof body.draftId !== 'string' || !body.draftId.trim()) return undefined;
  const { revision, destinationIndex, runAt } = body;
  if (
    typeof revision !== 'number' ||
    typeof destinationIndex !== 'number' ||
    !Number.isSafeInteger(revision) ||
    !Number.isSafeInteger(destinationIndex)
  )
    return undefined;
  if (scheduled && typeof runAt !== 'string') return undefined;
  if (!scheduled && runAt !== undefined) return undefined;
  return {
    caller,
    draftId: body.draftId,
    revision,
    destinationIndex,
    ...(typeof runAt === 'string' ? { runAt } : {}),
  };
}

/*** Load a caller-scoped publication and reject unrelated Flow runs from this host projection. */
async function readCallerPublicationAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller,
  runId: string,
) {
  const run = await runtime.runtime.getRunAsync(scopeOf(caller), runId);
  return run && (await isCallerPublicationRunAsync(runtime, caller, run)) ? run : undefined;
}

/*** List only runs whose immutable config matches the current environment and authorized project. */
async function listCallerPublicationRunsAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller,
): Promise<readonly FlowRunSnapshot[]> {
  const runs = await runtime.runtime.listRunsAsync(scopeOf(caller));
  const matches = await Promise.all(
    runs.map(async (run) =>
      (await isCallerPublicationRunAsync(runtime, caller, run)) ? run : undefined,
    ),
  );
  return matches.filter((run): run is FlowRunSnapshot => run !== undefined);
}

/*** Bind a Flow run to the configured environment; host authorization retains collaborator access. */
async function isCallerPublicationRunAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller,
  run: FlowRunSnapshot,
): Promise<boolean> {
  const owner = await readSocialManagerPublicationOwnerAsync(runtime.runtime, caller, run);
  return owner !== undefined && isSameSocialManagerCaller(owner, caller);
}

/*** Identify Flow statuses whose durable work is still eligible for future execution. */
function isActive(run: FlowRunSnapshot): boolean {
  return !['cancelled', 'failed', 'succeeded', 'timed_out'].includes(run.status);
}

/***
 * Project redaction-safe execution status with Flow's approval decision, plus the pinned post
 * identity when the caller's list projection resolved it.
 */
async function projectRunAsync(
  runtime: PublicationRuntime,
  caller: SocialManagerCaller,
  run: FlowRunSnapshot,
  publication?: SocialManagerContentPublication,
) {
  const approvalStatus =
    publication?.approvalStatus ??
    (await readSocialManagerApprovalAsync(runtime, caller, run))?.status;
  return {
    id: run.id,
    status: run.status,
    ...(approvalStatus === undefined ? {} : { approvalStatus }),
    ...(publication === undefined
      ? {}
      : {
          draftId: publication.draftId,
          revision: publication.revision,
          destinationIndex: publication.destinationIndex,
          title: publication.title,
        }),
    createdAt: run.createdAt,
    ...(run.startedAt === undefined ? {} : { startedAt: run.startedAt }),
    ...(run.completedAt === undefined ? {} : { completedAt: run.completedAt }),
  };
}

/*** Extract the existing redacted publication receipt output without surfacing arbitrary step values. */
function receiptOf(run: FlowRunSnapshot): readonly unknown[] | undefined {
  const value = run.steps.find((step) => step.nodeId === 'publication')?.output?.receipt;
  return value?.kind === 'inline' && isRecord(value.value) ? [value.value] : undefined;
}

/*** Derive the server-authoritative Flow resource scope from the authenticated caller. */
function scopeOf(caller: SocialManagerCaller) {
  return { tenantId: caller.tenantId, projectId: caller.projectId };
}

/*** Declare one read operation using the canonical HTTP method and data intent. */
function readOperation(handler: ApiHandler): PublicationOperation {
  return { intent: 'read', method: 'GET', handler };
}

/*** Declare one creation operation using the canonical HTTP method and data intent. */
function createOperation(handler: ApiHandler): PublicationOperation {
  return { intent: 'create', method: 'POST', handler };
}

/*** Declare one resolution operation using the canonical update intent. */
function updateOperation(handler: ApiHandler): PublicationOperation {
  return { intent: 'update', method: 'POST', handler };
}

/*** Declare one cancellation operation using the canonical delete method and intent. */
function deleteOperation(handler: ApiHandler): PublicationOperation {
  return { intent: 'delete', method: 'DELETE', handler };
}

/*** Return a stable validation error without reflecting untrusted publication input. */
function invalidResponse(code = 'invalid_publication_request') {
  return { status: 400, body: { error: { code } } };
}

/*** Hide caller ownership and publication existence behind one stable response. */
function missingResponse() {
  return { status: 404, body: { error: { code: 'publication_not_found' } } };
}
