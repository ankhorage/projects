import type { AppManifest } from '@ankhorage/contracts';

/*** Opt into the generated Runtime provider shell and preserve each manifest's configured public start route. */
export function createRootNavigatorGenerationOptions(manifest: AppManifest) {
  return {
    ...(manifest.navigator.initialRouteName === undefined ? {} : { rootRedirect: true as const }),
    rootLayoutWrapper: {
      module: '@/generated/runtimeShell',
      exportName: 'GeneratedRuntimeShell',
    },
  };
}
