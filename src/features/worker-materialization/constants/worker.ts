/** Built Worker module uploaded by the Workers adapter; server code never lives in the asset directory. */
export const WORKER_ENTRY_SOURCE_PATH = 'src/worker/index.ts';
/** Declarative database configuration kept outside the Worker entry's executable composition. */
export const WORKER_DATABASE_SOURCE_PATH = 'src/worker/database.ts';
/** Built Worker module consumed by the Workers deployment boundary. */
export const WORKER_BUILT_ENTRY = 'dist/worker/index.js';
/** Public static assets uploaded beside the Worker. */
export const WORKER_WEB_DIRECTORY = 'dist/web';
/** Server entry of the trusted host on a self-hosted Minikube target. */
export const LOCAL_HOST_ENTRY_SOURCE_PATH = 'src/server/trustedHost.ts';
/** Declarative database configuration beside the self-hosted server entry. */
export const LOCAL_HOST_DATABASE_SOURCE_PATH = 'src/server/database.ts';
