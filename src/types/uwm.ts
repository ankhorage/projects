import type { ApiRequest, ApiRuntime } from '@ankhorage/api';
import type { registerFastifyApiAsync, RegisterFastifyApiOptions } from '@ankhorage/api-fastify';
import type {
  DatabaseDataSourceConfig,
  InternalRestApiDefinition,
} from '@ankhorage/contracts/data';
import type { DbAdapter } from '@ankhorage/contracts/db';
import type {
  StorageAdapter,
  StorageResolveAdapter,
  StorageUploadInput,
} from '@ankhorage/contracts/storage';
import type {
  EndpointTestCredentialResolver,
  EndpointTestFetch,
  MeteoSwissRadarDecodeInput,
  MeteoSwissRadarDecodeResult,
} from '@ankhorage/data-sources';

/** One authenticated Urban Water Monitor caller. Identity is server-owned, never request input. */
export interface UwmCaller {
  readonly actorId: string;
  readonly environmentId: string;
  readonly projectId: string;
  readonly roles: readonly string[];
  readonly tenantId: string;
}

/** The project scope one host instance serves. */
export type UwmScope = Pick<UwmCaller, 'environmentId' | 'projectId' | 'tenantId'>;

/** Explicit operation ids per role. A role or operation that is not listed is denied. */
export type UwmRoleGrants = Readonly<Record<string, readonly string[]>>;

/** One stored record as the rules and policies see it. */
export type UwmRecord = Readonly<Record<string, unknown>>;

/** Host-owned record visibility decision. A rejected promise denies access. */
export type UwmRecordVisibilityPolicy = (
  input: Readonly<{
    access: 'read' | 'write';
    caller: UwmCaller;
    collection: string;
    record: UwmRecord;
  }>,
) => Promise<boolean>;

/** Injected private object storage. Downloads require signed resolution, never a public URL. */
export interface UwmFileStorage {
  readonly adapter: Pick<StorageAdapter, 'upload'> & StorageResolveAdapter;
  readonly bucket: string;
  readonly storageId?: StorageUploadInput['storageId'];
}

/** Explicit event candidate rule. No threshold or gap has a default. */
export type UwmCandidateRule = Readonly<{
  above: number;
  basis: string;
  maximumGapMinutes: number;
  unit: string;
}> &
  (Readonly<{ kind: 'overflow' }> | Readonly<{ kind: 'rainfall' | 'runoff'; parameter: string }>);

/** Documented study context around one event. */
export interface UwmContextWindow {
  readonly basis: string;
  readonly minutesAfter: number;
  readonly minutesBefore: number;
}

/**
 * The pure scientific rules owned by the Urban Water Monitor template. The host loads authorized
 * records and passes them through; it implements none of these rules itself.
 */
export interface UwmEventRules {
  assessEvent(input: {
    readonly estimates: readonly UwmRecord[];
    readonly event: UwmRecord;
    readonly events: readonly UwmRecord[];
    readonly observations: readonly UwmRecord[];
    readonly samples: readonly UwmRecord[];
    readonly window: UwmContextWindow;
  }): unknown;
  compareModelEstimates(
    estimates: readonly UwmRecord[],
    observations: readonly UwmRecord[],
  ): readonly unknown[];
  createCandidates(
    observations: readonly UwmRecord[],
    rules: readonly UwmCandidateRule[],
  ): readonly unknown[];
  rankSamplingLocations(
    event: UwmRecord,
    locations: readonly UwmRecord[],
    samples: readonly UwmRecord[],
  ): readonly unknown[];
}

/**
 * Upload body of `projects.uwm.files.upload`, `projects.uwm.lab.import` and
 * `projects.uwm.scientific-metadata.import` (UTF-8 application/json profile envelope only).
 */
export interface UwmFileUploadRequest {
  readonly base64: string;
  readonly contentType: string;
  readonly name?: string;
}

/** Stable private reference returned by `projects.uwm.files.upload` under `data`. */
export interface UwmFileReference {
  readonly byte_length: number;
  readonly checksum: string;
  readonly media_type: string;
  readonly uploaded_at: string;
  readonly uploaded_by: string;
  readonly uri: string;
  readonly file_name?: string;
}

/** Query of `projects.uwm.files.download`. */
export interface UwmFileDownloadRequest {
  readonly uri: string;
}

/** Short-lived signed download returned by `projects.uwm.files.download` under `data`. */
export interface UwmFileDownload {
  readonly url: string;
  readonly expires_at?: string;
}

/** Response data of `projects.uwm.lab.import`. */
export interface UwmLabImportResult {
  readonly file: UwmFileReference;
  readonly imported: number;
}

/** One rejected import row, numbered as in the file including its header row. */
export interface UwmLabImportError {
  readonly message: string;
  readonly row: number;
}

/** Query of `projects.uwm.science.export`. */
export interface UwmScienceExportRequest {
  readonly format: 'csv' | 'xlsx';
  readonly representation: 'normalized' | 'raw';
  readonly resource: string;
}

/** One profile-versioned scientific metadata exchange request. */
export interface UwmScientificMetadataExchangeRequest {
  readonly profile: string;
  readonly version: string;
}

