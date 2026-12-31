import type { InfraLedger } from '@ankhorage/contracts/infra';
import type { InfraSecretReference } from '@ankhorage/contracts/infra';

/*** Server-only deployment policy for one authenticated Social Manager project environment. */
export interface SocialManagerDeclarativeHostPolicy {
  readonly dataDirectory: string;
  readonly environment: string;
  readonly grants: readonly Readonly<{ operations: readonly string[]; subject: string }>[];
  readonly hostname: string;
  readonly port: number;
  readonly projectId: string;
  readonly rateLimit: Readonly<{ maximum: number; windowMilliseconds: number }>;
  readonly sqlConnectionReference: InfraSecretReference;
  readonly tenantId: string;
}

/*** Canonical provisioned outputs and non-secret policy supplied by the deployment owner. */
export interface SocialManagerDeclarativeHostMaterialization {
  readonly infraLedger: InfraLedger;
  readonly policy: SocialManagerDeclarativeHostPolicy;
}
