import type {
  NavigatorDependencyRequirement,
  NavigatorGenerationBindings,
} from '@ankhorage/contracts/navigator';

const generatedDevelopmentDependencies = {
  '@ankhorage/ankh': '^0.13.70',
  '@ankhorage/devtools': '^4.0.92',
  typescript: '~6.0.3',
} as const;

const generatedScripts = { 'devtools:sync': 'ankh devtools sync .' } as const;
const generatedPackageManager = 'bun@1.4.5';
const generatedProjectsDependency = '^2.0.0';
const declarativeSocialHostProjectsDependency = '^2.24.0';

/*** Compose generated Runtime dependencies and bindings with caller-owned Navigator extensions. */
export function composeGeneratedRuntimeMaterialization(
  input: Readonly<{
    readonly callerBindings: NavigatorGenerationBindings;
    readonly packageSource: string;
    readonly runtimeBindings: NavigatorGenerationBindings;
    readonly runtimeDependencies: Readonly<Record<string, string>>;
    readonly socialManager: boolean;
    readonly trustedUwmHost: boolean;
    readonly socialManagerDeclarative?: boolean;
    readonly socialManagerProduction?: boolean;
  }>,
): Readonly<{ navigatorBindings: NavigatorGenerationBindings; packageSource: string }> {
  assertNoConflictingRuntimeBindings(input.callerBindings, input.runtimeBindings);
  const packageJson = JSON.parse(input.packageSource) as Readonly<{
    dependencies: Readonly<Record<string, string>>;
    devDependencies?: Readonly<Record<string, string>>;
    scripts?: Readonly<Record<string, string>>;
  }>;
  return {
    navigatorBindings: {
      ...input.callerBindings,
      ...input.runtimeBindings,
      guards: { ...input.callerBindings.guards, ...input.runtimeBindings.guards },
      screens: { ...input.callerBindings.screens, ...input.runtimeBindings.screens },
    },
    packageSource: `${JSON.stringify(
      {
        ...packageJson,
        packageManager: generatedPackageManager,
        dependencies: composeDependencies(packageJson.dependencies, input),
        devDependencies: {
          ...packageJson.devDependencies,
          ...generatedDevelopmentDependencies,
        },
        scripts: {
          ...packageJson.scripts,
          ...generatedScripts,
          ...(input.socialManager
            ? { 'social-manager:server': 'bun src/server/socialManager.ts' }
            : {}),
        },
      },
      null,
      2,
    )}\n`,
  };
}

/*** Include production transport only when the generated Social Manager server owns it. */
function composeDependencies(
  declared: Readonly<Record<string, string>>,
  input: Readonly<{
    runtimeDependencies: Readonly<Record<string, string>>;
    socialManager: boolean;
    trustedUwmHost: boolean;
    socialManagerDeclarative?: boolean;
    socialManagerProduction?: boolean;
  }>,
): Readonly<Record<string, string>> {
  return {
    ...declared,
    ...input.runtimeDependencies,
    ...(input.socialManager || input.trustedUwmHost
      ? {
          '@ankhorage/projects': input.socialManagerDeclarative
            ? declarativeSocialHostProjectsDependency
            : input.socialManagerProduction
              ? '^2.16.0'
              : generatedProjectsDependency,
        }
      : {}),
    ...(input.socialManagerProduction && !input.socialManagerDeclarative
      ? { '@ankhorage/api-fastify': '^0.5.1' }
      : {}),
  };
}

/*** Add Navigator-required packages to a composed package manifest without replacing any declared range. */
export function addNavigatorDependencies(
  packageSource: string,
  requirements: readonly NavigatorDependencyRequirement[],
): string {
  const packageJson = JSON.parse(packageSource) as Readonly<{
    dependencies?: Readonly<Record<string, string>>;
  }>;
  const declared = new Set(Object.keys(packageJson.dependencies ?? {}));
  const missing = requirements.filter(({ packageName }) => !declared.has(packageName));
  if (missing.length === 0) return packageSource;
  return `${JSON.stringify(
    {
      ...packageJson,
      dependencies: {
        ...Object.fromEntries(missing.map((entry) => [entry.packageName, entry.versionRange])),
        ...packageJson.dependencies,
      },
    },
    null,
    2,
  )}\n`;
}

/*** Reject a caller attempt to replace an immutable Runtime-owned manifest screen binding. */
function assertNoConflictingRuntimeBindings(
  callerBindings: NavigatorGenerationBindings,
  runtimeBindings: NavigatorGenerationBindings,
): void {
  for (const [screenId, runtimeBinding] of Object.entries(runtimeBindings.screens)) {
    const callerEntry = Object.entries(callerBindings.screens).find(([id]) => id === screenId);
    const callerBinding = callerEntry?.[1];
    if (
      callerBinding !== undefined &&
      (callerBinding.module !== runtimeBinding.module ||
        callerBinding.exportName !== runtimeBinding.exportName)
    ) {
      throw new Error(`Navigator binding conflicts with generated Runtime screen '${screenId}'.`);
    }
  }
}
