/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';

const API_TARGET = process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // Resolve workspace packages (e.g. @theatre-buddy/contracts) to their TypeScript source,
    // so edits there hot-reload without a separate build step.
    conditions: ['@theatre-buddy/source', ...defaultClientConditions],
  },
  server: {
    port: 5173,
    // Same-origin requests in development: no CORS, and cookies behave as in production.
    proxy: {
      '/api': API_TARGET,
      '/health': API_TARGET,
      // Socket.IO (live seat updates): long-polling and the WebSocket upgrade.
      '/socket.io': { target: API_TARGET, ws: true },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
  },
});
