-- Extensions used across the schema (docs/03 §1).
CREATE EXTENSION IF NOT EXISTS citext;      -- case-insensitive emails and codes
CREATE EXTENSION IF NOT EXISTS btree_gist;  -- exclusion constraint: no overlapping shows in a hall
CREATE EXTENSION IF NOT EXISTS pgcrypto;    -- digest() for hashing in SQL where needed
CREATE EXTENSION IF NOT EXISTS pg_trgm;     -- typo-tolerant theatre/movie search
--> statement-breakpoint

-- Keeps updated_at current on every UPDATE. Attached per table with a trigger.
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- Wakes the worker's outbox relay as soon as an event is committed (docs/07 §9).
-- NOTIFY is transactional: listeners only hear it if the inserting transaction commits.
CREATE OR REPLACE FUNCTION notify_outbox() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('outbox', '');
  RETURN NULL;
END;
$$;
