// Vercel Function: the Theatre Buddy API (apps/api) behind /api and /health.
// The build command compiles apps/api first; see apps/api/src/serverless.ts.
export { handle as default } from '../apps/api/dist/src/serverless.js';
