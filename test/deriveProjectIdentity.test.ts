import { expect, test } from 'bun:test';
import { deriveProjectIdentity } from '../src/index.js';

test('publishes the canonical project identity derivation', () => {
  expect(deriveProjectIdentity('My First App')).toBe('my-first-app');
});

test('rejects names that derive no canonical identity', () => {
  expect(() => deriveProjectIdentity('   ')).toThrow(
    'A project name must derive a lowercase hyphenated identity.',
  );
});
