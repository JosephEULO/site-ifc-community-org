-- More AIs for the free AI switcher (src/modules/aiFailover.js), owner's choice of Dec 12, 2026: Regolo.ai, Alibaba Model
-- Studio (international, Singapore) and Scaleway (a paid backup with a monthly token budget), and a TEST-ONLY tier (Cohere
-- trial, NVIDIA NIM) that is only ever asked in an AI test space or a non-production environment.
-- Additive: every existing row and value is kept. Keys stay Cloudflare secrets; nothing here holds a key.

-- 1. ai_failover_state listed its providers in a CHECK, so it is rebuilt without that list (SQLite can't change a CHECK).
--    Rows are copied as they are; fail_count (failures in a row, for Regolo's "Trial ended?") starts at 0.
create table if not exists ai_failover_state_v2 (
  provider text primary key check (length(provider) between 1 and 30),
  resting_until text,
  reason text check (reason is null or reason in ('limit', 'trouble', 'key')),
  last_used_at text,
  last_failed_at text,
  fail_count integer not null default 0
);
insert or ignore into ai_failover_state_v2 (provider, resting_until, reason, last_used_at, last_failed_at)
  select provider, resting_until, reason, last_used_at, last_failed_at from ai_failover_state;
drop table ai_failover_state;
alter table ai_failover_state_v2 rename to ai_failover_state;

-- 2. Settings: the new AIs' models in one JSON column (the first four keep their own columns), and the Super Admin's
--    switch for the test AIs (off).
alter table ai_failover_settings add column models text not null default '{}' check (json_valid(models));
alter table ai_failover_settings add column test_ais_on integer not null default 0 check (test_ais_on in (0, 1));

-- 3. The new default order (Workers AI first; Scaleway, a paid backup, last), only where the order was never changed.
update ai_failover_settings set provider_order = '["workers_ai","groq","regolo","alibaba","gemini","openrouter","scaleway"]'
  where provider_order = '["gemini","groq","workers_ai","openrouter"]';

-- 4. Tokens an AI used each month (UTC), for Scaleway's budget (SCALEWAY_TOKEN_BUDGET_MONTH). Counts only.
create table if not exists ai_provider_tokens (
  provider text not null,
  month text not null,
  tokens integer not null default 0,
  primary key (provider, month)
);

-- 5. AI test space: a private group the Super Admin marks; only there (or off production) may a test AI answer.
alter table spaces add column ai_test_space integer not null default 0 check (ai_test_space in (0, 1));
