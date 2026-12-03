// Prints a new Ed25519 signing key as a one-line AUTH_JWT_PRIVATE_KEY value.
// Usage: pnpm auth:keygen  → paste the line into your environment (never commit it).
import { generateKeyPairSync } from 'node:crypto';

const pem = generateKeyPairSync('ed25519')
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString();
console.log(`AUTH_JWT_PRIVATE_KEY="${pem.trim().replaceAll('\n', '\\n')}"`);
