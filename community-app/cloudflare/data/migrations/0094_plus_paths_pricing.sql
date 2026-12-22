-- PLUS-002 (owner, Dec 22, 2026): "Choose a path". Collective+ Talent & Creator ($39.99 a month) becomes a plan a member
-- can pay for; Studio is not available to buy yet (members who already have it keep it). Talent & Creator is a plan, not
-- a member level: profiles.tier, tier_grants.tier and subscriptions.tier keep the five level ids. A Talent & Creator
-- subscription stores tier 'filmmaker' (Creator) and plan 'talent_creator'; src/modules/collectivePlus.js adds Talent to it.
-- No member's level changes here. Not applied by the builder: the owner applies it with the release.

-- tier_plans accepts the new plan id. Nothing points at tier_plans, so it is copied into a table with the wider check.
create table "tier_plans_plus002" (
  "tier" text not null check ("tier" in ('community', 'storyteller', 'talent', 'filmmaker', 'studio', 'talent_creator')),
  "price_cents" integer not null,
  "trial_days" integer not null default 0,
  "stripe_price_id" text,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("tier")
);
insert into "tier_plans_plus002" ("tier", "price_cents", "trial_days", "stripe_price_id", "updated_at")
  select "tier", "price_cents", "trial_days", "stripe_price_id", "updated_at" from "tier_plans";
drop table "tier_plans";
alter table "tier_plans_plus002" rename to "tier_plans";

-- The plan a subscription pays for. Null on rows written before this: read as the subscription's tier.
alter table "subscriptions" add column "plan" text check ("plan" is null or "plan" in ('storyteller', 'talent', 'filmmaker', 'studio', 'talent_creator'));
