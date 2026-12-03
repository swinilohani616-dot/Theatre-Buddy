import { hash, verify } from '@node-rs/argon2';
import { Injectable } from '@nestjs/common';

/**
 * argon2id parameters (docs/08 §1): 64 MiB memory, 3 iterations, 1 lane.
 * Roughly 50–100 ms per hash on a modern server: slow for attackers, fine for logins.
 */
/** `Algorithm.Argon2id` from @node-rs/argon2: an ambient const enum, so it cannot be imported under isolatedModules. */
const ARGON2ID = 2;

const OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
} as const;

@Injectable()
export class PasswordService {
  /**
   * A real hash of a random value, computed once. Verifying against it when the email is
   * unknown makes "no such user" take as long as "wrong password", so response timing
   * does not reveal which emails have accounts.
   */
  private readonly dummyHash = hash(crypto.randomUUID(), OPTIONS);

  hash(password: string): Promise<string> {
    return hash(password, OPTIONS);
  }

  /** Never throws for a malformed stored hash; it simply does not match. */
  async verify(storedHash: string | null, password: string): Promise<boolean> {
    if (!storedHash) {
      await verify(await this.dummyHash, password).catch(() => false);
      return false;
    }
    try {
      return await verify(storedHash, password);
    } catch {
      return false;
    }
  }
}
