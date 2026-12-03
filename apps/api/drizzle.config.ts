import { defineConfig } from 'drizzle-kit';

// drizzle-kit reads the *compiled* schema (run `tsc -b` first; `pnpm db:generate` does this),
// because the source uses NodeNext `.js` import specifiers that drizzle-kit's loader cannot resolve.
export default defineConfig({
  dialect: 'postgresql',
  schema: './dist/database/schema/index.js',
  out: './database/migrations',
  casing: 'snake_case',
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
});
