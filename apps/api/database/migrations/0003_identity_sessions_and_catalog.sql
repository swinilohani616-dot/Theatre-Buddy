CREATE TYPE "public"."event_status" AS ENUM('DRAFT', 'PUBLISHED', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."event_type" AS ENUM('MOVIE', 'PLAY', 'CONCERT', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."hall_status" AS ENUM('ACTIVE', 'INACTIVE');--> statement-breakpoint
CREATE TYPE "public"."show_format" AS ENUM('2D', '3D', 'IMAX', '4DX');--> statement-breakpoint
CREATE TYPE "public"."show_status" AS ENUM('SCHEDULED', 'ON_SALE', 'SALES_CLOSED', 'CANCELLED', 'COMPLETED');--> statement-breakpoint
CREATE TYPE "public"."venue_amenity" AS ENUM('RECLINERS', 'DOLBY_ATMOS', 'IMAX', 'WHEELCHAIR_ACCESS', 'HEARING_LOOP', 'PARKING', 'FOOD_COURT');--> statement-breakpoint
CREATE TYPE "public"."venue_status" AS ENUM('DRAFT', 'ACTIVE', 'INACTIVE');--> statement-breakpoint
CREATE TYPE "public"."venue_type" AS ENUM('CINEMA', 'THEATRE', 'AUDITORIUM', 'CONCERT_HALL', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."staff_role" AS ENUM('VENUE_MANAGER', 'BOX_OFFICE', 'SCANNER');--> statement-breakpoint
CREATE TABLE "cities" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"slug" varchar(120) NOT NULL,
	"name" varchar(100) NOT NULL,
	"region" varchar(100) NOT NULL,
	"country_code" char(2) NOT NULL,
	"timezone" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cities_slug_unique" UNIQUE("slug"),
	CONSTRAINT "cities_country_region_name_unique" UNIQUE("country_code","region","name")
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"event_type" "event_type" DEFAULT 'MOVIE' NOT NULL,
	"title" varchar(200) NOT NULL,
	"slug" varchar(160) NOT NULL,
	"synopsis" text NOT NULL,
	"duration_minutes" smallint NOT NULL,
	"language" varchar(40) NOT NULL,
	"certification" varchar(10),
	"genres" text[] DEFAULT '{}' NOT NULL,
	"poster_url" varchar(500),
	"release_date" date,
	"status" "event_status" DEFAULT 'DRAFT' NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
          setweight(to_tsvector('simple', coalesce(synopsis, '')), 'D')) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_slug_unique" UNIQUE("slug"),
	CONSTRAINT "events_duration_range" CHECK ("events"."duration_minutes" BETWEEN 1 AND 600)
);
--> statement-breakpoint
CREATE TABLE "halls" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"venue_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"formats" "show_format"[] DEFAULT '{2D}' NOT NULL,
	"status" "hall_status" DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "halls_venue_name_unique" UNIQUE("venue_id","name"),
	CONSTRAINT "halls_formats_not_empty" CHECK (cardinality("halls"."formats") > 0)
);
--> statement-breakpoint
CREATE TABLE "seat_categories" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"venue_id" uuid NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(60) NOT NULL,
	"color_hex" char(7) NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seat_categories_venue_code_unique" UNIQUE("venue_id","code"),
	CONSTRAINT "seat_categories_color_hex" CHECK ("seat_categories"."color_hex" ~ '^#[0-9a-fA-F]{6}$')
);
--> statement-breakpoint
CREATE TABLE "show_category_prices" (
	"show_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"price_minor" bigint NOT NULL,
	"currency" char(3) NOT NULL,
	CONSTRAINT "show_category_prices_show_id_category_id_pk" PRIMARY KEY("show_id","category_id"),
	CONSTRAINT "show_category_prices_non_negative" CHECK ("show_category_prices"."price_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "shows" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"event_id" uuid NOT NULL,
	"hall_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"format" "show_format" NOT NULL,
	"status" "show_status" DEFAULT 'SCHEDULED' NOT NULL,
	"availability_version" bigint DEFAULT 0 NOT NULL,
	"hold_ttl_seconds" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shows_ends_after_start" CHECK ("shows"."ends_at" > "shows"."starts_at"),
	CONSTRAINT "shows_hold_ttl_range" CHECK ("shows"."hold_ttl_seconds" BETWEEN 120 AND 1800)
);
--> statement-breakpoint
CREATE TABLE "venues" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"city_id" uuid NOT NULL,
	"name" varchar(150) NOT NULL,
	"slug" varchar(160) NOT NULL,
	"venue_type" "venue_type" DEFAULT 'CINEMA' NOT NULL,
	"address_line1" varchar(200) NOT NULL,
	"address_line2" varchar(200),
	"postal_code" varchar(20) NOT NULL,
	"latitude" double precision,
	"longitude" double precision,
	"timezone" text NOT NULL,
	"currency" char(3) NOT NULL,
	"tax_rate_bps" integer DEFAULT 0 NOT NULL,
	"convenience_fee_minor" bigint DEFAULT 0 NOT NULL,
	"hold_ttl_seconds" integer DEFAULT 480 NOT NULL,
	"amenities" "venue_amenity"[] DEFAULT '{}' NOT NULL,
	"image_url" varchar(500),
	"description" text,
	"status" "venue_status" DEFAULT 'DRAFT' NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('simple', coalesce(name, '')), 'A') ||
          setweight(to_tsvector('simple', coalesce(address_line1, '') || ' ' || coalesce(address_line2, '') || ' ' || coalesce(postal_code, '')), 'C')) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "venues_slug_unique" UNIQUE("slug"),
	CONSTRAINT "venues_tax_rate_range" CHECK ("venues"."tax_rate_bps" BETWEEN 0 AND 10000),
	CONSTRAINT "venues_fee_non_negative" CHECK ("venues"."convenience_fee_minor" >= 0),
	CONSTRAINT "venues_hold_ttl_range" CHECK ("venues"."hold_ttl_seconds" BETWEEN 120 AND 1800),
	CONSTRAINT "venues_latitude_range" CHECK ("venues"."latitude" BETWEEN -90 AND 90),
	CONSTRAINT "venues_longitude_range" CHECK ("venues"."longitude" BETWEEN -180 AND 180),
	CONSTRAINT "venues_currency_format" CHECK ("venues"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
CREATE TABLE "refresh_sessions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"family_id" uuid NOT NULL,
	"token_hash" char(64) NOT NULL,
	"user_agent" varchar(300),
	"ip" "inet",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"rotated_at" timestamp with time zone,
	"replaced_by_id" uuid,
	"revoked_at" timestamp with time zone,
	"revoke_reason" varchar(30),
	CONSTRAINT "refresh_sessions_tokenHash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "venue_staff_roles" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"role" "staff_role" NOT NULL,
	"granted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "venue_staff_roles_unique" UNIQUE("user_id","venue_id","role")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "failed_login_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "locked_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "halls" ADD CONSTRAINT "halls_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seat_categories" ADD CONSTRAINT "seat_categories_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_category_prices" ADD CONSTRAINT "show_category_prices_show_id_shows_id_fk" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_category_prices" ADD CONSTRAINT "show_category_prices_category_id_seat_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."seat_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shows" ADD CONSTRAINT "shows_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shows" ADD CONSTRAINT "shows_hall_id_halls_id_fk" FOREIGN KEY ("hall_id") REFERENCES "public"."halls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venues" ADD CONSTRAINT "venues_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_sessions" ADD CONSTRAINT "refresh_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_sessions" ADD CONSTRAINT "refresh_sessions_replaced_by_id_refresh_sessions_id_fk" FOREIGN KEY ("replaced_by_id") REFERENCES "public"."refresh_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venue_staff_roles" ADD CONSTRAINT "venue_staff_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venue_staff_roles" ADD CONSTRAINT "venue_staff_roles_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "venue_staff_roles" ADD CONSTRAINT "venue_staff_roles_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_status_idx" ON "events" USING btree ("status");--> statement-breakpoint
CREATE INDEX "events_genres_idx" ON "events" USING gin ("genres");--> statement-breakpoint
CREATE INDEX "events_search_idx" ON "events" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "events_title_trgm_idx" ON "events" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "shows_hall_start_idx" ON "shows" USING btree ("hall_id","starts_at");--> statement-breakpoint
CREATE INDEX "shows_event_start_on_sale_idx" ON "shows" USING btree ("event_id","starts_at") WHERE "shows"."status" = 'ON_SALE';--> statement-breakpoint
CREATE INDEX "venues_city_status_idx" ON "venues" USING btree ("city_id","status");--> statement-breakpoint
CREATE INDEX "venues_search_idx" ON "venues" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "venues_name_trgm_idx" ON "venues" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "venues_amenities_idx" ON "venues" USING gin ("amenities");--> statement-breakpoint
CREATE INDEX "refresh_sessions_user_idx" ON "refresh_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "refresh_sessions_family_idx" ON "refresh_sessions" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "venue_staff_roles_venue_idx" ON "venue_staff_roles" USING btree ("venue_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_failed_login_count_non_negative" CHECK ("users"."failed_login_count" >= 0);