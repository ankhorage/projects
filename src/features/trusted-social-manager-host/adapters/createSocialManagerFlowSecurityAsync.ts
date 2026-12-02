import { createHash } from 'node:crypto';
import { constants, lstat, mkdir, open } from 'node:fs/promises';
import { join } from 'node:path';

import type { SecretStoreAdapter } from '@ankhorage/contracts/secrets';
import {
  createFlowSecurityPort,
  type FlowApprovalStorePort,
  type FlowOperationStorePort,
  type FlowRateLimitPort,
  type FlowRuntimeStorePort,
  type FlowSecurityApproval,
  type FlowSecurityAuditPort,
  type FlowSecurityGrant,
  type FlowSecurityOperationIdentity,
  type FlowSecurityPort,
} from '@ankhorage/flow';
import { isMissingPathError, writeJsonFileAtomic } from '@ankhorage/utility/node/fs';
import { isRecord } from '@ankhorage/utility/object';

import { readPublicationConfig } from '../domain/publicationConfig.js';

const publicationCapability = 'projects.social.publication.execute';
const publicationStep = ':step:publication';

export type CreateSocialManagerFlowSecurityInput = Readonly<{
  scope: Readonly<{ tenantId: string; projectId: string; environmentId: string }>;
  store: FlowRuntimeStorePort;
  grants: readonly FlowSecurityGrant[];
  audit: FlowSecurityAuditPort;
  rateLimit: FlowRateLimitPort;
  secretStore: SecretStoreAdapter;
}>;

type OperationDocument = Readonly<{
  version: 1;
  operations: Readonly<Record<string, 'claimed' | 'consumed'>>;
}>;

/***
 * Compose Flow's canonical permit boundary with host-owned durable publication approvals and claims.
 * Approval lookup derives the exact operation identity from the immutable Flow revision.
 */
export async function createSocialManagerFlowSecurityAsync(
  directory: string,
  input: CreateSocialManagerFlowSecurityInput,
): Promise<FlowSecurityPort> {
  const root = join(directory, 'social-flow-security');
  await mkdir(root, { recursive: true, mode: 0o700 });
  const stat = await lstat(root);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0)
    throw new Error('Social Flow security directory must be private.');
  return createFlowSecurityPort({
    approvalStore: createApprovalStore(input),
    operationStore: createOperationStore(root),
    grants: input.grants,
    audit: input.audit,
    rateLimit: input.rateLimit,
    secretStore: input.secretStore,
  });
}

/*** Resolve an approval only when its Flow run and immutable publication node match the full permit. */
function createApprovalStore(input: CreateSocialManagerFlowSecurityInput): FlowApprovalStorePort {
  return {
    getAsync: async (operation) => {
      const runId = runIdOf(operation);
      if (!runId) return undefined;
      const scope = { tenantId: operation.actor.tenantId, projectId: operation.actor.projectId };
      const run = await input.store.getRunAsync(scope, runId);
      if (!run) return undefined;
      const workflow = await input.store.getWorkflowAsync(scope, run.flow.id, run.flow.version);
      const node = workflow?.definition.nodes.find((candidate) => candidate.id === 'publication');
      if (!node?.config || !samePublicationIdentity(operation, input.scope, node, run.id))
        return undefined;
      const approval = await input.store.getApprovalAsync(scope, `social-approval:${run.id}`);
      if (approval?.runId !== run.id) return undefined;
      return {
        operation,
        status:
          approval.status === 'approved' || approval.status === 'pending'
            ? approval.status
            : 'rejected',
      } satisfies FlowSecurityApproval;
    },
  };
}

/*** Create an atomic single-process durable permit claim store keyed by the complete Flow identity. */
function createOperationStore(root: string): FlowOperationStorePort {
  const mutation = createMutationAsync(root);
  return {
    claimAsync: (operation) =>
      mutation((document) => {
        const key = operationKey(operation);
        if (operationState(document, key) !== undefined) return [document, false];
        return [replaceOperationState(document, key, 'claimed'), true];
      }),
    consumeAsync: (operation) =>
      mutation((document) => {
        const key = operationKey(operation);
        if (operationState(document, key) !== 'claimed') return [document, false];
        return [replaceOperationState(document, key, 'consumed'), true];
      }),
    releaseAsync: (operation) =>
      mutation((document) => {
        const key = operationKey(operation);
        if (operationState(document, key) !== 'claimed') return [document, undefined];
        return [removeOperationState(document, key), undefined];
      }),
  };
}

