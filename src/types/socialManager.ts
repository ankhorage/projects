/*** The server-resolved boundary within which collaborators may access drafts. */
export interface SocialManagerScope {
  readonly tenantId: string;
  readonly projectId: string;
  readonly environmentId: string;
}

/*** An untrusted selection, not an authorization grant. Resolve it before provider execution. */
export interface SocialManagerDestination {
  readonly connectionId: string;
  readonly targetId: string;
  readonly text: string;
  readonly mediaIds: readonly string[];
  readonly link?: string;
}

/*** Editable content contains opaque destination and media references, never credentials. */
export interface SocialManagerDraftContent {
  readonly title: string;
  readonly text: string;
  readonly mediaIds: readonly string[];
  readonly link?: string;
  readonly destinations: readonly SocialManagerDestination[];
}

/*** An immutable draft revision suitable for binding subsequent approval to exact content. */
export interface SocialManagerDraft {
  readonly id: string;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly content: SocialManagerDraftContent;
}

export type SocialManagerDraftUpdate =
  | { readonly status: 'updated'; readonly draft: SocialManagerDraft }
  | { readonly status: 'not-found' | 'conflict' };

/*** Durable host-owned draft persistence; scope is supplied by the trusted server, never the body. */
export interface SocialManagerDraftStore {
  readonly createAsync: (
    scope: SocialManagerScope,
    content: SocialManagerDraftContent,
  ) => Promise<SocialManagerDraft>;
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
  readonly isMediaReferencedAsync: (scope: SocialManagerScope, mediaId: string) => Promise<boolean>;
}

/*** Identity obtained from a trusted authenticator, not from operation input. */
export interface SocialManagerCaller extends SocialManagerScope {
  readonly actorId: string;
}

/*** Immutable metadata for host-owned media selected by a Social Manager draft. */
export interface SocialManagerMedia {
  readonly mediaId: string;
  readonly name: string;
  readonly kind: 'image' | 'video';
  readonly contentType: string;
  readonly byteLength: number;
  readonly createdAt: string;
}

/*** Raw upload content accepted only at the trusted Social Manager host boundary. */
export interface SocialManagerMediaUpload {
  readonly name?: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
}

/*** Durable caller-scoped media persistence with immutable content references. */
export interface SocialManagerMediaStore {
  readonly uploadAsync: (
    caller: SocialManagerCaller,
    upload: SocialManagerMediaUpload,
  ) => Promise<SocialManagerMedia>;
  readonly listAsync: (caller: SocialManagerCaller) => Promise<readonly SocialManagerMedia[]>;
  readonly readAsync: (
    caller: SocialManagerCaller,
    mediaId: string,
  ) => Promise<SocialManagerMedia | undefined>;
  readonly loadAsync: (
    caller: SocialManagerCaller,
    mediaId: string,
  ) => Promise<Readonly<{ media: SocialManagerMedia; bytes: Uint8Array }> | undefined>;
  readonly readForPublicationAsync: (
    input: Readonly<{ tenantId: string; actorId: string; mediaId: string }>,
  ) => Promise<SocialManagerMedia | undefined>;
  readonly removeAsync: (
    caller: SocialManagerCaller,
    mediaId: string,
    isReferencedAsync: (media: SocialManagerMedia) => Promise<boolean>,
  ) => Promise<'removed' | 'not-found' | 'referenced'>;
}
