import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Finds a file under `apps/api/database/` whether the code runs from source
 * (`database/catalog/*.ts`, in tests) or compiled (`dist/database/catalog/*.js`).
 * JSON data stays in the source tree; it is not copied into `dist`.
 */
export function databaseFile(relativePath: string, { mustExist = true } = {}): string {
  const candidates = [
    new URL(`../${relativePath}`, import.meta.url),
    new URL(`../../../database/${relativePath}`, import.meta.url),
  ].map((url) => fileURLToPath(url));
  // The source tree wins: `dist` never holds the JSON files.
  const found = candidates.find((path) => existsSync(path));
  if (found) return found;
  if (!mustExist) {
    const sourceDir = candidates.find((path) => !path.includes('/dist/')) ?? candidates[0]!;
    return sourceDir;
  }
  throw new Error(`${relativePath} not found. Looked in: ${candidates.join(', ')}`);
}

export const RESEARCH_FILE = 'catalog/bengaluru-research.json';
export const SNAPSHOT_FILE = 'seeds/bengaluru-catalog.json';

export function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(databaseFile(relativePath), 'utf8')) as unknown;
}

export function writeJson(relativePath: string, value: unknown): string {
  const path = databaseFile(relativePath, { mustExist: false });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
  return path;
}
