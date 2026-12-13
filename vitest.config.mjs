import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.test.{mjs,ts}'],
    environment: 'node',
    testTimeout: 30000,
    env: { APOTEK_MACHINE_ID: 'test-machine-1', LOG_LEVEL: 'error', TZ: 'Asia/Jakarta' },
    pool: 'forks',
  },
});
