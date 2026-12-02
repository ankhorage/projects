import type { AppManifest } from '@ankhorage/contracts';
import type {
  NavigatorGenerationBindings,
  NavigatorRuntimePlatform,
} from '@ankhorage/contracts/navigator';
import { createNavigatorPlan, generateNavigator } from '@ankhorage/navigator';

import { createRootNavigatorGenerationOptions } from './createRootNavigatorGenerationOptions.js';

export interface NavigatorMaterializationInput {
  readonly bindings: NavigatorGenerationBindings;
  readonly platform: NavigatorRuntimePlatform;
  readonly expoRouterVersion: string;
}

interface MaterializedFile {
  readonly relativePath: string;
  readonly source: string;
}

/*** Generate Navigator's route files from the composed Runtime and caller bindings. */
export function createNavigatorMaterializationFiles(
  manifest: AppManifest,
  navigatorInput: NavigatorMaterializationInput,
  bindings: NavigatorGenerationBindings,
): readonly MaterializedFile[] {
  const navigatorPlan = createNavigatorPlan(manifest.navigator, {
    platform: navigatorInput.platform,
    expoRouterVersion: navigatorInput.expoRouterVersion,
  });
  const navigator = generateNavigator(
    navigatorPlan,
    bindings,
    createRootNavigatorGenerationOptions(manifest),
  );
  assertNoErrors(navigator.diagnostics);
  return navigator.files.map((file) => ({ relativePath: file.path, source: file.contents }));
}

/*** Reject Navigator diagnostics that make a generated application invalid before filesystem side effects. */
function assertNoErrors(
  diagnostics: readonly Readonly<{ severity: 'error' | 'warning'; message: string }>[],
): void {
  const errors = diagnostics.filter(({ severity }) => severity === 'error');
  if (errors.length > 0) {
    throw new Error(
      `Navigator cannot materialize this revision: ${errors.map(({ message }) => message).join(' ')}`,
    );
  }
}
