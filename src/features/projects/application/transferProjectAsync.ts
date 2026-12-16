import type { Project, ProjectManifestRevision } from '../../../types/projects.js';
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
 * the project becomes visible, and an existing destination project is replaced only when it is an
 * ancestor of the source (a fast-forward). Diverged or unrelated destination projects are conflicts.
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
  side: 'source' | 'destination',
): Promise<void> {
  if (!(await input.authorizeAsync({ side, projectId: input.id }))) {
    throw new Error(`Project transfer is not authorized for the ${side}.`);
  }
}

/*** Decide whether a transfer creates, fast-forwards, is a no-op, or conflicts with the destination. */
function classifyTransfer(
  source: Project,
  destination: Project | null,
): ProjectTransferResult['outcome'] {
  if (destination === null) return 'created';
  const isSameLineage =
    destination.id === source.id &&
    destination.createdAt === source.createdAt &&
    destination.updatedAt <= source.updatedAt &&
    isRevisionPrefix(destination.manifest.revisions, source.manifest.revisions);
  if (!isSameLineage) throw conflictError(source.id);
  return JSON.stringify(destination) === JSON.stringify(source) ? 'unchanged' : 'fast-forwarded';
}

/*** Whether every destination revision is byte-identical to the same position in the source. */
function isRevisionPrefix(
  prefix: readonly ProjectManifestRevision[],
  full: readonly ProjectManifestRevision[],
): boolean {
  return (
    prefix.length <= full.length &&
    JSON.stringify(prefix) === JSON.stringify(full.slice(0, prefix.length))
  );
}

/*** Create the conflict raised for diverged, unrelated or concurrently changed destination projects. */
function conflictError(id: string): Error {
  return new Error(`Project transfer conflict: destination project '${id}' has diverged.`);
}

/*** Copy one asset's bytes through the source's resolved URL into the destination storage. */
async function copyAssetAsync(
  input: TransferProjectInput,
  asset: ProjectAssetReference,
): Promise<void> {
  const label = `${asset.bucket}/${asset.path}`;
  const resolved = await input.source.assets.resolve({ ...asset });
  if (!resolved.ok) {
    throw new Error(`Project asset '${label}' cannot be resolved: ${resolved.error.message}`);
  }
  const response = await input.fetch(resolved.data.asset.url);
  if (!response.ok) {
    throw new Error(`Project asset '${label}' cannot be read (HTTP ${response.status}).`);
  }
  const contentType = response.headers.get('content-type');
  // Never overwrite: an existing destination object is a conflict, not a silent replacement.
  const uploaded = await input.destination.assets.upload({
    ...asset,
    body: new Uint8Array(await response.arrayBuffer()),
    upsert: false,
    ...(contentType === null ? {} : { contentType }),
  });
  if (!uploaded.ok) {
    throw new Error(`Project asset '${label}' cannot be stored: ${uploaded.error.message}`);
  }
}
