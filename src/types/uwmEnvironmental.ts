/** A bounded request for one published environmental-source operation. */
export type UwmEnvironmentalSelection = Readonly<{
  operation: string;
  source: string;
  values: Readonly<Record<string, number | string>>;
}>;
