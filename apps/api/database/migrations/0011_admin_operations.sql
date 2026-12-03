CREATE TYPE "public"."seat_block_reason" AS ENUM('HOUSE_SEAT', 'BROKEN', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."show_cancellation_status" AS ENUM('IN_PROGRESS', 'DONE');--> statement-breakpoint
CREATE SEQUENCE "public"."fake_provider_event_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE SEQUENCE "public"."fake_provider_refund_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "fake_provider_payments" (
	"provider_payment_id" text PRIMARY KEY NOT NULL,
	"idempotency_key" text NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fake_provider_payments_idempotencyKey_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "fake_provider_refunds" (
	"provider_refund_id" text PRIMARY KEY NOT NULL,
	"idempotency_key" text NOT NULL,
	"provider_payment_id" text NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fake_provider_refunds_idempotencyKey_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "show_cancellations" (
	"show_id" uuid PRIMARY KEY NOT NULL,
	"reason" varchar(300) NOT NULL,
	"notify_customers" boolean NOT NULL,
	"requested_by" uuid,
	"status" "show_cancellation_status" DEFAULT 'IN_PROGRESS' NOT NULL,
	"bookings_processed" integer DEFAULT 0 NOT NULL,
	"holds_released" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_run_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	CONSTRAINT "show_cancellations_completed_consistency" CHECK (("show_cancellations"."status" = 'DONE') = ("show_cancellations"."completed_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "show_seat_blocks" (
	"show_id" uuid NOT NULL,
	"seat_id" uuid NOT NULL,
	"reason" "seat_block_reason" NOT NULL,
	"note" varchar(200),
	"blocked_by" uuid,
	"blocked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "show_seat_blocks_show_id_seat_id_pk" PRIMARY KEY("show_id","seat_id")
);
--> statement-breakpoint
ALTER TABLE "fake_provider_refunds" ADD CONSTRAINT "fake_provider_refunds_provider_payment_id_fake_provider_payments_provider_payment_id_fk" FOREIGN KEY ("provider_payment_id") REFERENCES "public"."fake_provider_payments"("provider_payment_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_cancellations" ADD CONSTRAINT "show_cancellations_show_id_shows_id_fk" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_cancellations" ADD CONSTRAINT "show_cancellations_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_seat_blocks" ADD CONSTRAINT "show_seat_blocks_blocked_by_users_id_fk" FOREIGN KEY ("blocked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_seat_blocks" ADD CONSTRAINT "show_seat_blocks_show_seat_fk" FOREIGN KEY ("show_id","seat_id") REFERENCES "public"."show_seats"("show_id","seat_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fake_provider_refunds_payment_idx" ON "fake_provider_refunds" USING btree ("provider_payment_id");--> statement-breakpoint
CREATE INDEX "show_cancellations_in_progress_idx" ON "show_cancellations" USING btree ("requested_at") WHERE "show_cancellations"."status" = 'IN_PROGRESS';--> statement-breakpoint

-- Phase 8B (hand-written): the invariant checker (docs/07 §10) gains the seat-blocking and
-- show-cancellation rules. Same function as 0010 plus two checks; still one statement.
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

  UNION ALL
  -- Phase 8B: a block record (reason, who, when) exists only while its seat is BLOCKED. A seat
  -- may be BLOCKED without one (blocked by data fixes or before Phase 8B): no reason recorded.
  SELECT 'BLOCK_RECORD_FOR_UNBLOCKED_SEAT', b.show_id, b.seat_id,
         format('seat is %s', ss.status)
  FROM show_seat_blocks b
  JOIN show_seats ss ON ss.show_id = b.show_id AND ss.seat_id = b.seat_id
  WHERE ss.status <> 'BLOCKED'

  UNION ALL
  -- Phase 8B: once a show's cancellation has finished, nothing on it is held or sold.
  SELECT 'FINISHED_CANCELLATION_LEFT_BOOKING', b.show_id, b.id,
         format('booking %s is still %s', b.booking_ref, b.status)
  FROM bookings b
  JOIN show_cancellations c ON c.show_id = b.show_id AND c.status = 'DONE'
  WHERE b.status = 'CONFIRMED'
$$;
