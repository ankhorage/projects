import { createHash } from 'node:crypto';
import { constants, lstat, mkdir, open } from 'node:fs/promises';
import { join } from 'node:path';

import type {
  FacebookPagesOperation,
  FacebookPagesOperationStore,
  InstagramProfessionalOperation,
  InstagramProfessionalOperationStore,
  LinkedinOperation,
  LinkedinOperationStore,
  PinterestOperation,
  PinterestOperationStore,
  SocialActionCommand,
} from '@ankhorage/social';
import { isMissingPathError, writeJsonFileAtomic } from '@ankhorage/utility/node/fs';
import { isRecord } from '@ankhorage/utility/object';

export type SocialOperationStores = Readonly<{
  facebookPages: FacebookPagesOperationStore;
  instagramProfessional: InstagramProfessionalOperationStore;
  linkedin: LinkedinOperationStore;
  pinterest: PinterestOperationStore;
}>;

type Provider = keyof SocialOperationStores;
type StoredOperation =
  FacebookPagesOperation | InstagramProfessionalOperation | LinkedinOperation | PinterestOperation;
type StoredDocument = Readonly<{
  version: 1;
  operations: Readonly<Record<Provider, readonly StoredOperation[]>>;
}>;
type OperationPersistence = Readonly<{
  getAsync: <T extends StoredOperation>(
    provider: Provider,
    command: SocialActionCommand,
  ) => Promise<T | null>;
  updateAsync: <T extends StoredOperation>(
    provider: Provider,
    operation: T,
    claim: boolean,
  ) => Promise<T | null>;
}>;

/***
 * Create filesystem-backed Social provider operation stores for one trusted local host.
 * The directory is explicitly single-writer: atomic writes and this mutex coordinate one
 * adapter instance, while multiple processes require an external lock.
 */
export async function createSocialOperationStoresAsync(
  directory: string,
): Promise<SocialOperationStores> {
  const root = join(directory, 'social-operations');
  await mkdir(root, { recursive: true, mode: 0o700 });
  const stat = await lstat(root);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0) {
    throw new Error('Social operation directory must be private.');
  }
  const persistence = createOperationPersistence(root, createSerialAsyncMutex());
  return createSocialOperationStores(persistence);
}

/*** Bind each published provider store contract to the shared durable operation document. */
function createSocialOperationStores(persistence: OperationPersistence): SocialOperationStores {
  return {
    facebookPages: {
      getAsync: (command) => persistence.getAsync<FacebookPagesOperation>('facebookPages', command),
      saveAsync: async (operation) => {
        const existing = await persistence.updateAsync(
          'facebookPages',
          operation,
          operation.state === 'started',
        );
        if (existing) throw new Error('Facebook operation is already started.');
      },
    },
    instagramProfessional: {
      getAsync: (command) =>
        persistence.getAsync<InstagramProfessionalOperation>('instagramProfessional', command),
      saveAsync: async (operation) => {
        await persistence.updateAsync('instagramProfessional', operation, false);
      },
      claimAsync: (operation) => persistence.updateAsync('instagramProfessional', operation, true),
    },
    linkedin: {
      getAsync: (command) => persistence.getAsync<LinkedinOperation>('linkedin', command),
      claimAsync: async (operation) => {
        const existing = await persistence.updateAsync('linkedin', operation, true);
        return existing
          ? { state: 'existing' as const, operation: existing }
          : { state: 'claimed' as const };
      },
      saveAsync: async (operation) => {
        await persistence.updateAsync('linkedin', operation, false);
      },
    },
    pinterest: {
      getAsync: (command) => persistence.getAsync<PinterestOperation>('pinterest', command),
      claimAsync: async (operation) => {
        const existing = await persistence.updateAsync('pinterest', operation, true);
        return existing
          ? { state: 'existing' as const, operation: existing }
          : { state: 'claimed' as const };
      },
      saveAsync: async (operation) => {
        await persistence.updateAsync('pinterest', operation, false);
      },
    },
  };
}

