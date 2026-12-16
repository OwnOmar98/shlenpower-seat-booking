import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: './global-setup.ts',
    // Every file runs in parallel against the two real compose workers, and several tests wait on them.
    testTimeout: 20_000,
  },
});
