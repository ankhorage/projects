/** A bounded request for one published environmental-source operation. */
export type UwmEnvironmentalSelection = Readonly<{
  operation: string;
  source: string;
  values: Readonly<Record<string, number | string>>;
}>;

/** Confirmed source, site and measured rows for authorized scientific reconciliation. */
export type UwmSourceRecordEntry = Readonly<{
  identity: Readonly<{ fields: Readonly<Record<string, string>> }>;
  record: Readonly<Record<string, unknown>>;
  resource: string;
  relationships?: Readonly<
    Record<
      string,
      Readonly<{
        identity: Readonly<{ fields: Readonly<Record<string, string>> }>;
        resource: string;
      }>
    >
  >;
}>;

export type UwmEnvironmentalRecordRows = Readonly<{
  observations: readonly Readonly<{
    coordinates: readonly (number | string)[];
    record: Readonly<Record<string, unknown>>;
  }>[];
  site: string;
  siteMetadata: Readonly<Record<string, unknown>>;
  source: string;
  sourceMetadata: Readonly<Record<string, unknown>>;
  sourceName: string;
  datasetId?: string;
}>;
