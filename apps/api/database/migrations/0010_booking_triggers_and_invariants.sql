-- Phase 7b: keep updated_at current on the new mutable tables, and extend the invariant
-- checker (docs/07 §10) with the booking rules: BOOKED ⇔ a CONFIRMED booking that lists the
-- seat, ended bookings release their seats, every paid CONFIRMED booking has a SUCCEEDED
-- payment of equal amount, and only CONFIRMED bookings have valid tickets.
CREATE TRIGGER coupons_set_updated_at BEFORE UPDATE ON coupons
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER bookings_set_updated_at BEFORE UPDATE ON bookings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER booking_seats_set_updated_at BEFORE UPDATE ON booking_seats
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER coupon_redemptions_set_updated_at BEFORE UPDATE ON coupon_redemptions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER payments_set_updated_at BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER refunds_set_updated_at BEFORE UPDATE ON refunds
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

-- Same function as 0008 plus the booking checks; still one statement (one snapshot).
CREATE OR REPLACE FUNCTION reservation_invariant_violations()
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

  UNION ALL
  -- A booked seat belongs to a CONFIRMED booking of the same show that lists it as ACTIVE.
  SELECT 'BOOKED_SEAT_WITHOUT_CONFIRMED_BOOKING', ss.show_id, ss.seat_id,
         format('booking %s is %s', ss.booking_id, b.status)
  FROM show_seats ss
  LEFT JOIN bookings b ON b.id = ss.booking_id
  WHERE ss.status = 'BOOKED'
    AND (b.id IS NULL OR b.status <> 'CONFIRMED' OR b.show_id <> ss.show_id
         OR NOT EXISTS (SELECT 1 FROM booking_seats bs
                        WHERE bs.booking_id = b.id AND bs.seat_id = ss.seat_id
                          AND bs.status = 'ACTIVE'))

  UNION ALL
  -- Every ACTIVE seat of a CONFIRMED booking is BOOKED for that booking.
  SELECT 'CONFIRMED_BOOKING_SEAT_NOT_BOOKED', bs.show_id, bs.seat_id,
         format('booking %s; seat is %s for booking %s', b.id, ss.status, ss.booking_id)
  FROM booking_seats bs
  JOIN bookings b ON b.id = bs.booking_id AND b.status = 'CONFIRMED'
  LEFT JOIN show_seats ss ON ss.show_id = bs.show_id AND ss.seat_id = bs.seat_id
  WHERE bs.status = 'ACTIVE'
    AND (ss.seat_id IS NULL OR ss.status <> 'BOOKED' OR ss.booking_id IS DISTINCT FROM b.id)

  UNION ALL
  -- Only live bookings (awaiting payment or confirmed) keep ACTIVE seats.
  SELECT 'ENDED_BOOKING_KEEPS_SEAT', bs.show_id, bs.seat_id,
         format('booking %s is %s', b.id, b.status)
  FROM booking_seats bs
  JOIN bookings b ON b.id = bs.booking_id
  WHERE bs.status = 'ACTIVE' AND b.status NOT IN ('PENDING_PAYMENT', 'CONFIRMED')

  UNION ALL
  -- Every CONFIRMED booking that costs something has a SUCCEEDED payment of the same amount.
  SELECT 'CONFIRMED_BOOKING_UNPAID', b.show_id, b.id,
         format('total %s %s', b.total_minor, b.currency)
  FROM bookings b
  WHERE b.status = 'CONFIRMED' AND b.total_minor > 0
    AND NOT EXISTS (SELECT 1 FROM payments p
                    WHERE p.booking_id = b.id AND p.status = 'SUCCEEDED'
                      AND p.amount_minor = b.total_minor AND p.currency = b.currency)

  UNION ALL
  -- A ticket is valid only while its booking is CONFIRMED.
  SELECT 'VALID_TICKET_FOR_ENDED_BOOKING', t.show_id, t.id,
         format('booking %s is %s', b.id, b.status)
  FROM tickets t
  JOIN bookings b ON b.id = t.booking_id
  WHERE t.status = 'VALID' AND b.status <> 'CONFIRMED'
$$;