/*** Coordinate read and atomic replacement of one private operation document. */
function createOperationPersistence(
  root: string,
  mutations: ReturnType<typeof createSerialAsyncMutex>,
): OperationPersistence {
  return {
    getAsync: async <T extends StoredOperation>(
      provider: Provider,
      command: SocialActionCommand,
    ): Promise<T | null> => {
      const operation = operationsFor(await readDocumentAsync(root), provider).find(
        (candidate) => operationKey(candidate.command) === operationKey(command),
      );
      return (operation ?? null) as T | null;
    },
    updateAsync: <T extends StoredOperation>(provider: Provider, operation: T, claim: boolean) =>
      mutations.runAsync(async () => {
        const document = await readDocumentAsync(root);
        const current = operationsFor(document, provider);
        const key = operationKey(operation.command);
        const existing = current.find((candidate) => operationKey(candidate.command) === key) as
          T | undefined;
        if (existing && !isSameIdentity(existing, operation))
          throw new Error('Social operation identity collision.');
        if (claim && existing && existing.state !== 'rejected') return existing;
        const operations = existing
          ? current.map((candidate) =>
              operationKey(candidate.command) === key ? operation : candidate,
            )
          : [...current, operation];
        await saveDocumentAsync(root, replaceOperations(document, provider, operations));
        return null;
      }),
  };
}

/*** Select one statically known provider partition without caller-controlled object indexing. */
function operationsFor(document: StoredDocument, provider: Provider): readonly StoredOperation[] {
  switch (provider) {
    case 'facebookPages':
      return document.operations.facebookPages;
    case 'instagramProfessional':
      return document.operations.instagramProfessional;
    case 'linkedin':
      return document.operations.linkedin;
    case 'pinterest':
      return document.operations.pinterest;
  }
}

/*** Replace only one provider partition while preserving all other provider operation records. */
function replaceOperations(
  document: StoredDocument,
  provider: Provider,
  operations: readonly StoredOperation[],
): StoredDocument {
  const current = document.operations;
  switch (provider) {
    case 'facebookPages':
      return { ...document, operations: { ...current, facebookPages: operations } };
    case 'instagramProfessional':
      return { ...document, operations: { ...current, instagramProfessional: operations } };
    case 'linkedin':
      return { ...document, operations: { ...current, linkedin: operations } };
    case 'pinterest':
      return { ...document, operations: { ...current, pinterest: operations } };
  }
}

/*** Read only a private regular document and reject malformed persisted state. */
async function readDocumentAsync(root: string): Promise<StoredDocument> {
  const path = join(root, 'operations.json');
  try {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      if (!(await handle.stat()).isFile())
        throw new Error('Social operation file must be regular.');
      const document: unknown = JSON.parse(await handle.readFile('utf8'));
      if (!isStoredDocument(document)) throw new Error('Social operation document is invalid.');
      return document;
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (isMissingPathError(error)) return { version: 1, operations: emptyOperations() };
    throw error;
  }
}

/*** Persist all provider records together so claims are never partially visible. */
async function saveDocumentAsync(root: string, document: StoredDocument): Promise<void> {
  await writeJsonFileAtomic(join(root, 'operations.json'), document);
}

/*** Derive a path-independent key from the complete untrusted Social command identity. */
function operationKey(command: SocialActionCommand): string {
  return createHash('sha256').update(JSON.stringify(command)).digest('hex');
}

/*** Refuse a same-command key from changing its trusted authorization binding. */
function isSameIdentity(left: StoredOperation, right: StoredOperation): boolean {
  return (
    operationKey(left.command) === operationKey(right.command) &&
    left.authorizationRef === right.authorizationRef
  );
}

/*** Construct the full provider partition for a newly initialized operation document. */
function emptyOperations(): StoredDocument['operations'] {
  return { facebookPages: [], instagramProfessional: [], linkedin: [], pinterest: [] };
}

