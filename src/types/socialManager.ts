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
}

/*** Identity obtained from a trusted authenticator, not from operation input. */
export interface SocialManagerCaller extends SocialManagerScope {
  readonly actorId: string;
}
