import { describe, expect, test } from 'bun:test';

import {
  addNavigatorDependencies,
  composeGeneratedRuntimeMaterialization,
} from '../src/features/projects/composition/composeGeneratedRuntimeMaterialization.js';

describe('composeGeneratedRuntimeMaterialization', () => {
  test('retains caller-owned Navigator bindings alongside Runtime-owned screen bindings', () => {
    const result = composeGeneratedRuntimeMaterialization({
      callerBindings: {
        guards: {},
        brandingMediaResolver: { module: '@/branding', exportName: 'resolveBrandingMedia' },
        screens: {
          external: { module: '@/features/external/Screen', exportName: 'ExternalScreen' },
        },
        themeRoleResolver: { module: '@/theme', exportName: 'resolveThemeRole' },
      },
      packageSource: '{"dependencies":{}}',
      runtimeBindings: {
        guards: {},
        screens: {
          home: { module: '@/generated/runtimeManifestScreens', exportName: 'ManifestScreen0' },
        },
      },
      runtimeDependencies: {},
      socialManager: false,
      trustedUwmHost: false,
    });

    expect(result.navigatorBindings.screens).toEqual({
      external: { module: '@/features/external/Screen', exportName: 'ExternalScreen' },
      home: { module: '@/generated/runtimeManifestScreens', exportName: 'ManifestScreen0' },
    });
    expect(result.navigatorBindings.themeRoleResolver).toEqual({
      module: '@/theme',
      exportName: 'resolveThemeRole',
    });
    expect(result.navigatorBindings.brandingMediaResolver).toEqual({
      module: '@/branding',
      exportName: 'resolveBrandingMedia',
    });
  });

  test('emits current development tooling and preserves declared manifest options', () => {
    const result = composeGeneratedRuntimeMaterialization({
      callerBindings: { guards: {}, screens: {} },
      packageSource: JSON.stringify({
        main: 'expo-router/entry',
        dependencies: { expo: '~58.0.0' },
        devDependencies: { '@ankhorage/devtools': '^3.0.0', vitest: '^4.0.0' },
        scripts: { start: 'expo start' },
      }),
      runtimeBindings: { guards: {}, screens: {} },
      runtimeDependencies: {},
      socialManager: false,
      trustedUwmHost: false,
    });

    expect(JSON.parse(result.packageSource)).toMatchObject({
      main: 'expo-router/entry',
      dependencies: { expo: '~58.0.0' },
      devDependencies: {
        '@ankhorage/ankh': expect.stringMatching(/^\^0\.\d+\.\d+$/u),
        '@ankhorage/devtools': expect.stringMatching(/^\^4\.\d+\.\d+$/u),
        typescript: expect.stringMatching(/^~6\.\d+\.\d+$/u),
        vitest: '^4.0.0',
      },
      scripts: { start: 'expo start', 'devtools:sync': 'ankh devtools sync .' },
    });
  });

  test('pins Social Manager materializations to the release that owns their calendar projection', () => {
    const result = composeGeneratedRuntimeMaterialization({
      callerBindings: { guards: {}, screens: {} },
      packageSource: '{"dependencies":{}}',
      runtimeBindings: { guards: {}, screens: {} },
      runtimeDependencies: {},
      socialManager: true,
      trustedUwmHost: false,
    });

    expect(
      (JSON.parse(result.packageSource) as { dependencies: Record<string, string> }).dependencies[
        '@ankhorage/projects'
      ],
    ).toMatch(/^\^2\.\d+\.\d+$/u);
  });
});

describe('addNavigatorDependencies', () => {
  const requirements = [
    { kind: 'dependency', packageName: '@ankhorage/navigator', versionRange: '^1.0.0' },
    { kind: 'peerDependency', packageName: 'expo-router', versionRange: '^2.0.0' },
  ] as const;

  test('adds missing Navigator requirements and keeps every declared range', () => {
    const result = addNavigatorDependencies(
      '{"name":"app","dependencies":{"expo-router":"~9.0.0"}}',
      requirements,
    );

    expect(JSON.parse(result)).toEqual({
      name: 'app',
      dependencies: { '@ankhorage/navigator': '^1.0.0', 'expo-router': '~9.0.0' },
    });
  });

  test('leaves the manifest untouched when nothing is missing', () => {
    const source = '{"dependencies":{"@ankhorage/navigator":"^5.0.0","expo-router":"~9.0.0"}}';

    expect(addNavigatorDependencies(source, requirements)).toBe(source);
  });
});
