-- Reservation invariants (docs/07 §10). Returns one row per violation; an empty result means
-- the seat inventory is consistent. Run by the worker every few minutes, by an admin endpoint,
-- and after every integration test file. It is a single statement, so every check sees the
-- same snapshot and the same now(): concurrent holds can never produce false alarms.
CREATE FUNCTION reservation_invariant_violations()
RETURNS TABLE (check_name text, show_id uuid, subject_id uuid, detail text)
LANGUAGE sql STABLE AS $$
  -- HELD ⇔ hold reference (also a CHECK constraint; repeated so the report is complete).
  SELECT 'HELD_STATE_INCONSISTENT', ss.show_id, ss.seat_id,
         format('status %s, hold_id %s, held_until %s', ss.status, ss.hold_id, ss.held_until)
  FROM show_seats ss
  WHERE (ss.status = 'HELD') <> (ss.hold_id IS NOT NULL AND ss.held_until IS NOT NULL)

  UNION ALL
  -- BOOKED ⇔ booking reference.
  SELECT 'BOOKED_STATE_INCONSISTENT', ss.show_id, ss.seat_id,
         format('status %s, booking_id %s', ss.status, ss.booking_id)
  FROM show_seats ss
  WHERE (ss.status = 'BOOKED') <> (ss.booking_id IS NOT NULL)

  UNION ALL
  -- A seat that is held right now belongs to a live hold of the same show, until its expiry.
  SELECT 'LIVE_SEAT_WITHOUT_LIVE_HOLD', ss.show_id, ss.seat_id,
         format('hold %s is %s for show %s, expires %s; seat held until %s',
                ss.hold_id, h.status, h.show_id, h.expires_at, ss.held_until)
  FROM show_seats ss
  LEFT JOIN seat_holds h ON h.id = ss.hold_id
  WHERE ss.status = 'HELD' AND ss.held_until > now()
    AND (h.id IS NULL OR h.status NOT IN ('ACTIVE', 'CHECKOUT') OR h.show_id <> ss.show_id
         OR (h.status = 'ACTIVE' AND h.expires_at <> ss.held_until))

  UNION ALL
  -- A released hold gave its seats back in the same transaction.
  SELECT 'RELEASED_HOLD_OWNS_SEAT', ss.show_id, ss.seat_id, format('hold %s', ss.hold_id)
  FROM show_seats ss
  JOIN seat_holds h ON h.id = ss.hold_id
  WHERE ss.status = 'HELD' AND h.status IN ('RELEASED', 'CONVERTED')

  UNION ALL
  -- A live hold owns exactly the seats it says it has, and its items list matches them.
  SELECT 'LIVE_HOLD_SEAT_COUNT_MISMATCH', h.show_id, h.id,
         format('seat_count %s, seats held %s, current items %s', h.seat_count,
                (SELECT count(*) FROM show_seats ss
                 WHERE ss.hold_id = h.id AND ss.status = 'HELD' AND ss.show_id = h.show_id),
                (SELECT count(*) FROM seat_hold_items i
                 WHERE i.hold_id = h.id AND i.removed_at IS NULL))
  FROM seat_holds h
  WHERE h.status = 'ACTIVE' AND h.expires_at > now()
    AND (h.seat_count <> (SELECT count(*) FROM show_seats ss
                          WHERE ss.hold_id = h.id AND ss.status = 'HELD'
                            AND ss.show_id = h.show_id)
         OR h.seat_count <> (SELECT count(*) FROM seat_hold_items i
                             WHERE i.hold_id = h.id AND i.removed_at IS NULL))

  UNION ALL
  -- Every current item of a live hold is held by that hold.
  SELECT 'LIVE_HOLD_ITEM_NOT_HELD', h.show_id, i.seat_id, format('hold %s', h.id)
  FROM seat_holds h
  JOIN seat_hold_items i ON i.hold_id = h.id AND i.removed_at IS NULL
  LEFT JOIN show_seats ss ON ss.show_id = h.show_id AND ss.seat_id = i.seat_id
  WHERE h.status = 'ACTIVE' AND h.expires_at > now()
    AND (ss.seat_id IS NULL OR ss.status <> 'HELD' OR ss.hold_id IS DISTINCT FROM h.id)

  UNION ALL
  -- No owner has two live holds on one show (also a partial unique index).
  SELECT 'OWNER_HAS_TWO_LIVE_HOLDS', h.show_id, NULL::uuid,
         format('owner %s has %s live holds', h.owner_key, count(*))
  FROM seat_holds h
  WHERE h.status IN ('ACTIVE', 'CHECKOUT')
  GROUP BY h.show_id, h.owner_key
  HAVING count(*) > 1
$$;
