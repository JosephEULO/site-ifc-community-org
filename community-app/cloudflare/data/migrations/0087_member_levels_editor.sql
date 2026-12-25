-- member_levels_editor (MOD-001; owner, Dec 23, 2026: "Member levels in module should be editable and collapsible as a
-- section", and yes to editing prices for new sign-ups only): Admin, Modules, Member levels folds, and a Super Admin edits
-- what each level opens, its shown name, its Unlocks list and its monthly price. Off until the Super Admin turns it on; a
-- missing row reads off (moduleGate.js SEEDED_OFF). Additive: no existing row changes.
insert or ignore into community_modules (id, enabled) values ('member_levels_editor', 0);

-- The Super Admin's own wording for a level. No row, or a null: the built-in wording. The ids are the stored level ids plus
-- the talent_creator plan, and never change.
create table if not exists member_level_words (
  level text primary key check (level in ('community', 'storyteller', 'talent', 'filmmaker', 'talent_creator', 'studio')),
  name text,
  unlocks text,
  updated_at text not null
);

-- The Super Admin's monthly price for a level, in whole cents, for new sign-ups while the switch is on. No row: the price in
-- tier_plans, as before. Community is free and can't have one.
create table if not exists member_level_prices (
  plan text primary key check (plan in ('storyteller', 'talent', 'filmmaker', 'talent_creator', 'studio')),
  price_cents integer not null check (price_cents between 50 and 50000),
  updated_at text not null
);

-- Stripe price ids a plan used before its id in tier_plans was replaced, so events for members who joined on them are still
-- understood.
create table if not exists plan_stripe_prices (
  stripe_price_id text primary key,
  plan text not null check (plan in ('storyteller', 'talent', 'filmmaker', 'talent_creator', 'studio')),
  replaced_at text not null
);

-- What a subscription was sold at, in cents a month (before any discount). Null on rows from before this: they joined at the
-- price in tier_plans.
alter table subscriptions add column price_cents integer;
