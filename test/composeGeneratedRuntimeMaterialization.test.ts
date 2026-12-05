import { describe, expect, test } from 'bun:test';

import { composeGeneratedRuntimeMaterialization } from '../src/features/projects/composition/composeGeneratedRuntimeMaterialization.js';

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

  test('pins Social Manager materializations to the release that owns their calendar projection', () => {
    const result = composeGeneratedRuntimeMaterialization({
      callerBindings: { guards: {}, screens: {} },
      packageSource: '{"dependencies":{}}',
      runtimeBindings: { guards: {}, screens: {} },
      runtimeDependencies: {},
      socialManager: true,
    });

    expect(JSON.parse(result.packageSource)).toMatchObject({
      dependencies: { '@ankhorage/projects': '^0.11.0' },
    });
  });
});
