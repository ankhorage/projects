import type { ManagedConnection } from '@ankhorage/connection';
import type { FlowApprovalAvailability } from '@ankhorage/flow';

/*** The server-resolved boundary within which collaborators may access drafts. */
export interface SocialManagerScope {
  readonly environmentId: string;
  readonly projectId: string;
  readonly tenantId: string;
}

/*** An untrusted selection, not an authorization grant. Resolve it before provider execution. */
export interface SocialManagerDestination {
  readonly connectionId: string;
  readonly mediaIds: readonly string[];
  readonly targetId: string;
  readonly text: string;
  readonly link?: string;
}

/*** Editable content contains opaque destination and media references, never credentials. */
export interface SocialManagerDraftContent {
  readonly destinations: readonly SocialManagerDestination[];
  readonly mediaIds: readonly string[];
  readonly text: string;
  readonly title: string;
  readonly link?: string;
}

/*** An immutable draft revision suitable for binding subsequent approval to exact content. */
export interface SocialManagerDraft {
  readonly content: SocialManagerDraftContent;
  readonly createdAt: string;
  readonly id: string;
  readonly revision: number;
  readonly updatedAt: string;
}

/*** A current draft row in the authoritative flat Content Hub read projection. */
export interface SocialManagerContentDraftRow {
  readonly createdAt: string;
  readonly draftId: string;
  readonly id: string;
  readonly kind: 'draft';
  readonly mediaIds: readonly string[];
  readonly revision: number;
  readonly title: string;
  readonly updatedAt: string;
}

/*** A caller-owned publication run row in the authoritative flat Content Hub read projection. */
export interface SocialManagerContentPublicationRow {
  readonly channel: string;
  readonly connectionId: string;
  readonly destination: string;
  readonly destinationIndex: number;
  readonly draftId: string;
  readonly id: string;
  readonly kind: 'publication';
  readonly mediaIds: readonly string[];
  readonly plannedAt: string;
  readonly provider: string;
  readonly revision: number;
  readonly runId: string;
  readonly status: string;
  readonly title: string;
  /*** Flow's approval decision; `status` stays the execution status. Absent without an approval. */
  readonly approvalStatus?: FlowApprovalAvailability['status'];
  readonly receipt?: Readonly<Record<string, unknown>>;
}

/*** A Content Hub row retaining the exact identity and available authority of its source record. */
export type SocialManagerContentRow =
  SocialManagerContentDraftRow | SocialManagerContentPublicationRow;

export type SocialManagerDraftUpdate =
  | { readonly draft: SocialManagerDraft; readonly status: 'updated' }
  | { readonly status: 'conflict' | 'not-found' };

/*** Result of removing a draft from the editable content projection. */
export type SocialManagerDraftDelete = 'deleted' | 'not-found';

/*** Durable host-owned draft persistence; scope is supplied by the trusted server, never the body. */
export interface SocialManagerDraftStore {
  readonly createAsync: (
    scope: SocialManagerScope,
    content: SocialManagerDraftContent,
  ) => Promise<SocialManagerDraft>;
  readonly deleteAsync: (
    scope: SocialManagerScope,
    id: string,
  ) => Promise<SocialManagerDraftDelete>;
  readonly isMediaReferencedAsync: (scope: SocialManagerScope, mediaId: string) => Promise<boolean>;
  readonly listAsync: (scope: SocialManagerScope) => Promise<readonly SocialManagerDraft[]>;
  readonly readAsync: (
    scope: SocialManagerScope,
    id: string,
    revision?: number,
  ) => Promise<SocialManagerDraft | undefined>;
  readonly updateAsync: (
    scope: SocialManagerScope,
    id: string,
    expectedRevision: number,
    content: SocialManagerDraftContent,
  ) => Promise<SocialManagerDraftUpdate>;
}

/***
 * Which authorization boundary the trusted host composes: deterministic local development fixtures,
 * or a real provider. The server declares it; a request can never supply it.
 */
export type SocialManagerAuthorizationProvenance = 'local-fixture' | 'provider';

/***
 * Durable connection state owned by this host. The provenance is recorded when an authorization
 * completes; records without it have unknown provenance and are never treated as provider accounts.
 */
export type SocialManagerConnectionRecord = ManagedConnection &
  Readonly<{ authorizationProvenance?: SocialManagerAuthorizationProvenance }>;

/*** Identity obtained from a trusted authenticator, not from operation input. */
export interface SocialManagerCaller extends SocialManagerScope {
  readonly actorId: string;
}

/*** Immutable metadata for host-owned media selected by a Social Manager draft. */
export interface SocialManagerMedia {
  readonly byteLength: number;
  readonly contentType: string;
  readonly createdAt: string;
  readonly kind: 'image' | 'video';
  readonly mediaId: string;
  readonly name: string;
}

/*** Raw upload content accepted only at the trusted Social Manager host boundary. */
export interface SocialManagerMediaUpload {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly name?: string;
}

/*** Durable caller-scoped media persistence with immutable content references. */
export interface SocialManagerMediaStore {
  readonly listAsync: (caller: SocialManagerCaller) => Promise<readonly SocialManagerMedia[]>;
  readonly loadAsync: (
    caller: SocialManagerCaller,
    mediaId: string,
  ) => Promise<Readonly<{ bytes: Uint8Array; media: SocialManagerMedia }> | undefined>;
  readonly readAsync: (
    caller: SocialManagerCaller,
    mediaId: string,
  ) => Promise<SocialManagerMedia | undefined>;
  readonly readForPublicationAsync: (
    input: Readonly<{ actorId: string; mediaId: string; tenantId: string }>,
  ) => Promise<SocialManagerMedia | undefined>;
  readonly removeAsync: (
    caller: SocialManagerCaller,
    mediaId: string,
    isReferencedAsync: (media: SocialManagerMedia) => Promise<boolean>,
  ) => Promise<'not-found' | 'referenced' | 'removed'>;
  readonly uploadAsync: (
    caller: SocialManagerCaller,
    upload: SocialManagerMediaUpload,
  ) => Promise<SocialManagerMedia>;
}
