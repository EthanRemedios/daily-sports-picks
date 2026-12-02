import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/content/**/*.test.ts'],
    environment: 'node',
    // The content tests build months of questions from the real stat lines. That is
    // steady processor work with no waiting in it, and how long it takes depends on
    // what else the machine is doing, so the limit is generous.
    testTimeout: 60_000,
  },
});
