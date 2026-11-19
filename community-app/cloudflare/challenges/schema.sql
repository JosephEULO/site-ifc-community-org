CREATE TABLE members (
  user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  casting_pool INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT NOT NULL
);
CREATE TABLE challenges (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('film','script','actor','craft')),
  craft TEXT CHECK (craft IN ('one-shot','key-art','same-footage','score-it','sound-swap','micro-doc','trailer-cut')),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','signup','live','judging','winners','archived')),
  team_mode TEXT NOT NULL DEFAULT 'team' CHECK (team_mode IN ('solo','duo','team')),
  max_team INTEGER,
  feedback_shared INTEGER NOT NULL DEFAULT 0,
  votes_per_member INTEGER NOT NULL DEFAULT 3,
  late_grace_min INTEGER NOT NULL DEFAULT 30,
  brief_json TEXT,
  accent TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE challenge_dates (
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  position INTEGER NOT NULL,
  stage TEXT NOT NULL,
  label TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (challenge_id, position)
);
CREATE TABLE criteria (
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  weight INTEGER NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (challenge_id, key)
);
CREATE TABLE registrations (
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  user_id TEXT NOT NULL REFERENCES members(user_id),
  role TEXT NOT NULL DEFAULT 'entrant',
  joined_at TEXT NOT NULL,
  PRIMARY KEY (challenge_id, user_id)
);
CREATE TABLE teams (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  name TEXT NOT NULL,
  lead_user_id TEXT NOT NULL REFERENCES members(user_id),
  looking_for_json TEXT,
  open_to_requests INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX teams_by_challenge ON teams(challenge_id);
CREATE TABLE team_members (
  team_id TEXT NOT NULL REFERENCES teams(id),
  user_id TEXT NOT NULL REFERENCES members(user_id),
  role TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('invited','requested','accepted','declined')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (team_id, user_id)
);
CREATE INDEX team_members_by_user ON team_members(user_id);
CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  team_id TEXT REFERENCES teams(id),
  submitted_by TEXT NOT NULL REFERENCES members(user_id),
  title TEXT NOT NULL,
  logline TEXT,
  notes TEXT,
  ai_disclosure TEXT,
  attestations_json TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','late','selected','disqualified')),
  submitted_at TEXT,
  locked INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX one_entry_per_team ON entries(challenge_id, team_id) WHERE team_id IS NOT NULL;
CREATE UNIQUE INDEX one_entry_per_solo ON entries(challenge_id, submitted_by) WHERE team_id IS NULL;
CREATE TABLE uploads (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES entries(id),
  kind TEXT NOT NULL,
  storage TEXT NOT NULL CHECK (storage IN ('r2','stream')),
  object_key TEXT NOT NULL,
  filename TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  mime TEXT NOT NULL,
  private INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE judges (
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  user_id TEXT NOT NULL REFERENCES members(user_id),
  lead INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (challenge_id, user_id)
);
CREATE TABLE scorecards (
  entry_id TEXT NOT NULL REFERENCES entries(id),
  judge_user_id TEXT NOT NULL REFERENCES members(user_id),
  scores_json TEXT NOT NULL,
  total INTEGER NOT NULL,
  flags TEXT,
  private_note TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (entry_id, judge_user_id)
);
CREATE TABLE feedback (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES entries(id),
  judge_user_id TEXT NOT NULL REFERENCES members(user_id),
  body TEXT NOT NULL,
  released_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE votes (
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  voter_user_id TEXT NOT NULL REFERENCES members(user_id),
  entry_id TEXT NOT NULL REFERENCES entries(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (challenge_id, voter_user_id, entry_id)
);
CREATE TABLE awards (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  entry_id TEXT NOT NULL REFERENCES entries(id),
  name TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('gold','silver','bronze')),
  style TEXT NOT NULL DEFAULT 'classic' CHECK (style IN ('classic','crest')),
  announced_at TEXT
);
