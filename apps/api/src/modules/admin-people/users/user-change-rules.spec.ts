import { describe, expect, it } from 'vitest';
import { userChangeViolation, type UserState } from './user-change-rules.js';

const admin = (id: string, status: UserState['status'] = 'ACTIVE'): UserState => ({
  id,
  role: 'PLATFORM_ADMIN',
  status,
});

describe('userChangeViolation', () => {
  it('stops admins demoting or suspending themselves', () => {
    for (const change of [
      { role: 'CUSTOMER' as const },
      { role: 'STAFF' as const },
      { status: 'SUSPENDED' as const },
    ]) {
      expect(
        userChangeViolation({ actorId: 'a', target: admin('a'), change, activeAdminCount: 5 }),
      ).toBe('CANNOT_CHANGE_OWN_ACCOUNT');
    }
  });

  it('allows no-op changes to oneself', () => {
    expect(
      userChangeViolation({
        actorId: 'a',
        target: admin('a'),
        change: { role: 'PLATFORM_ADMIN', status: 'ACTIVE' },
        activeAdminCount: 1,
      }),
    ).toBeNull();
  });

  it('protects the last active platform admin', () => {
    expect(
      userChangeViolation({
        actorId: 'x',
        target: admin('a'),
        change: { status: 'SUSPENDED' },
        activeAdminCount: 1,
      }),
    ).toBe('LAST_PLATFORM_ADMIN');
    expect(
      userChangeViolation({
        actorId: 'x',
        target: admin('a'),
        change: { role: 'STAFF' },
        activeAdminCount: 1,
      }),
    ).toBe('LAST_PLATFORM_ADMIN');
  });

  it('allows demoting an admin while another active admin remains', () => {
    expect(
      userChangeViolation({
        actorId: 'b',
        target: admin('a'),
        change: { role: 'CUSTOMER' },
        activeAdminCount: 2,
      }),
    ).toBeNull();
  });

  it('does not count suspended admins as the last admin', () => {
    // Demoting an already-suspended admin removes no active admin.
    expect(
      userChangeViolation({
        actorId: 'b',
        target: admin('a', 'SUSPENDED'),
        change: { role: 'CUSTOMER' },
        activeAdminCount: 1,
      }),
    ).toBeNull();
  });

  it('allows any change to customers and staff', () => {
    expect(
      userChangeViolation({
        actorId: 'b',
        target: { id: 'c', role: 'CUSTOMER', status: 'ACTIVE' },
        change: { role: 'PLATFORM_ADMIN' },
        activeAdminCount: 1,
      }),
    ).toBeNull();
    expect(
      userChangeViolation({
        actorId: 'b',
        target: { id: 'c', role: 'STAFF', status: 'ACTIVE' },
        change: { status: 'SUSPENDED' },
        activeAdminCount: 1,
      }),
    ).toBeNull();
  });
});
