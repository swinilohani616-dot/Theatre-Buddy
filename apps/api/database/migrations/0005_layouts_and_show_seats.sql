CREATE TYPE "public"."layout_element_type" AS ENUM('PILLAR', 'WALL', 'RAILING', 'BALCONY_EDGE', 'STAIRS', 'EXIT');--> statement-breakpoint
CREATE TYPE "public"."layout_status" AS ENUM('DRAFT', 'PUBLISHED', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."screen_type" AS ENUM('FLAT', 'CURVED', 'IMAX');--> statement-breakpoint
CREATE TYPE "public"."seat_status" AS ENUM('AVAILABLE', 'HELD', 'BOOKED', 'BLOCKED');--> statement-breakpoint
CREATE TYPE "public"."seat_type" AS ENUM('STANDARD', 'RECLINER', 'WHEELCHAIR_SPACE', 'COMPANION');--> statement-breakpoint
CREATE TABLE "hall_layouts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"hall_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"status" "layout_status" DEFAULT 'DRAFT' NOT NULL,
	"width_m" double precision NOT NULL,
	"depth_m" double precision NOT NULL,
	"height_m" double precision NOT NULL,
	"spec" jsonb NOT NULL,
	"geometry_hash" char(64) NOT NULL,
	"seat_count" integer NOT NULL,
	"published_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hall_layouts_hall_version_unique" UNIQUE("hall_id","version"),
	CONSTRAINT "hall_layouts_dimensions_positive" CHECK ("hall_layouts"."width_m" > 0 AND "hall_layouts"."depth_m" > 0 AND "hall_layouts"."height_m" > 0)
);
--> statement-breakpoint
CREATE TABLE "layout_elements" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"layout_id" uuid NOT NULL,
	"element_type" "layout_element_type" NOT NULL,
	"box" jsonb NOT NULL,
	"blocks_view" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "layout_rows" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"layout_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"label" varchar(5) NOT NULL,
	"sort_order" smallint NOT NULL,
	"floor_elevation_m" double precision NOT NULL,
	"z_m" double precision NOT NULL,
	"curve_radius_m" double precision,
	CONSTRAINT "layout_rows_layout_label_unique" UNIQUE("layout_id","label")
);
--> statement-breakpoint
CREATE TABLE "layout_sections" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"layout_id" uuid NOT NULL,
	"code" varchar(20) NOT NULL,
	"name" varchar(60) NOT NULL,
	"floor_level" smallint DEFAULT 0 NOT NULL,
	"sort_order" smallint NOT NULL,
	CONSTRAINT "layout_sections_layout_code_unique" UNIQUE("layout_id","code")
);
--> statement-breakpoint
CREATE TABLE "screens" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"layout_id" uuid NOT NULL,
	"screen_type" "screen_type" DEFAULT 'FLAT' NOT NULL,
	"width_m" double precision NOT NULL,
	"height_m" double precision NOT NULL,
	"bottom_elevation_m" double precision NOT NULL,
	"curvature_radius_m" double precision,
	CONSTRAINT "screens_layoutId_unique" UNIQUE("layout_id")
);
--> statement-breakpoint
CREATE TABLE "seats" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"layout_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"seat_number" smallint NOT NULL,
	"display_label" varchar(12) NOT NULL,
	"seat_index_in_row" smallint NOT NULL,
	"segment_no" smallint NOT NULL,
	"x_m" double precision NOT NULL,
	"y_m" double precision NOT NULL,
	"z_m" double precision NOT NULL,
	"rotation_y_deg" double precision DEFAULT 0 NOT NULL,
	"width_m" double precision NOT NULL,
	"depth_m" double precision NOT NULL,
	"eye_height_m" double precision NOT NULL,
	"seat_type" "seat_type" DEFAULT 'STANDARD' NOT NULL,
	"is_sellable" boolean DEFAULT true NOT NULL,
	"view_score" smallint NOT NULL,
	"view_metrics" jsonb NOT NULL,
	CONSTRAINT "seats_layout_label_unique" UNIQUE("layout_id","display_label"),
	CONSTRAINT "seats_row_index_unique" UNIQUE("row_id","seat_index_in_row"),
	CONSTRAINT "seats_size_positive" CHECK ("seats"."width_m" > 0 AND "seats"."depth_m" > 0),
	CONSTRAINT "seats_view_score_range" CHECK ("seats"."view_score" BETWEEN 0 AND 100)
);
--> statement-breakpoint
CREATE TABLE "show_seats" (
	"show_id" uuid NOT NULL,
	"seat_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"status" "seat_status" DEFAULT 'AVAILABLE' NOT NULL,
	"hold_id" uuid,
	"held_until" timestamp with time zone,
	"booking_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "show_seats_show_id_seat_id_pk" PRIMARY KEY("show_id","seat_id"),
	CONSTRAINT "show_seats_held_consistency" CHECK (("show_seats"."status" = 'HELD') = ("show_seats"."hold_id" IS NOT NULL AND "show_seats"."held_until" IS NOT NULL)),
	CONSTRAINT "show_seats_booked_consistency" CHECK (("show_seats"."status" = 'BOOKED') = ("show_seats"."booking_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "halls" ADD COLUMN "active_layout_id" uuid;--> statement-breakpoint
ALTER TABLE "shows" ADD COLUMN "layout_id" uuid;--> statement-breakpoint
ALTER TABLE "hall_layouts" ADD CONSTRAINT "hall_layouts_hall_id_halls_id_fk" FOREIGN KEY ("hall_id") REFERENCES "public"."halls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hall_layouts" ADD CONSTRAINT "hall_layouts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "layout_elements" ADD CONSTRAINT "layout_elements_layout_id_hall_layouts_id_fk" FOREIGN KEY ("layout_id") REFERENCES "public"."hall_layouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "layout_rows" ADD CONSTRAINT "layout_rows_layout_id_hall_layouts_id_fk" FOREIGN KEY ("layout_id") REFERENCES "public"."hall_layouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "layout_rows" ADD CONSTRAINT "layout_rows_section_id_layout_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."layout_sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "layout_sections" ADD CONSTRAINT "layout_sections_layout_id_hall_layouts_id_fk" FOREIGN KEY ("layout_id") REFERENCES "public"."hall_layouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screens" ADD CONSTRAINT "screens_layout_id_hall_layouts_id_fk" FOREIGN KEY ("layout_id") REFERENCES "public"."hall_layouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seats" ADD CONSTRAINT "seats_layout_id_hall_layouts_id_fk" FOREIGN KEY ("layout_id") REFERENCES "public"."hall_layouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seats" ADD CONSTRAINT "seats_section_id_layout_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."layout_sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seats" ADD CONSTRAINT "seats_row_id_layout_rows_id_fk" FOREIGN KEY ("row_id") REFERENCES "public"."layout_rows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seats" ADD CONSTRAINT "seats_category_id_seat_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."seat_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_seats" ADD CONSTRAINT "show_seats_show_id_shows_id_fk" FOREIGN KEY ("show_id") REFERENCES "public"."shows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_seats" ADD CONSTRAINT "show_seats_seat_id_seats_id_fk" FOREIGN KEY ("seat_id") REFERENCES "public"."seats"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "show_seats" ADD CONSTRAINT "show_seats_category_id_seat_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."seat_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "seats_layout_idx" ON "seats" USING btree ("layout_id");--> statement-breakpoint
CREATE INDEX "show_seats_expiry_idx" ON "show_seats" USING btree ("held_until") WHERE "show_seats"."status" = 'HELD';--> statement-breakpoint
CREATE INDEX "show_seats_hold_idx" ON "show_seats" USING btree ("hold_id") WHERE "show_seats"."hold_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "halls" ADD CONSTRAINT "halls_active_layout_id_hall_layouts_id_fk" FOREIGN KEY ("active_layout_id") REFERENCES "public"."hall_layouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shows" ADD CONSTRAINT "shows_layout_id_hall_layouts_id_fk" FOREIGN KEY ("layout_id") REFERENCES "public"."hall_layouts"("id") ON DELETE no action ON UPDATE no action;