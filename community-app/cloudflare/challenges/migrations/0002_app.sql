-- IFC Challenges, migration 0002: what the first working app needs on top of schema.sql.
-- NOT RUN anywhere yet. Running it on ifc-challenges-dev waits for Joey's yes.
-- Adds module switches (everything starts OFF), Crew Up listings, and a few columns.

CREATE TABLE modules (
  key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TEXT
);

-- A challenge can switch a module off for itself even when it is on site-wide.
CREATE TABLE challenge_modules (
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  key TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  PRIMARY KEY (challenge_id, key)
);

-- Crew Up "List yourself": one listing per member per challenge.
CREATE TABLE crew_listings (
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  user_id TEXT NOT NULL REFERENCES members(user_id),
  role TEXT NOT NULL,
  also TEXT,
  location TEXT,
  gear TEXT,
  full_window INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (challenge_id, user_id)
);

ALTER TABLE teams ADD COLUMN location TEXT;
ALTER TABLE teams ADD COLUMN gear TEXT;
ALTER TABLE entries ADD COLUMN fields_json TEXT;      -- timecodes, page numbers, role, credits
ALTER TABLE entries ADD COLUMN updated_at TEXT;
ALTER TABLE uploads ADD COLUMN status TEXT NOT NULL DEFAULT 'pending';   -- pending, done
ALTER TABLE uploads ADD COLUMN r2_upload_id TEXT;     -- R2 multipart upload id while uploading

CREATE INDEX entries_by_challenge ON entries(challenge_id);
CREATE INDEX votes_by_entry ON votes(entry_id);

INSERT INTO modules (key, enabled) VALUES
  ('signup',0),('crew_up',0),('teams',0),('submissions',0),('file_uploads',0),
  ('prompt_reveal',0),('screening',0),('judging',0),('written_feedback',0),
  ('audience_award',0),('awards',0),('archive',0),('casting_pool',0),
  ('craft_material',0),('calendar',0),('theater_player',0),('live_chat',0),('fees',0);
