import type pg from 'pg';

export interface InvariantViolation {
  check: string;
  showId: string | null;
  subjectId: string | null;
  detail: string;
}

/**
 * Runs the reservation invariants (migration 0008, docs/07 §10): HELD ⇔ hold, BOOKED ⇔
 * booking, live seats belong to live holds, live holds own exactly their seats, one live hold
 * per owner per show. An empty result means the inventory is consistent. The worker runs it
 * every 5 minutes; integration tests run it after every test file.
 */
export async function findInvariantViolations(
  queryable: Pick<pg.Pool, 'query'> | Pick<pg.Client, 'query'>,
  limit = 100,
): Promise<InvariantViolation[]> {
  const { rows } = await (queryable as pg.Pool).query<{
    check_name: string;
    show_id: string | null;
    subject_id: string | null;
    detail: string;
  }>(`SELECT * FROM reservation_invariant_violations() LIMIT $1`, [limit]);
  return rows.map((r) => ({
    check: r.check_name,
    showId: r.show_id,
    subjectId: r.subject_id,
    detail: r.detail,
  }));
}
