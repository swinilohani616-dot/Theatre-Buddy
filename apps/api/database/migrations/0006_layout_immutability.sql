-- Published (and later archived) layouts are frozen: tickets refer to their seats, so seat
-- geometry must never change underneath them (docs/03 §4). Edits create a new DRAFT version.
CREATE FUNCTION assert_layout_is_draft() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  target_layout uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.layout_id ELSE NEW.layout_id END;
  current_status layout_status;
BEGIN
  SELECT status INTO current_status FROM hall_layouts WHERE id = target_layout;
  IF current_status IS NOT NULL AND current_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Layout % is % and cannot be changed', target_layout, current_status
      USING ERRCODE = 'object_not_in_prerequisite_state';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER seats_layout_frozen BEFORE INSERT OR UPDATE OR DELETE ON seats
  FOR EACH ROW EXECUTE FUNCTION assert_layout_is_draft();
--> statement-breakpoint
CREATE TRIGGER layout_rows_layout_frozen BEFORE INSERT OR UPDATE OR DELETE ON layout_rows
  FOR EACH ROW EXECUTE FUNCTION assert_layout_is_draft();
--> statement-breakpoint
CREATE TRIGGER layout_sections_layout_frozen BEFORE INSERT OR UPDATE OR DELETE ON layout_sections
  FOR EACH ROW EXECUTE FUNCTION assert_layout_is_draft();
--> statement-breakpoint
CREATE TRIGGER layout_elements_layout_frozen BEFORE INSERT OR UPDATE OR DELETE ON layout_elements
  FOR EACH ROW EXECUTE FUNCTION assert_layout_is_draft();
--> statement-breakpoint
CREATE TRIGGER screens_layout_frozen BEFORE INSERT OR UPDATE OR DELETE ON screens
  FOR EACH ROW EXECUTE FUNCTION assert_layout_is_draft();
--> statement-breakpoint

-- A layout's geometry columns are frozen too once published; only status may move on.
CREATE FUNCTION assert_layout_geometry_unchanged() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'DRAFT' AND (
       NEW.spec IS DISTINCT FROM OLD.spec OR NEW.geometry_hash IS DISTINCT FROM OLD.geometry_hash OR
       NEW.width_m IS DISTINCT FROM OLD.width_m OR NEW.depth_m IS DISTINCT FROM OLD.depth_m OR
       NEW.height_m IS DISTINCT FROM OLD.height_m OR NEW.hall_id IS DISTINCT FROM OLD.hall_id OR
       NEW.status = 'DRAFT') THEN
    RAISE EXCEPTION 'Layout % is % and cannot be changed', OLD.id, OLD.status
      USING ERRCODE = 'object_not_in_prerequisite_state';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER hall_layouts_geometry_frozen BEFORE UPDATE ON hall_layouts
  FOR EACH ROW EXECUTE FUNCTION assert_layout_geometry_unchanged();
--> statement-breakpoint
CREATE TRIGGER hall_layouts_set_updated_at BEFORE UPDATE ON hall_layouts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

-- Seat rows of popular shows are updated constantly (holds); leave room for HOT updates.
ALTER TABLE show_seats SET (fillfactor = 80);
