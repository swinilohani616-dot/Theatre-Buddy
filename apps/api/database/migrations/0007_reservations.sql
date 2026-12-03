CREATE TYPE "public"."hold_status" AS ENUM('ACTIVE', 'CHECKOUT', 'CONVERTED', 'RELEASED', 'EXPIRED');--> statement-breakpoint
CREATE TABLE "seat_hold_items" (
	"hold_id" uuid NOT NULL,
	"show_id" uuid NOT NULL,
	"seat_id" uuid NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "seat_hold_items_hold_id_seat_id_pk" PRIMARY KEY("hold_id","seat_id")
);
--> statement-breakpoint
CREATE TABLE "seat_holds" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"show_id" uuid NOT NULL,
	"user_id" uuid,
	"guest_session_id" uuid,
	"owner_key" text GENERATED ALWAYS AS (coalesce('u:' || user_id::text, 'g:' || guest_session_id::text)) STORED NOT NULL,
	"status" "hold_status" DEFAULT 'ACTIVE' NOT NULL,
	"seat_count" smallint NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"extensions_used" smallint DEFAULT 0 NOT NULL,
	"idempotency_key" varchar(64) NOT NULL,
	"release_reason" varchar(30),
	"expiring_notice_for" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_at" timestamp with time zone,
	CONSTRAINT "seat_holds_owner_idempotency_unique" UNIQUE("owner_key","idempotency_key"),
	CONSTRAINT "seat_holds_one_owner" CHECK (num_nonnulls("seat_holds"."user_id", "seat_holds"."guest_session_id") = 1),
	CONSTRAINT "seat_holds_seat_count_range" CHECK ("seat_holds"."seat_count" BETWEEN 1 AND 10),
	CONSTRAINT "seat_holds_extensions_range" CHECK ("seat_holds"."extensions_used" BETWEEN 0 AND 5),
	CONSTRAINT "seat_holds_release_reason_valid" CHECK ("seat_holds"."release_reason" IN ('USER', 'EXPIRED', 'REPLACED', 'PAYMENT_FAILED', 'SHOW_CANCELLED')),
	CONSTRAINT "seat_holds_released_consistency" CHECK (("seat_holds"."status" IN ('RELEASED', 'EXPIRED')) = ("seat_holds"."released_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "seat_hold_items" ADD CONSTRAINT "seat_hold_items_hold_id_seat_holds_id_fk" FOREIGN KEY ("hold_id") REFERENCES "public"."seat_holds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seat_hold_items" ADD CONSTRAINT "seat_hold_items_seat_id_seats_id_fk" FOREIGN KEY ("seat_id") REFERENCES "public"."seats"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seat_holds" ADD CONSTRAINT "seat_holds_show_id_shows_id_fk" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seat_holds" ADD CONSTRAINT "seat_holds_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "seat_hold_items_show_seat_idx" ON "seat_hold_items" USING btree ("show_id","seat_id");--> statement-breakpoint
CREATE UNIQUE INDEX "one_live_hold_per_owner_per_show" ON "seat_holds" USING btree ("show_id","owner_key") WHERE "seat_holds"."status" IN ('ACTIVE', 'CHECKOUT');--> statement-breakpoint
CREATE INDEX "seat_holds_expiry_idx" ON "seat_holds" USING btree ("expires_at") WHERE "seat_holds"."status" IN ('ACTIVE', 'CHECKOUT');--> statement-breakpoint
CREATE INDEX "seat_holds_user_idx" ON "seat_holds" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "show_seats" ADD CONSTRAINT "show_seats_hold_id_seat_holds_id_fk" FOREIGN KEY ("hold_id") REFERENCES "public"."seat_holds"("id") ON DELETE no action ON UPDATE no action;