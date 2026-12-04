import { describe, expect, test } from 'bun:test';

import { composeGeneratedRuntimeMaterialization } from '../src/features/projects/composition/composeGeneratedRuntimeMaterialization.js';

describe('composeGeneratedRuntimeMaterialization', () => {
  test('retains caller-owned screen bindings alongside Runtime-owned bindings', () => {
    const result = composeGeneratedRuntimeMaterialization({
      callerBindings: {
        guards: {},
        screens: {
          external: { module: '@/features/external/Screen', exportName: 'ExternalScreen' },
        },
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
  });
});
