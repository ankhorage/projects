import type { DatabaseDataSourceConfig } from '@ankhorage/contracts/data';
import type { DbCollectionDefinition, DbFieldDefinition } from '@ankhorage/contracts/db';

/*** Declare record ids and receipt times as server-generated on every supplied collection. */
export function withUwmServerGeneratedFields(
  dataSources: Readonly<Record<string, DatabaseDataSourceConfig>>,
): Readonly<Record<string, DatabaseDataSourceConfig>> {
  return Object.fromEntries(
    Object.entries(dataSources).map(([id, dataSource]) => [
      id,
      {
        ...dataSource,
        collections: Object.fromEntries(
          Object.entries(dataSource.collections ?? {}).map(([name, collection]) => [
            name,
            withGeneratedFields(collection),
          ]),
        ),
      },
    ]),
  );
}

/*** Mark the UUID primary key and the `ingested_at` timestamp of one collection. */
function withGeneratedFields(collection: DbCollectionDefinition): DbCollectionDefinition {
  const idField = collection.primaryKey ?? 'id';
  return {
    ...collection,
    fields: collection.fields.map((field): DbFieldDefinition => {
      if (field.name === idField && field.type === 'uuid') {
        return { ...field, generatedOnInsert: 'uuid' };
      }
      return field.name === 'ingested_at' && field.type === 'datetime'
        ? { ...field, generatedOnInsert: 'utc-receipt-time' }
        : field;
    }),
  };
}
