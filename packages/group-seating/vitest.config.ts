import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { conditions: ['@theatre-buddy/source'] },
  test: { include: ['src/**/*.test.ts'] },
});