/** A provider-scoped identity used to reconcile one declared UWM entity. */
export interface UwmScientificMetadataIdentity {
  readonly fields: Readonly<Record<string, string>>;
}

/** A relationship is named by a declared resource and its provider-scoped identity. */
export interface UwmScientificMetadataRelationship {
  readonly identity: UwmScientificMetadataIdentity;
  readonly resource: string;
}

/** One bounded record submitted to the profile-aware reconciliation operation. */
export interface UwmScientificMetadataImportRecord {
  readonly identity: UwmScientificMetadataIdentity;
  readonly record: UwmRecord;
  readonly resource: string;
  readonly relationships?: Readonly<Record<string, UwmScientificMetadataRelationship>>;
}

/**
 * Structured body of `projects.uwm.scientific-metadata.import`, also accepted as the JSON
 * content of a UwmFileUploadRequest. The profile and records are validated after decoding.
 */
export interface UwmScientificMetadataImportRequest {
  readonly profile: UwmScientificMetadataExchangeRequest;
  readonly records: readonly UwmScientificMetadataImportRecord[];
}

/** Request body of `projects.uwm.events.candidates`. */
export interface UwmEventCandidatesRequest {
  readonly rules: readonly UwmCandidateRule[];
}

/** Request body of `projects.uwm.events.evidence`. */
export interface UwmEventEvidenceRequest {
  readonly eventId: string;
  readonly window: UwmContextWindow;
}

/** Request body of `projects.uwm.measurements.compare`. */
export interface UwmMeasurementComparisonRequest {
  readonly eventId?: string;
}

/** A bounded, scoped radar query. The host selects assets from official discovery. */
export interface UwmRadarRequest {
  readonly locationId: string;
  readonly product: 'combiprecip' | 'precip';
  readonly timeEnd: string;
  readonly timeStart: string;
}

/** Recording requires a visible, verified MeteoSwiss source-dataset record. */
export interface UwmRadarRecordRequest extends UwmRadarRequest {
  readonly sourceDatasetId: string;
}

/** Server-only transport and decoder inputs for radar retrieval. */
export interface UwmRadarProvider {
  /** Enforce `arrayBuffer(maxBytes)`, reject redirects and never attach credentials. */
  readonly fetch: EndpointTestFetch;
  readonly decodeAsync?: (
    input: MeteoSwissRadarDecodeInput,
  ) => Promise<MeteoSwissRadarDecodeResult>;
}

/** One caller-safe sample with the source facts required for later recording. */
export interface UwmRadarObservation {
  readonly asset: Readonly<{ id: string; checksum?: string }>;
  readonly grid: MeteoSwissRadarDecodeResult['grid'];
  readonly interval: MeteoSwissRadarDecodeResult['interval'];
  readonly product: MeteoSwissRadarDecodeResult['product'];
  readonly quality: MeteoSwissRadarDecodeResult['quality'];
  readonly sample: MeteoSwissRadarDecodeResult['samples'][number];
  readonly source: MeteoSwissRadarDecodeResult['source'];
  readonly unit: MeteoSwissRadarDecodeResult['unit'];
  readonly accumulationMinutes?: MeteoSwissRadarDecodeResult['accumulationMinutes'];
}

/** Retrieval has no database side effect. */
export interface UwmRadarRetrieval {
  readonly locationId: string;
  readonly observations: readonly UwmRadarObservation[];
  readonly sourceDataset: Readonly<{ provider: 'meteoswiss'; sourceId: string }>;
}

/** Everything a composing host has to supply. Nothing is provisioned or read from the environment. */
export interface CreateTrustedUwmHostInput {
  /** Adapter of this host's project scope. */
  readonly adapter: DbAdapter;
  readonly appId: string;
  readonly dataSources: Readonly<Record<string, DatabaseDataSourceConfig>>;
  /** The Urban Water Monitor internal database API, without the host operations. */
  readonly definition: InternalRestApiDefinition;
  readonly eventRules: UwmEventRules;
  readonly files: UwmFileStorage;
  readonly isRecordVisibleAsync: UwmRecordVisibilityPolicy;
  readonly roleGrants: UwmRoleGrants;
  readonly scope: UwmScope;
  /** Server-controlled transport and optional credential resolution for published official APIs. */
  readonly environmental?: Readonly<{
    fetch: EndpointTestFetch;
    /** Explicit BAFU live-data staleness threshold, in minutes. */
    bafuLiveMaxAgeMinutes?: number;
    credentialResolver?: EndpointTestCredentialResolver;
    /** Host-authorized local UWO slices; keys are stable resource identities, never client paths. */
    uwoResources?: Readonly<
      Record<
        string,
        Readonly<{
          databasePath: string;
          datasetId: string;
          datasetName: string;
          attribution?: string;
          license?: string;
          url?: string;
        }>
      >
    >;
  }>;
  readonly radar?: UwmRadarProvider;
  readonly authenticateCallerAsync: (request: ApiRequest) => Promise<undefined | UwmCaller>;
}

/** The composed authorized runtime and its Fastify registration. */
export interface TrustedUwmHost {
  readonly runtime: ApiRuntime;
  readonly registerFastifyAsync: (
    server: Parameters<typeof registerFastifyApiAsync>[0],
    options?: RegisterFastifyApiOptions,
  ) => Promise<unknown>;
}
