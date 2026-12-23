CREATE TABLE school_templates (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  school TEXT NOT NULL,
  owner_hash TEXT NOT NULL,
  creator TEXT NOT NULL,
  name TEXT NOT NULL COLLATE BINARY CHECK (length(name) BETWEEN 1 AND 30),
  width_units INTEGER NOT NULL CHECK (width_units BETWEEN 1 AND 2770000),
  height_units INTEGER NOT NULL CHECK (height_units BETWEEN 1 AND 2770000),
  gap_units INTEGER NOT NULL CHECK (gap_units BETWEEN 0 AND 2770000),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK (width_units <= 1900000 OR height_units <= 1900000),
  UNIQUE (school, name)
) STRICT;
--> statement-breakpoint
CREATE INDEX school_templates_list ON school_templates (school, seq DESC);
