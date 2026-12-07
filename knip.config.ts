import { createKnipConfig } from '@ankhorage/devtools/knip';

export default createKnipConfig({
  entry: ['src/index.ts', 'src/worker/index.ts'],
  ignoreFiles: ['paradox.config.ts'],
});
