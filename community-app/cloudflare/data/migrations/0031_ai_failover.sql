-- Free AI switcher (Joey, Dec 3, 2026: "Can we create a govenator that will automatically switch to another free ai when
-- we max the useage for a current free ai ?", and "Switch to Gemini free"). When the switch is on, the AI guides and the
-- support helper try the free AIs in the order set in Admin, and move to the next one when one says its free use is used up.
-- A used-up AI rests until its own reset time, then comes back. A paid AI is never used unless "Allow paid" is on.
--
-- Switch ai_failover starts off; a missing row also reads as off (src/modules/aiFailover.js). While it's off the site uses
-- only the provider in the AI provider card, as before. No API key is ever stored here: keys are Cloudflare secrets.

insert or ignore into community_modules (id, enabled) values ('ai_failover', 0);

-- The one settings row: the order of the free AIs, which are skipped, each one's model, and whether a paid AI may answer
-- when every free one is used up.
create table if not exists ai_failover_settings (
  id integer primary key check (id = 1),
  provider_order text not null default '["gemini","groq","workers_ai","openrouter"]',
  skipped text not null default '[]',
  allow_paid integer not null default 0 check (allow_paid in (0, 1)),
  gemini_model text not null default 'gemini-3.5-flash',
  groq_model text not null default 'openai/gpt-oss-120b',
  workers_ai_model text not null default '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  openrouter_model text not null default 'openrouter/free',
  updated_at text,
  updated_by text references profiles (id) on delete set null
);
insert or ignore into ai_failover_settings (id) values (1);

-- Each AI's state: resting until when (its free use is used up, or it failed), why, and when it last answered.
create table if not exists ai_failover_state (
  provider text primary key check (provider in ('gemini', 'groq', 'workers_ai', 'openrouter', 'anthropic', 'openai')),
  resting_until text,
  reason text check (reason is null or reason in ('limit', 'trouble', 'key')),
  last_used_at text,
  last_failed_at text
);

-- What happened: each switch and each answer after a switch, for Admin. Kept to the newest 200 lines.
create table if not exists ai_failover_log (
  id integer primary key autoincrement,
  at text not null,
  provider text not null,
  event text not null check (event in ('answered', 'limit', 'trouble', 'key', 'none_left')),
  feature text not null default '' check (length(feature) <= 20),
  detail text not null default '' check (length(detail) <= 200)
);
create index if not exists ai_failover_log_at on ai_failover_log (at);
