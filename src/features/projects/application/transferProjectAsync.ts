import { isDeepEqual } from '@ankhorage/utility/object';

import type { Project } from '../../../types/projects.js';
import type {
  ProjectAssetReference,
  ProjectTransferResult,
  TransferProjectInput,
} from '../../../types/projectTransfer.js';
import { collectProjectAssetReferences } from '../domain/collectProjectAssetReferences.js';
import { isProject } from '../domain/isProject.js';

/*** Transfer one project and its referenced assets between two trusted compositions.
 *
 * The same explicit operation serves local-to-cloud and cloud-to-local transfer. Both sides are
 * authorized before any read or write, the canonical project is validated, assets are copied before
 * the project becomes visible, and an existing destination project is replaced only when its
 * complete mutable state is proven to be an ancestor of the source.
 */
export async function transferProjectAsync(
  input: TransferProjectInput,
): Promise<ProjectTransferResult> {
  await assertAuthorizedAsync(input, 'source');
  await assertAuthorizedAsync(input, 'destination');

  const source = await input.source.repository.readAsync(input.id);
  if (source === null) throw new Error(`Project identity '${input.id}' was not found.`);
  if (!isProject(source) || source.id !== input.id) {
    throw new Error('Project transfer source is not a valid project.');
  }

  const destination = await input.destination.repository.readAsync(input.id);
  const outcome = classifyTransfer(source, destination);
  if (outcome === 'unchanged') return { project: source, outcome, assets: [] };

  const assets = collectProjectAssetReferences(source);
  await Promise.all(assets.map(async (asset) => copyAssetAsync(input, asset)));

  if (outcome === 'created') {
    await input.destination.repository.createAsync(source);
  } else {
    // Re-check inside the repository's atomic update so a concurrent destination edit is a conflict.
    const updated = await input.destination.repository.updateAsync(input.id, (current) => {
      if (classifyTransfer(source, current) !== 'fast-forwarded') throw conflictError(input.id);
      return source;
    });
    if (updated === null) throw conflictError(input.id);
  }
  return { project: source, outcome, assets };
}

/*** Ask the trusted host to authorize one side of the transfer for the acting identity. */
async function assertAuthorizedAsync(
  input: TransferProjectInput,
  side: 'destination' | 'source',
): Promise<void> {
  if (!(await input.authorizeAsync({ side, projectId: input.id }))) {
    throw new Error(`Project transfer is not authorized for the ${side}.`);
  }
}

/*** Decide whether a transfer creates, fast-forwards, is a no-op, or conflicts with the destination. */
function classifyTransfer(
  source: Project,
  destination: null | Project,
): ProjectTransferResult['outcome'] {
  if (destination === null) return 'created';
  const isSameLineage =
    destination.id === source.id &&
    destination.createdAt === source.createdAt &&
    destination.name === source.name &&
    isManifestAncestor(destination.manifest, source.manifest);
  if (!isSameLineage) throw conflictError(source.id);
  return isDeepEqual(destination, source) ? 'unchanged' : 'fast-forwarded';
}

/*** Verify that the complete destination manifest state occurs unchanged in source history. */
function isManifestAncestor(
  ancestor: Project['manifest'],
  descendant: Project['manifest'],
): boolean {
  const revisionsMatch =
    ancestor.revisions.length <= descendant.revisions.length &&
    isDeepEqual(ancestor.revisions, descendant.revisions.slice(0, ancestor.revisions.length));
  if (!revisionsMatch) return false;
  const { draft } = ancestor;
  if (draft === null) return ancestor.revisions.length === 0;
  return descendant.revisions.some(
    (revision) =>
      revision.id === draft.revisionId &&
      revision.savedAt === draft.savedAt &&
      isDeepEqual(revision.manifest, draft.manifest),
  );
}

/*** Create the conflict raised for diverged, unrelated or concurrently changed destination projects. */
function conflictError(id: string): Error {
  return new Error(`Project transfer conflict: destination project '${id}' has diverged.`);
}

/*** Copy one asset through caller-scoped read/write adapters without overwriting unequal bytes. */
async function copyAssetAsync(
  input: TransferProjectInput,
  asset: ProjectAssetReference,
): Promise<void> {
  const label = `${asset.bucket}/${asset.path}`;
  await assertAssetAuthorizedAsync(input, asset, 'source');
  await assertAssetAuthorizedAsync(input, asset, 'destination');
  const source = await input.source.assets.read(asset);
  if (!source.ok)
    throw new Error(`Project asset '${label}' cannot be read: ${source.error.message}`);
  const destination = await input.destination.assets.read(asset);
  if (destination.ok) {
    assertSameBytes(asset, source.data.body, destination.data.body);
    return;
  }
  if (destination.error.code !== 'not_found') {
    throw new Error(`Project asset '${label}' cannot be verified: ${destination.error.message}`);
  }
  const uploaded = await input.destination.assets.upload({
    ...asset,
    body: source.data.body,
    upsert: false,
    ...(source.data.contentType === undefined ? {} : { contentType: source.data.contentType }),
  });
  if (uploaded.ok) return;
  const afterRace = await input.destination.assets.read(asset);
  if (afterRace.ok) {
    assertSameBytes(asset, source.data.body, afterRace.data.body);
    return;
  }
  throw new Error(`Project asset '${label}' cannot be stored: ${uploaded.error.message}`);
}

/*** Ask the trusted host to authorize one referenced object on one side of the transfer. */
async function assertAssetAuthorizedAsync(
  input: TransferProjectInput,
  asset: ProjectAssetReference,
  side: 'destination' | 'source',
): Promise<void> {
  if (!(await input.authorizeAssetAsync({ asset, side, projectId: input.id }))) {
    throw new Error(
      `Project asset '${asset.bucket}/${asset.path}' is not authorized for the ${side}.`,
    );
  }
}

/*** Reject a destination asset when its authorized bytes do not exactly match the source. */
function assertSameBytes(
  asset: ProjectAssetReference,
  source: Uint8Array,
  destination: Uint8Array,
): void {
  if (
    source.length !== destination.length ||
    !Uint8Array.prototype.every.call(source, (value, index) => value === destination.at(index))
  ) {
    throw new Error(
      `Project asset '${asset.bucket}/${asset.path}' conflicts with destination bytes.`,
    );
  }
}