/*** Validate the persisted envelope before opaque provider operation values reach callers. */
function isStoredDocument(value: unknown): value is StoredDocument {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.operations)) return false;
  const { operations } = value;
  return (
    Array.isArray(operations.facebookPages) &&
    operations.facebookPages.every((operation) => isStoredOperation('facebookPages', operation)) &&
    Array.isArray(operations.instagramProfessional) &&
    operations.instagramProfessional.every((operation) =>
      isStoredOperation('instagramProfessional', operation),
    ) &&
    Array.isArray(operations.linkedin) &&
    operations.linkedin.every((operation) => isStoredOperation('linkedin', operation)) &&
    Array.isArray(operations.pinterest) &&
    operations.pinterest.every((operation) => isStoredOperation('pinterest', operation))
  );
}

/*** Require every retained operation to include a complete command and authorization binding. */
function isStoredOperation(provider: Provider, value: unknown): value is StoredOperation {
  if (
    !isRecord(value) ||
    typeof value.state !== 'string' ||
    typeof value.authorizationRef !== 'string' ||
    value.authorizationRef.length === 0 ||
    !isCommand(value.command)
  ) {
    return false;
  }
  return provider === 'instagramProfessional'
    ? isInstagramOperation(value)
    : isReceiptOperation(value, provider);
}

/*** Validate the stable command identity used as the durable operation key. */
function isCommand(value: unknown): value is SocialActionCommand {
  return (
    isRecord(value) &&
    typeof value.operationKey === 'string' &&
    typeof value.tenantId === 'string' &&
    typeof value.actorId === 'string' &&
    isRecord(value.target) &&
    typeof value.target.provider === 'string' &&
    typeof value.target.accountId === 'string' &&
    typeof value.target.accountType === 'string' &&
    typeof value.target.destinationId === 'string' &&
    typeof value.target.destinationType === 'string' &&
    isRecord(value.action) &&
    typeof value.action.kind === 'string'
  );
}

/*** Retain only documented Instagram stages and their stage-specific durable details. */
function isInstagramOperation(value: Record<string, unknown>): boolean {
  return (
    value.state === 'comment-started' ||
    (value.state === 'creating-children' &&
      Array.isArray(value.childContainerIds) &&
      value.childContainerIds.every((id) => typeof id === 'string')) ||
    ((value.state === 'container-created' || value.state === 'publication-started') &&
      typeof value.containerId === 'string') ||
    (value.state === 'completed' && isReceipt(value.receipt))
  );
}

/*** Retain only documented simple provider stages and require complete completion receipts. */
function isReceiptOperation(
  value: Record<string, unknown>,
  provider: Exclude<Provider, 'instagramProfessional'>,
): boolean {
  const states =
    provider === 'facebookPages'
      ? ['started', 'completed', 'rejected']
      : ['started', 'completed', 'rejected'];
  return (
    states.includes(value.state as string) &&
    (value.state !== 'completed' || isReceipt(value.receipt))
  );
}

/*** Require a completion receipt to retain its stable operation, authorization, and target bindings. */
function isReceipt(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.receiptId === 'string' &&
    typeof value.operationKey === 'string' &&
    typeof value.tenantId === 'string' &&
    typeof value.actorId === 'string' &&
    typeof value.authorizationRef === 'string' &&
    isRecord(value.target) &&
    typeof value.target.provider === 'string' &&
    typeof value.target.accountId === 'string' &&
    typeof value.target.accountType === 'string' &&
    typeof value.target.destinationId === 'string' &&
    typeof value.target.destinationType === 'string'
  );
}

function createSerialAsyncMutex(): Readonly<{
  runAsync: <T>(operation: () => Promise<T>) => Promise<T>;
}> {
  let tail = Promise.resolve();
  return {
    runAsync: async <T>(operation: () => Promise<T>): Promise<T> => {
      const previous = tail;
      let release: () => void = () => undefined;
      tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      return operation().finally(release);
    },
  };
}
