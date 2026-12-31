import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'bun:test';

import { createSocialManagerSecurityEdgesAsync } from '../src/features/trusted-social-manager-host/adapters/createSocialManagerSecurityEdgesAsync.js';

test('persists scoped rate limits and redacted Flow audit across host composition', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'social-security-'));
  try {
    const policy = { maximum: 1, windowMilliseconds: 60_000 };
    const input = {
      actor: {
        id: 'subject-1',
        tenantId: 'tenant-1',
        projectId: 'project-1',
        environment: 'local',
      },
      capability: 'projects.social.publication.execute',
      operationId: 'run-1:step:publication',
    };
    const first = await createSocialManagerSecurityEdgesAsync(directory, policy);
    expect(await first.rateLimit.acquireAsync(input)).toBe(true);
    const restarted = await createSocialManagerSecurityEdgesAsync(directory, policy);
    expect(await restarted.rateLimit.acquireAsync(input)).toBe(false);
    expect(
      await restarted.rateLimit.acquireAsync({
        ...input,
        actor: { ...input.actor, id: 'subject-2' },
      }),
    ).toBe(true);
    await restarted.audit.writeAsync({
      actorId: 'subject-1',
      capability: input.capability,
      decision: 'denied',
      operationId: input.operationId,
      reason: 'rate_limited',
      secretRefs: [],
    });
    const audit = await readFile(join(directory, 'social-security-edges', 'audit.jsonl'), 'utf8');
    expect(audit).toContain('rate_limited');
    expect(audit).not.toContain('credential');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
