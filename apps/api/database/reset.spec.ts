import { describe, expect, it } from 'vitest';
import { describeDatabase, resetRefusal } from './reset.js';

describe('db:reset guard', () => {
  it('refuses without --yes', () => {
    expect(resetRefusal({ argv: [], nodeEnv: 'development' })).toMatch(/--yes/);
    expect(resetRefusal({ argv: ['--force'], nodeEnv: undefined })).toMatch(/--yes/);
  });

  it('refuses in production even with --yes', () => {
    expect(resetRefusal({ argv: ['--yes'], nodeEnv: 'production' })).toMatch(/production/);
  });

  it('allows an explicit reset outside production', () => {
    expect(resetRefusal({ argv: ['--yes'], nodeEnv: 'development' })).toBeNull();
    expect(resetRefusal({ argv: ['--yes'], nodeEnv: 'test' })).toBeNull();
  });

  it('names the database without credentials', () => {
    expect(describeDatabase('postgres://theatre:secret@localhost:5433/theatre_buddy_catalog')).toBe(
      'theatre_buddy_catalog on localhost:5433',
    );
  });
});
