-- The time a show occupies its hall: from start until 15 minutes after it ends (cleaning
-- and trailers). `timestamptz + interval` is only STABLE in general because day/month
-- intervals depend on the session time zone; a fixed minute interval does not, so this
-- function is genuinely IMMUTABLE and may be used in an index/constraint.
CREATE FUNCTION show_hall_occupancy(starts_at timestamptz, ends_at timestamptz)
RETURNS tstzrange
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT tstzrange(starts_at, ends_at + interval '15 minutes')
$$;
--> statement-breakpoint

-- No two live shows may overlap in the same hall (docs/03 §5). Enforced by the database,
-- so concurrent schedulers cannot double-book a hall. Cancelled shows free the slot.
ALTER TABLE shows ADD CONSTRAINT shows_no_overlap
  EXCLUDE USING gist (
    hall_id WITH =,
    show_hall_occupancy(starts_at, ends_at) WITH &&
  ) WHERE (status <> 'CANCELLED');
--> statement-breakpoint

CREATE TRIGGER cities_set_updated_at BEFORE UPDATE ON cities
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER venues_set_updated_at BEFORE UPDATE ON venues
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER halls_set_updated_at BEFORE UPDATE ON halls
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER seat_categories_set_updated_at BEFORE UPDATE ON seat_categories
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER events_set_updated_at BEFORE UPDATE ON events
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER shows_set_updated_at BEFORE UPDATE ON shows
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER venue_staff_roles_set_updated_at BEFORE UPDATE ON venue_staff_roles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