/*** Serialize document updates so claim, consumption, and release cannot interleave in one host. */
function createMutationAsync(root: string) {
  let tail = Promise.resolve();
  return async <T>(
    operation:
      | ((document: OperationDocument) => readonly [OperationDocument, T])
      | ((document: OperationDocument) => Promise<readonly [OperationDocument, T]>),
  ): Promise<T> => {
    const previous = tail;
    let release: () => void = () => undefined;
    tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      const [next, value] = await operation(await readDocumentAsync(root));
      await writeJsonFileAtomic(join(root, 'operations.json'), next);
      return value;
    } finally {
      release();
    }
  };
}

/*** Read and validate the security claim document without following an attacker-controlled symlink. */
async function readDocumentAsync(root: string): Promise<OperationDocument> {
  try {
    const handle = await open(
      join(root, 'operations.json'),
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
    try {
      if (!(await handle.stat()).isFile())
        throw new Error('Social Flow security state is not a file.');
      const value: unknown = JSON.parse(await handle.readFile('utf8'));
      if (!isOperationDocument(value)) throw new Error('Social Flow security state is invalid.');
      return value;
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (isMissingPathError(error)) return { version: 1, operations: {} };
    throw error;
  }
}

/*** Reject malformed claim state before it can weaken exact-once publication semantics. */
function isOperationDocument(value: unknown): value is OperationDocument {
  return (
    isRecord(value) &&
    value.version === 1 &&
    isRecord(value.operations) &&
    Object.values(value.operations).every((state) => state === 'claimed' || state === 'consumed')
  );
}

/*** Require the durable work key to identify the exact publication step for one Flow run. */
function runIdOf(operation: FlowSecurityOperationIdentity): string | undefined {
  if (
    operation.capability !== publicationCapability ||
    operation.operationId !== operation.idempotencyKey ||
    !operation.operationId.endsWith(publicationStep)
  )
    return undefined;
  const runId = operation.operationId.slice(0, -publicationStep.length);
  return runId.trim() ? runId : undefined;
}

/*** Bind approval lookup to caller scope, immutable publication configuration, and exact work identity. */
function samePublicationIdentity(
  operation: FlowSecurityOperationIdentity,
  scope: CreateSocialManagerFlowSecurityInput['scope'],
  node: Parameters<typeof readPublicationConfig>[0],
  runId: string,
): boolean {
  try {
    const config = readPublicationConfig(node, scope);
    return (
      runIdOf(operation) === runId &&
      operation.actor.id === config.caller.actorId &&
      operation.actor.tenantId === config.caller.tenantId &&
      operation.actor.projectId === config.caller.projectId &&
      operation.actor.environment === config.caller.environmentId
    );
  } catch {
    return false;
  }
}

/*** Hash every security-relevant field so a claim cannot be reused for a different operation identity. */
function operationKey(operation: FlowSecurityOperationIdentity): string {
  return createHash('sha256').update(JSON.stringify(operation)).digest('hex');
}

/*** Read an exact persisted claim state without allowing arbitrary object-property access. */
function operationState(
  document: OperationDocument,
  key: string,
): 'claimed' | 'consumed' | undefined {
  return Object.entries(document.operations).find(([candidate]) => candidate === key)?.[1];
}

/*** Replace one exact claim state while retaining every unrelated durable operation record. */
function replaceOperationState(
  document: OperationDocument,
  key: string,
  state: 'claimed' | 'consumed',
): OperationDocument {
  return {
    ...document,
    operations: Object.fromEntries([
      ...Object.entries(document.operations).filter(([candidate]) => candidate !== key),
      [key, state],
    ]),
  };
}

/*** Remove only an unconsumed claim so a retry may obtain a fresh permit for the same identity. */
function removeOperationState(document: OperationDocument, key: string): OperationDocument {
  return {
    ...document,
    operations: Object.fromEntries(
      Object.entries(document.operations).filter(([candidate]) => candidate !== key),
    ),
  };
}
