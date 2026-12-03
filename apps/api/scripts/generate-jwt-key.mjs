// Prints new Ed25519 keys as one-line environment values: AUTH_JWT_PRIVATE_KEY (access
// tokens) and TICKET_SIGNING_PRIVATE_KEY (ticket QR codes). Use separate keys for each.
// Usage: pnpm auth:keygen  → paste the lines into your environment (never commit them).
//
// Rotating the ticket key: move the old key's public half (printed as a comment) into
// TICKET_VERIFY_PUBLIC_KEYS so tickets already issued keep verifying, then replace
// TICKET_SIGNING_PRIVATE_KEY.
import { generateKeyPairSync } from 'node:crypto';

function oneLine(pem) {
  return pem.toString().trim().replaceAll('\n', '\\n');
}

const jwt = generateKeyPairSync('ed25519');
console.log(
  `AUTH_JWT_PRIVATE_KEY="${oneLine(jwt.privateKey.export({ type: 'pkcs8', format: 'pem' }))}"`,
);

const ticket = generateKeyPairSync('ed25519');
console.log(
  `TICKET_SIGNING_PRIVATE_KEY="${oneLine(ticket.privateKey.export({ type: 'pkcs8', format: 'pem' }))}"`,
);
console.log(
  `# Ticket public key (for TICKET_VERIFY_PUBLIC_KEYS after a future rotation, and door scanners):`,
);
console.log(`# ${oneLine(ticket.publicKey.export({ type: 'spki', format: 'pem' }))}`);
