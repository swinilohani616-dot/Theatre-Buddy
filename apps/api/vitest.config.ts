import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Nest's dependency injection relies on `emitDecoratorMetadata`, which Vitest's default
// esbuild transform does not support. SWC emits the same metadata as `tsc`.
const swcPlugin = swc.vite({
  jsc: {
    target: 'es2023',
    parser: { syntax: 'typescript', decorators: true },
    transform: { legacyDecorator: true, decoratorMetadata: true },
  },
});

export default defineConfig({
  plugins: [swcPlugin],
  resolve: { conditions: ['@theatre-buddy/source'] },
  test: {
    projects: [
      // Since Vitest 5, inline projects inherit the plugins and resolve options above.
      {
        test: {
          name: 'unit',
          include: ['src/**/*.spec.ts', 'database/**/*.spec.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'integration',
          include: ['test/**/*.int.test.ts'],
          environment: 'node',
          // Each test file creates and drops its own database, so files can run in parallel,
          // but tests inside a file share that database and run sequentially.
          testTimeout: 30_000,
          hookTimeout: 60_000,
          // Each file holds up to ~15 connections (API pool, LISTEN, worker, clients); four files
          // at a time stay well under PostgreSQL's default max_connections (100), which the
          // development server shares with other databases.
          maxWorkers: 4,
        },
      },
    ],
  },
});
