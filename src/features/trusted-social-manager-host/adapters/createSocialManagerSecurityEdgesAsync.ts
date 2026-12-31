import { createHash } from 'node:crypto';
import { constants, lstat, mkdir, open } from 'node:fs/promises';
import { join } from 'node:path';

import type { FlowRateLimitPort, FlowSecurityAuditPort } from '@ankhorage/flow';
import { createKeyedAsyncMutex } from '@ankhorage/utility/concurrency';
import { isMissingPathError, writeJsonFileAtomic } from '@ankhorage/utility/node/fs';
import { isRecord } from '@ankhorage/utility/object';

type RateDocument = Readonly<{ entries: Readonly<Record<string, readonly number[]>>; version: 1 }>;

/*** Create durable scoped rate limiting and redacted audit for one single-writer host. */
export async function createSocialManagerSecurityEdgesAsync(
  directory: string,
  policy: Readonly<{ maximum: number; windowMilliseconds: number }>,
): Promise<Readonly<{ audit: FlowSecurityAuditPort; rateLimit: FlowRateLimitPort }>> {
  const root = join(directory, 'social-security-edges');
  await mkdir(root, { recursive: true, mode: 0o700 });
  const stat = await lstat(root);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0)
    throw new Error('Social security directory must be private.');
  const mutex = createKeyedAsyncMutex<string>();
  const ratePath = join(root, 'rate-limits.json');
  const auditPath = join(root, 'audit.jsonl');
  return {
    rateLimit: createRateLimit(ratePath, policy, mutex),
    audit: createAudit(auditPath, mutex),
  };
}

/*** Persist each accepted operation in its actor and capability window. */
function createRateLimit(
  path: string,
  policy: Readonly<{ maximum: number; windowMilliseconds: number }>,
  mutex: ReturnType<typeof createKeyedAsyncMutex<string>>,
): FlowRateLimitPort {
  return {
    acquireAsync: (request) =>
      mutex.run('rate', async () => {
        const now = Date.now();
        const key = createHash('sha256')
          .update(JSON.stringify([request.actor, request.capability]))
          .digest('hex');
        const document = await readRatesAsync(path);
        const entries = Object.fromEntries(
          Object.entries(document.entries)
            .map(
              ([name, times]) =>
                [
                  name,
                  times.filter((timestamp) => now - timestamp < policy.windowMilliseconds),
                ] as const,
            )
            .filter(([, times]) => times.length > 0),
        );
        const current = Object.entries(entries).find(([name]) => name === key)?.[1] ?? [];
        if (current.length >= policy.maximum) return false;
        await writeJsonFileAtomic(path, {
          version: 1,
          entries: { ...entries, [key]: [...current, now] },
        } satisfies RateDocument);
        return true;
      }),
  };
}

/*** Append only Flow's redacted audit metadata to a private durable file. */
function createAudit(
  path: string,
  mutex: ReturnType<typeof createKeyedAsyncMutex<string>>,
): FlowSecurityAuditPort {
  return {
    writeAsync: (event) =>
      mutex.run('audit', async () => {
        const file = await open(
          path,
          constants.O_APPEND | constants.O_CREAT | constants.O_WRONLY | constants.O_NOFOLLOW,
          0o600,
        );
        try {
          const fileStat = await file.stat();
          if (!fileStat.isFile() || (fileStat.mode & 0o077) !== 0)
            throw new Error('Social audit file must be private.');
          await file.writeFile(`${JSON.stringify(event)}\n`);
          await file.sync();
        } finally {
          await file.close();
        }
      }),
  };
}

/*** Read only a versioned private rate document; malformed state fails closed. */
async function readRatesAsync(path: string): Promise<RateDocument> {
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await file.stat();
      if (!stat.isFile()) throw new Error('Social rate state must be a file.');
      const value: unknown = JSON.parse(await file.readFile('utf8'));
      if (
        !isRecord(value) ||
        value.version !== 1 ||
        !isRecord(value.entries) ||
        !Object.values(value.entries).every(
          (entry) =>
            Array.isArray(entry) && entry.every((time) => Number.isSafeInteger(time) && time >= 0),
        )
      )
        throw new Error('Social rate state is invalid.');
      return value as RateDocument;
    } finally {
      await file.close();
    }
  } catch (error) {
    if (isMissingPathError(error)) return { version: 1, entries: {} };
    throw error;
  }
}
