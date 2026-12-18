import type { AppManifest } from '@ankhorage/contracts';
import type {
  NavigatorDependencyRequirement,
  NavigatorGenerationBindings,
  NavigatorRuntimePlatform,
} from '@ankhorage/contracts/navigator';
import { createNavigatorPlan, generateNavigator } from '@ankhorage/navigator';

import { createRootNavigatorGenerationOptions } from './createRootNavigatorGenerationOptions.js';

export interface NavigatorMaterializationInput {
  readonly bindings: NavigatorGenerationBindings;
  readonly expoRouterVersion: string;
  readonly platform: NavigatorRuntimePlatform;
}

interface MaterializedFile {
  readonly relativePath: string;
  readonly source: string;
}

/*** Generated route files together with the packages Navigator requires them to resolve. */
export interface NavigatorMaterialization {
  readonly dependencies: readonly NavigatorDependencyRequirement[];
  readonly files: readonly MaterializedFile[];
}

/*** Generate Navigator's route files and dependency requirements from the composed Runtime and caller bindings. */
export function createNavigatorMaterializationFiles(
  manifest: AppManifest,
  navigatorInput: NavigatorMaterializationInput,
  bindings: NavigatorGenerationBindings,
): NavigatorMaterialization {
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
  return {
    dependencies: navigator.dependencies,
    files: navigator.files.map((file) => ({ relativePath: file.path, source: file.contents })),
  };
}

/*** Reject Navigator diagnostics that make a generated application invalid before filesystem side effects. */
function assertNoErrors(
  diagnostics: readonly Readonly<{ message: string; severity: 'error' | 'warning' }>[],
): void {
  const errors = diagnostics.filter(({ severity }) => severity === 'error');
  if (errors.length > 0) {
    throw new Error(
      `Navigator cannot materialize this revision: ${errors.map(({ message }) => message).join(' ')}`,
    );
  }
}
