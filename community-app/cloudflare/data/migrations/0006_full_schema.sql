-- Every Supabase table on D1 (made by schema-draft/make_full_migration.py from the Nov 18 inventory).
-- Check rules beyond types and allowed values are added module by module (TODO.md).

alter table "profiles" add column "handle" text collate nocase;
alter table "profiles" add column "pronouns" text;
alter table "profiles" add column "location" text not null default '';
alter table "profiles" add column "bio" text not null default '';
alter table "profiles" add column "avatar" text check ("avatar" is null or json_valid("avatar"));
alter table "profiles" add column "banner" text check ("banner" is null or json_valid("banner"));
alter table "profiles" add column "tier" text not null default 'community' check ("tier" in ('community', 'storyteller', 'talent', 'filmmaker', 'studio'));
alter table "profiles" add column "open_to_collaborate" integer not null default 0 check ("open_to_collaborate" in (0, 1));
alter table "profiles" add column "handle_changed_at" text;
alter table "profiles" add column "onboarding_done" text not null default '[]' check (json_valid("onboarding_done") and json_type("onboarding_done") = 'array');
alter table "profiles" add column "onboarding_skipped" text not null default '[]' check (json_valid("onboarding_skipped") and json_type("onboarding_skipped") = 'array');
alter table "profiles" add column "onboarding_finished_at" text;
alter table "profiles" add column "deleted_at" text;
alter table "profiles" add column "show_avatar" integer not null default 1 check ("show_avatar" in (0, 1));
alter table "profiles" add column "is_ai" integer not null default 0 check ("is_ai" in (0, 1));
alter table "profiles" add column "trashed_at" text;
alter table "profiles" add column "trashed_by" text;
alter table "profiles" add column "ai_tag" integer not null default 1 check ("ai_tag" in (0, 1));
alter table "profiles" add column "links" text not null default '[]' check (json_valid("links"));
alter table "profiles" add column "portfolio" text not null default '{}' check (json_valid("portfolio"));
alter table "profiles" add column "layout" text not null default '{}' check (json_valid("layout"));
alter table "profiles" add column "skills" text not null default '[]' check (json_valid("skills") and json_type("skills") = 'array');
alter table "profiles" add column "availability" text;
alter table "profiles" add column "is_demo" integer not null default 0 check ("is_demo" in (0, 1));
alter table "profiles" add column "card_order" text not null default '{}' check (json_valid("card_order"));
alter table "profiles" add column "lang" text;
alter table "community_modules" add column "updated_at" text;
alter table "audit_log" add column "at" text;
alter table "audit_log" add column "summary" text;
alter table "audit_log" add column "target_kind" text;
alter table "audit_log" add column "target_id" text;
alter table "audit_log" add column "before" text check ("before" is null or json_valid("before"));
alter table "audit_log" add column "after" text check ("after" is null or json_valid("after"));
create unique index if not exists profiles_handle on profiles (handle);

create table if not exists "account_deletions" (
  "profile_id" text not null,
  "requested_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "sign_in_removed_at" text,
  primary key ("profile_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "account_settings" (
  "profile_id" text not null,
  "theme" text not null default 'dark',
  "notify_mentions" integer not null default 1 check ("notify_mentions" in (0, 1)),
  "notify_comments" integer not null default 1 check ("notify_comments" in (0, 1)),
  "notify_events" integer not null default 1 check ("notify_events" in (0, 1)),
  "notify_space_activity" integer not null default 0 check ("notify_space_activity" in (0, 1)),
  "email_digest" text not null default 'weekly',
  "profile_visible_to" text not null default 'members',
  "who_can_tag" text not null default 'everyone',
  "who_can_message" text not null default 'shared',
  "show_location" integer not null default 1 check ("show_location" in (0, 1)),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "show_online" integer not null default 1 check ("show_online" in (0, 1)),
  "notify_messages" integer not null default 1 check ("notify_messages" in (0, 1)),
  "notify_live" integer not null default 1 check ("notify_live" in (0, 1)),
  "guide_mention" integer not null default 1 check ("guide_mention" in (0, 1)),
  "guide_introduce" integer not null default 1 check ("guide_introduce" in (0, 1)),
  "guide_message" integer not null default 1 check ("guide_message" in (0, 1)),
  "guide_email" integer not null default 1 check ("guide_email" in (0, 1)),
  "card_layouts" text not null default '{}' check (json_valid("card_layouts")),
  "newsletter_opt_in" integer not null default 1 check ("newsletter_opt_in" in (0, 1)),
  "push_opt_in" integer not null default 0 check ("push_opt_in" in (0, 1)),
  "newsletter_chosen_at" text,
  "language" text,
  "auto_translate" integer not null default 1 check ("auto_translate" in (0, 1)),
  primary key ("profile_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "ai_settings" (
  "id" integer not null default 1 check ("id" in (0, 1)),
  "provider" text not null default 'anthropic',
  "anthropic_model" text not null default 'claude-haiku-5-5',
  "openai_model" text not null default 'gpt-5.4-mini',
  "gemini_model" text not null default 'gemini-3.1-flash-lite',
  "anthropic_input_price" real not null default 0.10,
  "anthropic_output_price" real not null default 0.50,
  "openai_input_price" real not null default 0.75,
  "openai_output_price" real not null default 4.50,
  "gemini_input_price" real not null default 0.25,
  "gemini_output_price" real not null default 1.50,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_by" text,
  primary key ("id"),
  foreign key ("updated_by") references "profiles" ("id") on delete set null
);
create table if not exists "ai_usage" (
  "day" text not null default (strftime('%Y-%m-%d', 'now')),
  "feature" text not null,
  "calls" integer not null default 0,
  "input_tokens" integer not null default 0,
  "output_tokens" integer not null default 0,
  "cost_usd" real not null default 0,
  primary key ("day", "feature")
);
create table if not exists "ambassadors" (
  "profile_id" text not null,
  "space_id" text,
  "added_by" text,
  "added_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("profile_id"),
  foreign key ("added_by") references "profiles" ("id") on delete set null,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("space_id") references "spaces" ("id") on delete set null
);
create table if not exists "answer_votes" (
  "comment_id" text not null,
  "profile_id" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("comment_id", "profile_id"),
  foreign key ("comment_id") references "comments" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "api_keys" (
  "name" text not null,
  "service" text not null,
  "vault_id" text not null,
  "hint" text,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_by" text,
  primary key ("name"),
  foreign key ("updated_by") references "profiles" ("id") on delete set null
);
create table if not exists "applications" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "casting_call_id" text,
  "job_id" text,
  "applicant_id" text not null,
  "message" text not null,
  "link" text,
  "status" text not null default 'submitted',
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "role_key" text,
  primary key ("id"),
  foreign key ("applicant_id") references "profiles" ("id") on delete cascade,
  foreign key ("casting_call_id") references "casting_calls" ("id") on delete cascade,
  foreign key ("job_id") references "jobs" ("id") on delete cascade
);
create table if not exists "backup_runs" (
  "id" integer not null,
  "at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "ok" integer not null check ("ok" in (0, 1)),
  "note" text,
  primary key ("id")
);
create table if not exists "billing_customers" (
  "profile_id" text not null,
  "stripe_customer_id" text not null,
  "trial_used_at" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("profile_id"),
  unique ("stripe_customer_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "billing_settings" (
  "id" integer not null default 1 check ("id" in (0, 1)),
  "grace_days" integer not null default 7,
  "referral_links_for" text not null default 'ambassadors',
  "referral_reward_kind" text not null default 'credit',
  "referral_reward_cents" integer not null default 999,
  "referral_window_days" integer not null default 30,
  "stripe_mode" text,
  "stripe_publishable_key" text,
  "stripe_secret_vault_id" text,
  "stripe_secret_hint" text,
  "stripe_webhook_vault_id" text,
  "stripe_webhook_hint" text,
  "stripe_connected_at" text,
  "stripe_check_at" text,
  "stripe_check_ok" integer check ("stripe_check_ok" is null or "stripe_check_ok" in (0, 1)),
  "stripe_check_message" text,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id")
);
create table if not exists "bug_reports" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "reporter_id" text,
  "conversation_id" text,
  "what_happened" text not null,
  "where_seen" text not null default '',
  "device" text not null default '',
  "steps" text not null default '',
  "screenshot" text,
  "filed_by_helper" integer not null default 0 check ("filed_by_helper" in (0, 1)),
  "status" text not null default 'new',
  "staff_note" text not null default '',
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  foreign key ("conversation_id") references "support_conversations" ("id") on delete set null,
  foreign key ("reporter_id") references "profiles" ("id") on delete set null
);
create table if not exists "camera_minutes" (
  "month" text not null,
  "minutes" integer not null default 0,
  primary key ("month")
);
create table if not exists "casting_calls" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "project_id" text,
  "title" text not null,
  "role_name" text not null,
  "description" text not null,
  "paid" integer not null default 0 check ("paid" in (0, 1)),
  "pay" text not null default '',
  "shoot_dates" text not null default '',
  "location" text not null default '',
  "remote" integer not null default 0 check ("remote" in (0, 1)),
  "apply_by" text,
  "status" text not null default 'open',
  "created_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "is_demo" integer not null default 0 check ("is_demo" in (0, 1)),
  "roles" text not null default '[]' check (json_valid("roles")),
  "union_status" text,
  "production_type" text,
  "audition" text,
  "audition_notes" text not null default '',
  "featured_at" text,
  "featured_by" text,
  primary key ("id"),
  foreign key ("created_by") references "profiles" ("id") on delete set null,
  foreign key ("featured_by") references "profiles" ("id") on delete set null,
  foreign key ("project_id") references "projects" ("id") on delete cascade
);
create table if not exists "challenge_entries" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "challenge_id" text not null,
  "entrant_id" text not null,
  "title" text not null,
  "logline" text not null default '',
  "credits" text not null default '',
  "film_url" text not null default '',
  "script_path" text not null default '',
  "script_name" text not null default '',
  "rights_confirmed" integer not null check ("rights_confirmed" in (0, 1)),
  "award" text not null default '',
  "placement" integer,
  "hidden" integer not null default 0 check ("hidden" in (0, 1)),
  "hidden_reason" text not null default '',
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("challenge_id", "entrant_id"),
  foreign key ("challenge_id") references "challenges" ("id") on delete cascade,
  foreign key ("entrant_id") references "profiles" ("id") on delete cascade
);
create table if not exists "challenge_votes" (
  "challenge_id" text not null,
  "voter_id" text not null,
  "entry_id" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("challenge_id", "voter_id"),
  foreign key ("challenge_id") references "challenges" ("id") on delete cascade,
  foreign key ("entry_id", "challenge_id") references "challenge_entries" ("id", "challenge_id") on delete cascade,
  foreign key ("voter_id") references "profiles" ("id") on delete cascade
);
create table if not exists "challenges" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "slug" text not null,
  "title" text not null,
  "kind" text not null,
  "summary" text not null,
  "brief" text not null default '',
  "rules" text not null default '',
  "prize" text not null default '',
  "kickoff_at" text not null,
  "production_starts_at" text not null,
  "production_ends_at" text not null,
  "deadline_at" text not null,
  "screening_at" text,
  "kickoff_location" text not null default 'Online',
  "screening_location" text not null default 'Online',
  "kickoff_event_id" text,
  "screening_event_id" text,
  "published" integer not null default 1 check ("published" in (0, 1)),
  "results_published" integer not null default 0 check ("results_published" in (0, 1)),
  "is_demo" integer not null default 0 check ("is_demo" in (0, 1)),
  "created_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("slug"),
  foreign key ("created_by") references "profiles" ("id") on delete set null,
  foreign key ("kickoff_event_id") references "events" ("id") on delete set null,
  foreign key ("screening_event_id") references "events" ("id") on delete set null
);
create table if not exists "client_errors" (
  "id" integer not null,
  "first_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "last_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "times" integer not null default 1,
  "profile_id" text,
  "message" text not null,
  "stack" text,
  "page" text,
  "browser" text,
  "app_version" text,
  primary key ("id"),
  foreign key ("profile_id") references "profiles" ("id") on delete set null
);
create table if not exists "comments" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "post_id" text not null,
  "author_id" text not null,
  "body" text not null,
  "hidden_at" text,
  "edited_at" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "trashed_at" text,
  "trashed_by" text,
  "lang" text,
  primary key ("id"),
  foreign key ("author_id") references "profiles" ("id") on delete cascade,
  foreign key ("post_id") references "posts" ("id") on delete cascade,
  foreign key ("trashed_by") references "profiles" ("id") on delete set null
);
create table if not exists "connection_sends" (
  "id" integer not null,
  "requester_id" text not null,
  "addressee_id" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  foreign key ("addressee_id") references "profiles" ("id") on delete cascade,
  foreign key ("requester_id") references "profiles" ("id") on delete cascade
);
create table if not exists "connections" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "requester_id" text not null,
  "addressee_id" text not null,
  "pair_key" text,
  "status" text not null default 'pending',
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "responded_at" text,
  "declined_at" text,
  "last_notice_at" text,
  primary key ("id"),
  unique ("pair_key"),
  foreign key ("addressee_id") references "profiles" ("id") on delete cascade,
  foreign key ("requester_id") references "profiles" ("id") on delete cascade
);
create table if not exists "content_translations" (
  "kind" text not null,
  "item_id" text not null,
  "field" text not null,
  "lang" text not null,
  "source_lang" text,
  "body" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("kind", "item_id", "field", "lang")
);
create table if not exists "conversation_members" (
  "conversation_id" text not null,
  "profile_id" text not null,
  "last_read_at" text,
  "hidden_at" text,
  primary key ("conversation_id", "profile_id"),
  foreign key ("conversation_id") references "conversations" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "conversations" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "pair_key" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "last_message_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("pair_key")
);
create table if not exists "demo_settings" (
  "id" integer not null default 1 check ("id" in (0, 1)),
  "count_in_stats" integer not null default 0 check ("count_in_stats" in (0, 1)),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id")
);
create table if not exists "departments" (
  "id" text not null,
  "label" text not null,
  "sort_order" integer not null,
  primary key ("id")
);
create table if not exists "digest_runs" (
  "id" integer not null,
  "week_of" text not null,
  "queued" integer not null default 0,
  "ran_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("week_of")
);
create table if not exists "direct_messages" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "conversation_id" text not null,
  "sender_id" text,
  "body" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "hidden_at" text,
  "lang" text,
  primary key ("id"),
  foreign key ("conversation_id") references "conversations" ("id") on delete cascade,
  foreign key ("sender_id") references "profiles" ("id") on delete set null
);
create table if not exists "directory_settings" (
  "id" integer not null default 1 check ("id" in (0, 1)),
  "stats_min" integer not null default 50,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id")
);
create table if not exists "discount_code_uses" (
  "id" integer not null,
  "code_id" text not null,
  "profile_id" text not null,
  "stripe_session_id" text,
  "spaces_added" text not null default '[]' check (json_valid("spaces_added") and json_type("spaces_added") = 'array'),
  "used_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("code_id", "profile_id"),
  foreign key ("code_id") references "discount_codes" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "discount_codes" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "code" text collate nocase not null,
  "percent_off" integer,
  "amount_off_cents" integer,
  "ends_at" text,
  "max_uses" integer,
  "use_count" integer not null default 0,
  "space_ids" text not null default '[]' check (json_valid("space_ids") and json_type("space_ids") = 'array'),
  "stripe_promotion_code_id" text,
  "active" integer not null default 1 check ("active" in (0, 1)),
  "created_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("code"),
  foreign key ("created_by") references "profiles" ("id") on delete set null
);
create table if not exists "discovery_settings" (
  "id" integer not null default 1 check ("id" in (0, 1)),
  "sections" text not null check (json_valid("sections")),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id")
);
create table if not exists "discussion_categories" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "space_id" text not null,
  "name" text not null,
  "description" text not null default '',
  "position" integer not null default 100,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("space_id", "name"),
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "email_outbox" (
  "id" integer not null,
  "template" text not null,
  "profile_id" text not null,
  "application_id" text,
  "data" text not null default '{}' check (json_valid("data")),
  "status" text not null default 'queued',
  "attempts" integer not null default 0,
  "last_error" text,
  "provider_message_id" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "sent_at" text,
  primary key ("id"),
  foreign key ("application_id") references "lab_applications" ("id") on delete set null,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "event_features" (
  "event_id" text not null,
  "rank" integer not null,
  "picked_by" text,
  "picked_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("event_id"),
  foreign key ("event_id") references "events" ("id") on delete cascade,
  foreign key ("picked_by") references "profiles" ("id") on delete set null
);
create table if not exists "event_rsvps" (
  "event_id" text not null,
  "profile_id" text not null,
  "status" text not null,
  "note" text not null default '',
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("event_id", "profile_id"),
  foreign key ("event_id") references "events" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "events" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "title" text not null,
  "kind" text not null,
  "starts_at" text not null,
  "location" text not null,
  "space_id" text,
  "summary" text not null,
  "description" text not null default '',
  "banner" text check ("banner" is null or json_valid("banner")),
  "image" text check ("image" is null or json_valid("image")),
  "status" text not null default 'scheduled' check ("status" in ('scheduled', 'postponed', 'cancelled')),
  "created_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "show_avatar" integer not null default 1 check ("show_avatar" in (0, 1)),
  "trashed_at" text,
  "trashed_by" text,
  "capacity" integer,
  "registration_required" integer not null default 0 check ("registration_required" in (0, 1)),
  "registration_closes_at" text,
  "is_demo" integer not null default 0 check ("is_demo" in (0, 1)),
  "ends_at" text,
  "online" integer not null default 0 check ("online" in (0, 1)),
  "approval" text not null default 'approved',
  "approval_note" text not null default '',
  "lang" text,
  primary key ("id"),
  foreign key ("created_by") references "profiles" ("id") on delete set null,
  foreign key ("space_id") references "spaces" ("id") on delete set null,
  foreign key ("trashed_by") references "profiles" ("id") on delete set null
);
create table if not exists "everyone_mentions" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "post_id" text not null,
  "comment_id" text,
  "author_id" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("post_id", "comment_id"),
  foreign key ("author_id") references "profiles" ("id") on delete set null,
  foreign key ("comment_id") references "comments" ("id") on delete cascade,
  foreign key ("post_id") references "posts" ("id") on delete cascade
);
create table if not exists "film_awards" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "film_id" text not null,
  "title" text not null,
  "given_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  foreign key ("film_id") references "films" ("id") on delete cascade,
  foreign key ("given_by") references "profiles" ("id") on delete set null
);
create table if not exists "film_feedback" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "film_id" text not null,
  "author_id" text,
  "body" text not null,
  "at_seconds" integer,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "hidden_at" text,
  primary key ("id"),
  foreign key ("author_id") references "profiles" ("id") on delete cascade,
  foreign key ("film_id") references "films" ("id") on delete cascade
);
create table if not exists "film_versions" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "film_id" text not null,
  "label" text not null,
  "video_url" text not null,
  "runtime_seconds" integer,
  "is_current" integer not null default 0 check ("is_current" in (0, 1)),
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("film_id", "label"),
  foreign key ("film_id") references "films" ("id") on delete cascade
);
create table if not exists "film_votes" (
  "film_id" text not null,
  "profile_id" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("film_id", "profile_id"),
  foreign key ("film_id") references "films" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "films" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "kind" text not null,
  "owner_id" text,
  "title" text not null,
  "logline" text not null,
  "video_url" text not null,
  "runtime_minutes" integer,
  "credits" text not null default '',
  "feedback_wanted" text not null default '',
  "audience" text not null default 'members',
  "challenge_id" text,
  "consent_rights" integer not null check ("consent_rights" in (0, 1)),
  "consent_people" integer not null check ("consent_people" in (0, 1)),
  "status" text not null default 'pending',
  "review_note" text,
  "reviewed_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "listed_at" text,
  "insight" integer not null default 0 check ("insight" in (0, 1)),
  "genre" text not null default '',
  "film_format" text not null default '',
  "stage" text not null default '',
  "director" text not null default '',
  "statement" text not null default '',
  "feedback_opens_at" text,
  "feedback_closes_at" text,
  primary key ("id"),
  foreign key ("challenge_id") references "projects" ("id") on delete set null,
  foreign key ("owner_id") references "profiles" ("id") on delete cascade,
  foreign key ("reviewed_by") references "profiles" ("id") on delete set null
);
create table if not exists "fiscal_applications" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "applicant_id" text not null,
  "project_title" text not null,
  "logline" text not null,
  "description" text not null default '',
  "budget_usd" integer not null,
  "timeline" text not null default '',
  "copyright_confirmed" integer not null check ("copyright_confirmed" in (0, 1)),
  "charitable_use_confirmed" integer not null check ("charitable_use_confirmed" in (0, 1)),
  "fee_terms_accepted" integer not null check ("fee_terms_accepted" in (0, 1)),
  "status" text not null default 'submitted',
  "decision_note" text not null default '',
  "decided_by" text,
  "decided_at" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  foreign key ("applicant_id") references "profiles" ("id") on delete cascade,
  foreign key ("decided_by") references "profiles" ("id") on delete set null
);
create table if not exists "fiscal_projects" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "application_id" text,
  "owner_id" text,
  "slug" text not null,
  "title" text not null,
  "logline" text not null,
  "description" text not null default '',
  "goal_usd" integer,
  "published" integer not null default 1 check ("published" in (0, 1)),
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("application_id"),
  unique ("slug"),
  foreign key ("application_id") references "fiscal_applications" ("id") on delete set null,
  foreign key ("owner_id") references "profiles" ("id") on delete set null
);
create table if not exists "fiscal_settings" (
  "id" integer not null default 1 check ("id" in (0, 1)),
  "intro" text not null,
  "fee_terms" text not null default 'Fee terms will be posted here before sponsorship opens.',
  "donations_on" integer not null default 0 check ("donations_on" in (0, 1)),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id")
);
create table if not exists "guide_assignments" (
  "guide_id" text not null,
  "space_id" text not null,
  "added_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("guide_id", "space_id"),
  foreign key ("guide_id") references "guides" ("id") on delete cascade,
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "guide_jobs" (
  "id" integer not null,
  "kind" text not null,
  "status" text not null default 'queued',
  "dedupe_key" text not null,
  "target_profile_id" text,
  "other_profile_id" text,
  "space_id" text,
  "post_id" text,
  "comment_id" text,
  "data" text not null default '{}' check (json_valid("data")),
  "requested_by" text,
  "attempts" integer not null default 0,
  "last_error" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "claimed_at" text,
  "done_at" text,
  "guide_id" text not null,
  primary key ("id"),
  unique ("dedupe_key"),
  foreign key ("comment_id") references "comments" ("id") on delete cascade,
  foreign key ("guide_id") references "guides" ("id") on delete cascade,
  foreign key ("other_profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("post_id") references "posts" ("id") on delete cascade,
  foreign key ("requested_by") references "profiles" ("id") on delete set null,
  foreign key ("space_id") references "spaces" ("id") on delete cascade,
  foreign key ("target_profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "guide_log" (
  "id" integer not null,
  "at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "feature" text not null,
  "action" text not null,
  "trigger_kind" text not null default '',
  "job_id" integer,
  "target_profile_id" text,
  "space_id" text,
  "post_id" text,
  "summary" text not null default '',
  "guide_id" text,
  primary key ("id"),
  foreign key ("guide_id") references "guides" ("id") on delete set null,
  foreign key ("post_id") references "posts" ("id") on delete set null,
  foreign key ("space_id") references "spaces" ("id") on delete set null,
  foreign key ("target_profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "guide_settings" (
  "id" integer not null default 1 check ("id" in (0, 1)),
  "guide_profile_id" text not null,
  "guide_on" integer not null default 0 check ("guide_on" in (0, 1)),
  "daily_post_cap" integer not null default 20,
  "daily_message_cap" integer not null default 20,
  "daily_email_cap" integer not null default 50,
  "member_message_week_cap" integer not null default 1,
  "member_email_week_cap" integer not null default 1,
  "member_email_month_cap" integer not null default 3,
  "emails_on" integer not null default 1 check ("emails_on" in (0, 1)),
  "monthly_spend_limit_usd" real not null default 20.00,
  "model" text not null default 'claude-haiku-5-5',
  "site_url" text not null default 'https://community.theindiefilmcollective.org',
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_by" text,
  "chat_daily_limit" integer not null default 20,
  "chat_retention_days" integer not null default 365,
  primary key ("id"),
  foreign key ("guide_profile_id") references "profiles" ("id"),
  foreign key ("updated_by") references "profiles" ("id") on delete set null
);
create table if not exists "guide_unsubscribes" (
  "token_hash" blob not null,
  "profile_id" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("token_hash"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "guides" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "profile_id" text not null,
  "is_default" integer not null default 0 check ("is_default" in (0, 1)),
  "guide_on" integer not null default 0 check ("guide_on" in (0, 1)),
  "scope" text not null default 'draft',
  "instructions" text not null default '',
  "tone_preset" text not null default 'friendly',
  "personality" text not null default '',
  "provider" text,
  "model" text,
  "welcome_on" integer not null default 0 check ("welcome_on" in (0, 1)),
  "introductions_on" integer not null default 0 check ("introductions_on" in (0, 1)),
  "starters_on" integer not null default 1 check ("starters_on" in (0, 1)),
  "nudges_on" integer not null default 0 check ("nudges_on" in (0, 1)),
  "milestones_on" integer not null default 0 check ("milestones_on" in (0, 1)),
  "replies_on" integer not null default 1 check ("replies_on" in (0, 1)),
  "quiet_replies_on" integer not null default 0 check ("quiet_replies_on" in (0, 1)),
  "space_welcome_on" integer not null default 0 check ("space_welcome_on" in (0, 1)),
  "chat_on" integer not null default 1 check ("chat_on" in (0, 1)),
  "welcome_email_on" integer not null default 0 check ("welcome_email_on" in (0, 1)),
  "checkin_email_on" integer not null default 0 check ("checkin_email_on" in (0, 1)),
  "nudge_after_hours" integer not null default 24,
  "quiet_after_hours" integer not null default 48,
  "introductions_per_week" integer not null default 5,
  "starters_per_week" integer not null default 3,
  "checkin_after_days" integer not null default 30,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_by" text,
  primary key ("id"),
  unique ("profile_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("updated_by") references "profiles" ("id") on delete set null
);
create table if not exists "hero_sliders" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "space_id" text,
  "event_id" text,
  "profile_id" text,
  "site_slot" text,
  "transition" text not null default 'fade',
  "ken_burns" integer not null default 0 check ("ken_burns" in (0, 1)),
  "autoplay" integer not null default 1 check ("autoplay" in (0, 1)),
  "interval_seconds" integer not null default 7,
  "show_text" integer not null default 0 check ("show_text" in (0, 1)),
  "mode" text not null default 'native',
  "slider_revolution_key" text,
  "updated_by" text,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "project_id" text,
  primary key ("id"),
  unique ("event_id"),
  unique ("profile_id"),
  unique ("project_id"),
  unique ("site_slot"),
  unique ("space_id"),
  foreign key ("event_id") references "events" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("project_id") references "projects" ("id") on delete cascade,
  foreign key ("site_slot") references "site_images" ("slot") on delete cascade,
  foreign key ("space_id") references "spaces" ("id") on delete cascade,
  foreign key ("updated_by") references "profiles" ("id") on delete set null
);
create table if not exists "hero_slides" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "slider_id" text not null,
  "position" integer not null,
  "kind" text not null,
  "picture" text check ("picture" is null or json_valid("picture")),
  "video_url" text,
  "upload_path" text,
  "headline" text,
  "body" text,
  "button_label" text,
  "button_href" text,
  "shade" integer not null default 35,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("slider_id", "position"),
  foreign key ("slider_id") references "hero_sliders" ("id") on delete cascade
);
create table if not exists "insight_configs" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "film_id" text not null,
  "revision" integer not null,
  "categories" text not null check (json_valid("categories")),
  "questions" text not null default '[]' check (json_valid("questions")),
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("film_id", "revision"),
  foreign key ("film_id") references "films" ("id") on delete cascade
);
create table if not exists "insight_notes" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "film_id" text not null,
  "version_id" text not null,
  "config_id" text not null,
  "viewer_id" text not null,
  "category_key" text not null,
  "sentiment" text not null,
  "rating" integer,
  "question_id" text,
  "body" text not null,
  "at_seconds" integer,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "hidden_at" text,
  primary key ("id"),
  foreign key ("config_id") references "insight_configs" ("id") on delete cascade,
  foreign key ("film_id") references "films" ("id") on delete cascade,
  foreign key ("version_id") references "film_versions" ("id") on delete cascade,
  foreign key ("viewer_id") references "profiles" ("id") on delete cascade
);
create table if not exists "insight_views" (
  "version_id" text not null,
  "viewer_id" text not null,
  "film_id" text not null,
  "first_seen_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("version_id", "viewer_id"),
  foreign key ("film_id") references "films" ("id") on delete cascade,
  foreign key ("version_id") references "film_versions" ("id") on delete cascade,
  foreign key ("viewer_id") references "profiles" ("id") on delete cascade
);
create table if not exists "integration_checks" (
  "service" text not null,
  "checked_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "ok" integer not null check ("ok" in (0, 1)),
  "message" text not null default '',
  primary key ("service")
);
create table if not exists "jobs" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "title" text not null,
  "kind" text not null,
  "department" text not null default '',
  "rate" text not null,
  "dates" text not null default '',
  "location" text not null default '',
  "remote" integer not null default 0 check ("remote" in (0, 1)),
  "description" text not null,
  "apply_by" text,
  "status" text not null default 'open',
  "created_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "positions" integer not null default 1,
  "experience" text,
  "pay_type" text,
  "union_status" text,
  "featured_at" text,
  "featured_by" text,
  primary key ("id"),
  foreign key ("created_by") references "profiles" ("id") on delete set null,
  foreign key ("featured_by") references "profiles" ("id") on delete set null
);
create table if not exists "lab_application_events" (
  "id" integer not null,
  "application_id" text not null,
  "actor_id" text,
  "action" text not null check ("action" in ('submitted', 'resubmitted', 'approved', 'declined', 'info_requested', 'reopened')),
  "note" text,
  "at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "from_status" text check ("from_status" is null or "from_status" in ('pending', 'more_information_requested', 'approved', 'declined')),
  "to_status" text not null check ("to_status" in ('pending', 'more_information_requested', 'approved', 'declined')),
  primary key ("id"),
  foreign key ("actor_id") references "profiles" ("id") on delete set null,
  foreign key ("application_id") references "lab_applications" ("id") on delete cascade
);
create table if not exists "lab_application_notes" (
  "event_id" integer not null,
  "note" text not null,
  primary key ("event_id"),
  foreign key ("event_id") references "lab_application_events" ("id") on delete cascade
);
create table if not exists "lab_applications" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "profile_id" text not null,
  "status" text not null default 'pending' check ("status" in ('pending', 'more_information_requested', 'approved', 'declined')),
  "answers" text not null check (json_valid("answers")),
  "reviewer_message" text,
  "submitted_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "invited_by" text,
  "invite_id" text,
  primary key ("id"),
  unique ("profile_id"),
  foreign key ("invite_id") references "space_invites" ("id") on delete set null,
  foreign key ("invited_by") references "profiles" ("id") on delete set null,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "language_settings" (
  "id" integer not null default 1 check ("id" in (0, 1)),
  "enabled_languages" text not null check (json_valid("enabled_languages") and json_type("enabled_languages") = 'array'),
  "auto_translate" integer not null default 1 check ("auto_translate" in (0, 1)),
  "daily_token_cap" integer not null default 300000,
  "member_daily_token_cap" integer not null default 20000,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_by" text,
  primary key ("id"),
  foreign key ("updated_by") references "profiles" ("id") on delete set null
);
create table if not exists "live_camera" (
  "session_id" text not null,
  "input_uid" text,
  "replay_uid" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("session_id"),
  unique ("replay_uid"),
  foreign key ("session_id") references "live_sessions" ("id") on delete cascade
);
create table if not exists "live_messages" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "session_id" text not null,
  "author_id" text,
  "kind" text not null,
  "body" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "answered_at" text,
  "hidden_at" text,
  primary key ("id"),
  foreign key ("author_id") references "profiles" ("id") on delete cascade,
  foreign key ("session_id") references "live_sessions" ("id") on delete cascade
);
create table if not exists "live_session_links" (
  "session_id" text not null,
  "url" text,
  "replay_url" text,
  primary key ("session_id"),
  foreign key ("session_id") references "live_sessions" ("id") on delete cascade
);
create table if not exists "live_sessions" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "space_id" text not null,
  "host_id" text,
  "event_id" text,
  "kind" text not null,
  "provider" text,
  "title" text not null,
  "description" text not null default '',
  "status" text not null default 'live',
  "started_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "ended_at" text,
  "minutes" integer,
  "resource_id" text,
  "last_seen_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  foreign key ("event_id") references "events" ("id") on delete set null,
  foreign key ("host_id") references "profiles" ("id") on delete set null,
  foreign key ("resource_id") references "resources" ("id") on delete set null,
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "live_settings" (
  "id" integer not null default 1 check ("id" in (0, 1)),
  "camera_hosts" text not null default 'same_as_embedded',
  "camera_provider" text not null default 'cloudflare_stream',
  "camera_on" integer not null default 0 check ("camera_on" in (0, 1)),
  "monthly_minute_ceiling" integer not null default 10000,
  "warn_at_percent" integer not null default 80,
  "replay_retention_days" integer,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_by" text,
  "meetings_on" integer not null default 0 check ("meetings_on" in (0, 1)),
  "meeting_participant_cap" integer not null default 10,
  "meeting_provider" text not null default 'zoom',
  "realtime_monthly_gb_cap" real not null default 800,
  "realtime_warn_percent" integer not null default 80,
  "realtime_gb_per_stream_hour" real not null default 0.6,
  primary key ("id"),
  foreign key ("updated_by") references "profiles" ("id") on delete set null
);
create table if not exists "lounge_messages" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "author_id" text,
  "body" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "hidden_at" text,
  "hidden_by" text,
  "lang" text,
  primary key ("id"),
  foreign key ("author_id") references "profiles" ("id") on delete cascade,
  foreign key ("hidden_by") references "profiles" ("id") on delete set null
);
create table if not exists "meeting_participants" (
  "meeting_id" text not null,
  "profile_id" text not null,
  "joined_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "last_seen_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "left_at" text,
  primary key ("meeting_id", "profile_id"),
  foreign key ("meeting_id") references "meetings" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "meeting_rtc" (
  "meeting_id" text not null,
  "profile_id" text not null,
  "publish_session" text,
  "receive_session" text,
  "tracks" text not null default '[]' check (json_valid("tracks") and json_type("tracks") = 'array'),
  "receiving_mids" text not null default '[]' check (json_valid("receiving_mids") and json_type("receiving_mids") = 'array'),
  "receiving_video" text not null default '[]' check (json_valid("receiving_video") and json_type("receiving_video") = 'array'),
  "last_usage_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "last_beat_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("meeting_id", "profile_id"),
  foreign key ("meeting_id") references "meetings" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "meetings" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "space_id" text not null,
  "host_id" text,
  "title" text not null,
  "description" text not null default '',
  "starts_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "status" text not null default 'scheduled',
  "started_at" text,
  "ended_at" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  foreign key ("host_id") references "profiles" ("id") on delete set null,
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "member_badges" (
  "profile_id" text not null,
  "badge" text not null,
  "earned_at" text not null,
  "pinned" integer not null default 0 check ("pinned" in (0, 1)),
  primary key ("profile_id", "badge"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "member_blocks" (
  "blocker_id" text not null,
  "blocked_id" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("blocker_id", "blocked_id"),
  foreign key ("blocked_id") references "profiles" ("id") on delete cascade,
  foreign key ("blocker_id") references "profiles" ("id") on delete cascade
);
create table if not exists "member_bookmarks" (
  "owner_id" text not null,
  "member_id" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("owner_id", "member_id"),
  foreign key ("member_id") references "profiles" ("id") on delete cascade,
  foreign key ("owner_id") references "profiles" ("id") on delete cascade
);
create table if not exists "member_invites" (
  "profile_id" text not null,
  "invited_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "token_hash" text,
  "token_issued_at" text,
  "expires_at" text,
  "send_count" integer not null default 0,
  "accepted_at" text,
  "cancelled_at" text,
  primary key ("profile_id"),
  unique ("token_hash"),
  foreign key ("invited_by") references "profiles" ("id") on delete set null,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "member_perks" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "title" text not null,
  "partner" text not null,
  "kind" text not null,
  "description" text not null default '',
  "code" text not null default '',
  "link" text not null default '',
  "location" text not null default '',
  "expires_on" text,
  "published" integer not null default 1 check ("published" in (0, 1)),
  "created_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  foreign key ("created_by") references "profiles" ("id") on delete set null
);
create table if not exists "member_places" (
  "profile_id" text not null,
  "country_code" text not null,
  "region" text not null default '',
  "city" text not null,
  "from_list" integer not null default 1 check ("from_list" in (0, 1)),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_by" text,
  primary key ("profile_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("updated_by") references "profiles" ("id") on delete set null
);
create table if not exists "member_spotlights" (
  "member_id" text not null,
  "blurb" text not null default '',
  "added_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("member_id"),
  foreign key ("added_by") references "profiles" ("id") on delete set null,
  foreign key ("member_id") references "profiles" ("id") on delete cascade
);
create table if not exists "member_verifications" (
  "member_id" text not null,
  "verified_by" text,
  "verified_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("member_id"),
  foreign key ("member_id") references "profiles" ("id") on delete cascade,
  foreign key ("verified_by") references "profiles" ("id") on delete set null
);
create table if not exists "mentions" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "post_id" text not null,
  "comment_id" text,
  "profile_id" text not null,
  "author_id" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "removed_at" text,
  primary key ("id"),
  unique ("post_id", "comment_id", "profile_id"),
  foreign key ("author_id") references "profiles" ("id") on delete set null,
  foreign key ("comment_id") references "comments" ("id") on delete cascade,
  foreign key ("post_id") references "posts" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "message_reports" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "lounge_message_id" text,
  "direct_message_id" text,
  "reporter_id" text,
  "author_id" text,
  "body" text not null,
  "reason" text not null,
  "note" text not null default '',
  "status" text not null default 'open',
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "resolved_at" text,
  "resolved_by" text,
  primary key ("id"),
  foreign key ("author_id") references "profiles" ("id") on delete set null,
  foreign key ("direct_message_id") references "direct_messages" ("id") on delete cascade,
  foreign key ("lounge_message_id") references "lounge_messages" ("id") on delete cascade,
  foreign key ("reporter_id") references "profiles" ("id") on delete set null,
  foreign key ("resolved_by") references "profiles" ("id") on delete set null
);
create table if not exists "module_access" (
  "module_id" text not null,
  "rule" text not null check (json_valid("rule")),
  primary key ("module_id"),
  foreign key ("module_id") references "community_modules" ("id") on delete cascade
);
create table if not exists "newsletter_daily" (
  "day" text not null,
  "sent" integer not null default 0,
  "confirms" integer not null default 0,
  "invites" integer not null default 0,
  primary key ("day")
);
create table if not exists "newsletter_deliveries" (
  "id" integer not null,
  "issue_id" text not null,
  "profile_id" text,
  "is_test" integer not null default 0 check ("is_test" in (0, 1)),
  "status" text not null default 'queued',
  "claimed_at" text,
  "sent_at" text,
  "provider_message_id" text,
  "last_error" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "subscriber_id" text,
  primary key ("id"),
  foreign key ("issue_id") references "newsletter_issues" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("subscriber_id") references "newsletter_subscribers" ("id") on delete cascade
);
create table if not exists "newsletter_issues" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "subject" text not null,
  "body" text not null,
  "status" text not null default 'draft',
  "recipients" integer not null default 0,
  "sent" integer not null default 0,
  "failed" integer not null default 0,
  "created_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "queued_at" text,
  "finished_at" text,
  "cards" text not null default '[]' check (json_valid("cards")),
  primary key ("id"),
  foreign key ("created_by") references "profiles" ("id") on delete set null
);
create table if not exists "newsletter_optouts" (
  "email_hash" blob not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("email_hash")
);
create table if not exists "newsletter_signup_attempts" (
  "id" integer not null,
  "ip_hash" blob,
  "email_hash" blob not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id")
);
create table if not exists "newsletter_subscribers" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "email" text not null,
  "consented_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "confirmed_at" text,
  "confirm_token_hash" blob,
  "lang" text,
  primary key ("id")
);
create table if not exists "newsletter_unsubscribes" (
  "token_hash" blob not null,
  "profile_id" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "email_hash" blob,
  primary key ("token_hash"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "notifications" (
  "id" integer not null,
  "profile_id" text not null,
  "kind" text not null,
  "actor_id" text,
  "post_id" text,
  "comment_id" text,
  "space_id" text,
  "reaction" text check ("reaction" is null or "reaction" in ('applause', 'insight', 'heart')),
  "detail" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "read_at" text,
  "event_id" text,
  "link" text,
  primary key ("id"),
  foreign key ("actor_id") references "profiles" ("id") on delete set null,
  foreign key ("comment_id") references "comments" ("id") on delete cascade,
  foreign key ("event_id") references "events" ("id") on delete cascade,
  foreign key ("post_id") references "posts" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "onboarding_signup_attempts" (
  "id" integer not null,
  "ip_hash" blob,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id")
);
create table if not exists "poll_options" (
  "post_id" text not null,
  "idx" integer not null,
  "label" text not null,
  primary key ("post_id", "idx"),
  foreign key ("post_id") references "posts" ("id") on delete cascade
);
create table if not exists "poll_votes" (
  "post_id" text not null,
  "profile_id" text not null,
  "idx" integer not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("post_id", "profile_id"),
  foreign key ("post_id") references "posts" ("id") on delete cascade,
  foreign key ("post_id", "idx") references "poll_options" ("post_id", "idx") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "post_files" (
  "post_id" text not null,
  "path" text not null,
  primary key ("post_id", "path"),
  foreign key ("post_id") references "posts" ("id") on delete cascade
);
create table if not exists "post_tags" (
  "post_id" text not null,
  "tag" text collate nocase not null,
  primary key ("post_id", "tag"),
  foreign key ("post_id") references "posts" ("id") on delete cascade
);
create table if not exists "posts" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "author_id" text not null,
  "space_id" text,
  "visibility" text not null check ("visibility" in ('public', 'members', 'space')),
  "body" text not null default '',
  "media" text check ("media" is null or json_valid("media")),
  "pinned" integer not null default 0 check ("pinned" in (0, 1)),
  "hidden_at" text,
  "edited_at" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "media_removed_at" text,
  "media_deleted_at" text,
  "trashed_at" text,
  "trashed_by" text,
  "kind" text not null default 'post',
  "title" text,
  "closes_at" text,
  "best_answer_id" text,
  "category_id" text,
  "lang" text,
  primary key ("id"),
  foreign key ("author_id") references "profiles" ("id") on delete cascade,
  foreign key ("best_answer_id") references "comments" ("id") on delete set null,
  foreign key ("category_id") references "discussion_categories" ("id") on delete set null,
  foreign key ("space_id") references "spaces" ("id") on delete cascade,
  foreign key ("trashed_by") references "profiles" ("id") on delete set null
);
create table if not exists "private_handle_holds" (
  "handle" text not null,
  "profile_id" text not null,
  "held_until" text not null,
  primary key ("handle"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "private_human_passes" (
  "profile_id" text not null,
  "expires_at" text not null,
  "granted_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("profile_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "profile_reels" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "profile_id" text not null,
  "section" text not null,
  "position" integer not null,
  "video_url" text,
  "upload_path" text,
  "title" text not null,
  "length" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("profile_id", "section", "position"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "profile_roles" (
  "profile_id" text not null,
  "role_id" text not null,
  "rank" integer not null,
  "display_label" text,
  primary key ("profile_id", "rank"),
  unique ("profile_id", "role_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("role_id") references "roles" ("id")
);
create table if not exists "project_bookmarks" (
  "project_id" text not null,
  "profile_id" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("project_id", "profile_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("project_id") references "projects" ("id") on delete cascade
);
create table if not exists "project_features" (
  "project_id" text not null,
  "rank" integer not null,
  "picked_by" text,
  "picked_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("project_id"),
  foreign key ("picked_by") references "profiles" ("id") on delete set null,
  foreign key ("project_id") references "projects" ("id") on delete cascade
);
create table if not exists "project_follows" (
  "project_id" text not null,
  "profile_id" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("project_id", "profile_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("project_id") references "projects" ("id") on delete cascade
);
create table if not exists "project_members" (
  "project_id" text not null,
  "profile_id" text not null,
  "role" text not null default '',
  "joined_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("project_id", "profile_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("project_id") references "projects" ("id") on delete cascade
);
create table if not exists "project_reports" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "project_id" text not null,
  "reporter_id" text,
  "reason" text not null,
  "note" text not null default '',
  "status" text not null default 'open',
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "resolved_at" text,
  "resolved_by" text,
  "resolution_note" text,
  primary key ("id"),
  foreign key ("project_id") references "projects" ("id") on delete cascade,
  foreign key ("reporter_id") references "profiles" ("id") on delete set null,
  foreign key ("resolved_by") references "profiles" ("id") on delete set null
);
create table if not exists "project_requests" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "project_id" text not null,
  "requester_id" text not null,
  "role" text not null,
  "message" text not null,
  "status" text not null default 'pending',
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "answered_at" text,
  primary key ("id"),
  foreign key ("project_id") references "projects" ("id") on delete cascade,
  foreign key ("requester_id") references "profiles" ("id") on delete cascade
);
create table if not exists "projects" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "title" text not null,
  "kind" text not null check ("kind" in ('project', 'challenge')),
  "stage" text not null,
  "summary" text not null,
  "looking_for" text not null default '[]' check (json_valid("looking_for") and json_type("looking_for") = 'array'),
  "deadline" text,
  "space_id" text,
  "still" text check ("still" is null or json_valid("still")),
  "status" text not null default 'open' check ("status" in ('open', 'closed')),
  "owner_id" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "description" text not null default '',
  "trashed_at" text,
  "trashed_by" text,
  "is_demo" integer not null default 0 check ("is_demo" in (0, 1)),
  "stage_key" text not null default 'development',
  "genre" text not null default '',
  "format" text not null default '',
  "location" text not null default '',
  "needs" text not null default '[]' check (json_valid("needs") and json_type("needs") = 'array'),
  "hidden_at" text,
  "hidden_by" text,
  "lang" text,
  primary key ("id"),
  foreign key ("hidden_by") references "profiles" ("id") on delete set null,
  foreign key ("owner_id") references "profiles" ("id") on delete set null,
  foreign key ("space_id") references "spaces" ("id") on delete set null,
  foreign key ("trashed_by") references "profiles" ("id") on delete set null
);
create table if not exists "push_outbox" (
  "id" integer not null,
  "profile_id" text not null,
  "notification_id" integer,
  "heading" text not null,
  "body" text not null,
  "link" text not null default '/notifications',
  "status" text not null default 'queued',
  "attempts" integer not null default 0,
  "claimed_at" text,
  "sent_at" text,
  "last_error" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  foreign key ("notification_id") references "notifications" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "reactions" (
  "post_id" text not null,
  "profile_id" text not null,
  "kind" text not null check ("kind" in ('applause', 'insight', 'heart')),
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("post_id", "profile_id", "kind"),
  foreign key ("post_id") references "posts" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "realtime_usage" (
  "month" text not null,
  "stream_minutes" real not null default 0,
  "warned_at" text,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("month")
);
create table if not exists "referral_links" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "owner_id" text not null,
  "token_hash" blob not null,
  "token_hint" text not null,
  "clicks" integer not null default 0,
  "signups" integer not null default 0,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "revoked_at" text,
  primary key ("id"),
  unique ("token_hash"),
  foreign key ("owner_id") references "profiles" ("id") on delete cascade
);
create table if not exists "referral_rewards" (
  "id" integer not null,
  "referral_id" text not null,
  "referrer_id" text not null,
  "kind" text not null,
  "amount_cents" integer not null,
  "status" text not null default 'pending',
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "applied_at" text,
  primary key ("id"),
  unique ("referral_id"),
  foreign key ("referral_id") references "referrals" ("referred_id") on delete cascade,
  foreign key ("referrer_id") references "profiles" ("id") on delete cascade
);
create table if not exists "referrals" (
  "referred_id" text not null,
  "referrer_id" text not null,
  "link_id" text,
  "joined_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "first_paid_at" text,
  primary key ("referred_id"),
  foreign key ("link_id") references "referral_links" ("id") on delete set null,
  foreign key ("referred_id") references "profiles" ("id") on delete cascade,
  foreign key ("referrer_id") references "profiles" ("id") on delete cascade
);
create table if not exists "removed_post_media" (
  "post_id" text not null,
  "media" text not null check (json_valid("media")),
  "removed_by" text,
  "removed_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("post_id"),
  foreign key ("post_id") references "posts" ("id") on delete cascade,
  foreign key ("removed_by") references "profiles" ("id") on delete set null
);
create table if not exists "report_card_companies" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "slug" text not null,
  "name" text not null,
  "kind" text not null,
  "website" text not null default '',
  "hidden" integer not null default 0 check ("hidden" in (0, 1)),
  "created_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("slug"),
  foreign key ("created_by") references "profiles" ("id") on delete set null
);
create table if not exists "report_card_guide" (
  "id" integer not null default 1 check ("id" in (0, 1)),
  "body" text not null,
  "updated_by" text,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  foreign key ("updated_by") references "profiles" ("id") on delete set null
);
create table if not exists "report_card_reviews" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "company_id" text not null,
  "author_id" text not null,
  "stars" integer not null,
  "transparency" integer not null,
  "paid_on_time" text not null,
  "would_work_again" integer not null check ("would_work_again" in (0, 1)),
  "body" text not null,
  "year_worked" integer,
  "show_name" integer not null default 1 check ("show_name" in (0, 1)),
  "hidden" integer not null default 0 check ("hidden" in (0, 1)),
  "hidden_reason" text not null default '',
  "hidden_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("company_id", "author_id"),
  foreign key ("author_id") references "profiles" ("id") on delete cascade,
  foreign key ("company_id") references "report_card_companies" ("id") on delete cascade,
  foreign key ("hidden_by") references "profiles" ("id") on delete set null
);
create table if not exists "reports" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "post_id" text not null,
  "comment_id" text,
  "space_id" text,
  "reporter_id" text,
  "reason" text not null,
  "note" text not null default '',
  "status" text not null default 'open',
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "resolved_at" text,
  "resolved_by" text,
  "resolution_note" text,
  primary key ("id"),
  foreign key ("comment_id") references "comments" ("id") on delete cascade,
  foreign key ("post_id") references "posts" ("id") on delete cascade,
  foreign key ("reporter_id") references "profiles" ("id") on delete set null,
  foreign key ("resolved_by") references "profiles" ("id") on delete set null,
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "resource_categories" (
  "id" text not null,
  "label" text not null,
  "sort_order" integer not null default 100,
  primary key ("id")
);
create table if not exists "resource_versions" (
  "resource_id" text not null,
  "version" integer not null,
  "file_path" text,
  "link_url" text,
  "file_name" text not null default '',
  "size_bytes" integer,
  "mime_type" text,
  "note" text not null default '',
  "created_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("resource_id", "version"),
  foreign key ("created_by") references "profiles" ("id") on delete set null,
  foreign key ("resource_id") references "resources" ("id") on delete cascade
);
create table if not exists "resources" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "title" text not null,
  "description" text not null default '',
  "category_id" text not null,
  "min_tier" text check ("min_tier" is null or "min_tier" in ('community', 'storyteller', 'talent', 'filmmaker', 'studio')),
  "current_version" integer not null default 0,
  "created_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "trashed_at" text,
  "space_id" text,
  "image" text check ("image" is null or json_valid("image")),
  primary key ("id"),
  foreign key ("category_id") references "resource_categories" ("id"),
  foreign key ("created_by") references "profiles" ("id") on delete set null,
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "retention_runs" (
  "id" integer not null,
  "at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "by_hand" integer not null default 0 check ("by_hand" in (0, 1)),
  "removed" text not null default '{}' check (json_valid("removed")),
  primary key ("id")
);
create table if not exists "retention_settings" (
  "id" integer not null default 1 check ("id" in (0, 1)),
  "notifications_read_days" integer not null default 90,
  "notifications_unread_days" integer not null default 365,
  "emails_days" integer not null default 90,
  "support_days" integer not null default 365,
  "bug_reports_days" integer not null default 365,
  "client_errors_days" integer not null default 30,
  "stripe_events_days" integer not null default 400,
  "audit_days" integer,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_by" text,
  primary key ("id"),
  foreign key ("updated_by") references "profiles" ("id") on delete set null
);
create table if not exists "role_categories" (
  "id" text not null,
  "label" text not null,
  "description" text not null default '',
  "sort_order" integer not null,
  "active" integer not null default 1 check ("active" in (0, 1)),
  primary key ("id")
);
create table if not exists "roles" (
  "id" text not null,
  "label" text not null,
  "category_id" text not null,
  "department_id" text,
  "aliases" text not null default '[]' check (json_valid("aliases") and json_type("aliases") = 'array'),
  "display_labels" text not null default '[]' check (json_valid("display_labels") and json_type("display_labels") = 'array'),
  "portfolio_sections" text not null default '[]' check (json_valid("portfolio_sections") and json_type("portfolio_sections") = 'array'),
  "active" integer not null default 1 check ("active" in (0, 1)),
  "custom" integer not null default 0 check ("custom" in (0, 1)),
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  foreign key ("category_id") references "role_categories" ("id"),
  foreign key ("department_id") references "departments" ("id")
);
create table if not exists "saved_listings" (
  "owner_id" text not null,
  "casting_call_id" text,
  "job_id" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  foreign key ("casting_call_id") references "casting_calls" ("id") on delete cascade,
  foreign key ("job_id") references "jobs" ("id") on delete cascade,
  foreign key ("owner_id") references "profiles" ("id") on delete cascade
);
create table if not exists "saved_posts" (
  "profile_id" text not null,
  "post_id" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("profile_id", "post_id"),
  foreign key ("post_id") references "posts" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "service_settings" (
  "id" integer not null default 1 check ("id" in (0, 1)),
  "uptime_status_url" text,
  "newsletter_daily_cap" integer not null default 280,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_by" text,
  "newsletter_default_on_at" text,
  "newsletter_confirm_cap" integer not null default 50,
  primary key ("id"),
  foreign key ("updated_by") references "profiles" ("id") on delete set null
);
create table if not exists "site_images" (
  "slot" text not null,
  "picture" text check ("picture" is null or json_valid("picture")),
  "shade" integer,
  "updated_by" text,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("slot"),
  foreign key ("updated_by") references "profiles" ("id") on delete set null
);
create table if not exists "space_features" (
  "space_id" text not null,
  "rank" integer not null,
  "picked_by" text,
  "picked_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("space_id"),
  foreign key ("picked_by") references "profiles" ("id") on delete set null,
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "space_invite_uses" (
  "invite_id" text not null,
  "profile_id" text not null,
  "joined_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("invite_id", "profile_id"),
  foreign key ("invite_id") references "space_invites" ("id") on delete cascade,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "space_invites" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "space_id" text not null,
  "created_by" text,
  "token_hash" blob not null,
  "token_hint" text not null,
  "expires_at" text not null,
  "max_uses" integer not null,
  "use_count" integer not null default 0,
  "revoked_at" text,
  "revoked_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  unique ("token_hash"),
  foreign key ("created_by") references "profiles" ("id") on delete set null,
  foreign key ("revoked_by") references "profiles" ("id") on delete set null,
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "space_member_invites" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "space_id" text not null,
  "invitee_id" text not null,
  "invited_by" text,
  "note" text not null default '',
  "status" text not null default 'pending',
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "responded_at" text,
  primary key ("id"),
  foreign key ("invited_by") references "profiles" ("id") on delete set null,
  foreign key ("invitee_id") references "profiles" ("id") on delete cascade,
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "space_members" (
  "space_id" text not null,
  "profile_id" text not null,
  "joined_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("space_id", "profile_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "space_moderators" (
  "space_id" text not null,
  "profile_id" text not null,
  primary key ("space_id", "profile_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "space_modules" (
  "space_id" text not null,
  "module_id" text not null,
  "enabled" integer not null default 1 check ("enabled" in (0, 1)),
  primary key ("space_id", "module_id"),
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "space_reads" (
  "profile_id" text not null,
  "space_id" text not null,
  "last_read_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("profile_id", "space_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade,
  foreign key ("space_id") references "spaces" ("id") on delete cascade
);
create table if not exists "space_requests" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "requested_by" text not null,
  "name" text not null,
  "tagline" text not null,
  "description" text not null,
  "visibility" text not null check ("visibility" in ('public', 'members', 'private', 'application')),
  "topics" text not null default '[]' check (json_valid("topics") and json_type("topics") = 'array'),
  "reason" text not null default '',
  "status" text not null default 'pending',
  "note" text not null default '',
  "reviewed_by" text,
  "reviewed_at" text,
  "space_id" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  foreign key ("requested_by") references "profiles" ("id") on delete cascade,
  foreign key ("reviewed_by") references "profiles" ("id") on delete set null,
  foreign key ("space_id") references "spaces" ("id") on delete set null
);
create table if not exists "spaces" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "slug" text collate nocase not null,
  "name" text not null,
  "tagline" text not null default '',
  "description" text not null default '',
  "visibility" text not null check ("visibility" in ('public', 'members', 'private', 'application')),
  "kind" text not null default 'group' check ("kind" in ('group', 'lounge', 'lab')),
  "accent" text not null default 'tungsten',
  "cover" text check ("cover" is null or json_valid("cover")),
  "icon" text check ("icon" is null or json_valid("icon")),
  "created_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "banner_shade" integer not null default 35,
  "show_avatar" integer not null default 1 check ("show_avatar" in (0, 1)),
  "min_tier" text check ("min_tier" is null or "min_tier" in ('community', 'storyteller', 'talent', 'filmmaker', 'studio')),
  "trashed_at" text,
  "trashed_by" text,
  "is_demo" integer not null default 0 check ("is_demo" in (0, 1)),
  "topics" text not null default '[]' check (json_valid("topics") and json_type("topics") = 'array'),
  primary key ("id"),
  unique ("slug"),
  foreign key ("created_by") references "profiles" ("id") on delete set null,
  foreign key ("trashed_by") references "profiles" ("id") on delete set null
);
create table if not exists "stream_videos" (
  "uid" text not null,
  "title" text not null,
  "status" text not null default 'pending_upload',
  "requires_signed_urls" integer not null default 1 check ("requires_signed_urls" in (0, 1)),
  "duration_seconds" real,
  "thumbnail_seconds" real not null default 0,
  "captions" text not null default '[]' check (json_valid("captions")),
  "created_by" text,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("uid"),
  foreign key ("created_by") references "profiles" ("id") on delete set null
);
create table if not exists "stripe_events" (
  "id" text not null,
  "type" text not null,
  "livemode" integer not null check ("livemode" in (0, 1)),
  "outcome" text not null,
  "received_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id")
);
create table if not exists "subscriptions" (
  "profile_id" text not null,
  "stripe_subscription_id" text not null,
  "tier" text not null check ("tier" in ('community', 'storyteller', 'talent', 'filmmaker', 'studio')),
  "status" text not null,
  "trial_end" text,
  "current_period_end" text,
  "cancel_at_period_end" integer not null default 0 check ("cancel_at_period_end" in (0, 1)),
  "grace_until" text,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("profile_id"),
  unique ("stripe_subscription_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "support_conversations" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "member_id" text not null,
  "subject" text not null default '',
  "status" text not null default 'open',
  "helper_paused" integer not null default 0 check ("helper_paused" in (0, 1)),
  "wants_person" integer not null default 0 check ("wants_person" in (0, 1)),
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "last_message_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "closed_at" text,
  primary key ("id"),
  foreign key ("member_id") references "profiles" ("id") on delete cascade
);
create table if not exists "support_messages" (
  "id" integer not null,
  "conversation_id" text not null,
  "author_kind" text not null,
  "author_id" text,
  "body" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("id"),
  foreign key ("author_id") references "profiles" ("id") on delete set null,
  foreign key ("conversation_id") references "support_conversations" ("id") on delete cascade
);
create table if not exists "support_settings" (
  "id" integer not null default 1 check ("id" in (0, 1)),
  "help_text" text not null default '',
  "helper_name" text not null default 'Support helper',
  "helper_on" integer not null default 0 check ("helper_on" in (0, 1)),
  "model" text not null default 'claude-haiku-5-5',
  "daily_reply_cap" integer not null default 200,
  "monthly_reply_cap" integer not null default 3000,
  "member_daily_cap" integer not null default 30,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "updated_by" text,
  primary key ("id"),
  foreign key ("updated_by") references "profiles" ("id") on delete set null
);
create table if not exists "talent_contacts" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "from_id" text not null,
  "to_id" text not null,
  "project" text not null default '',
  "message" text not null,
  "created_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "read_at" text,
  primary key ("id"),
  foreign key ("from_id") references "profiles" ("id") on delete cascade,
  foreign key ("to_id") references "profiles" ("id") on delete cascade
);
create table if not exists "talent_listings" (
  "profile_id" text not null,
  "listed" integer not null default 1 check ("listed" in (0, 1)),
  "headline" text not null default '',
  "availability" text not null default 'open',
  "available_from" text,
  "travel" text not null default 'local',
  "skills" text not null default '[]' check (json_valid("skills") and json_type("skills") = 'array'),
  "reel_url" text,
  "playing_age_min" integer,
  "playing_age_max" integer,
  "union_status" text,
  "experience" text,
  "gear" text not null default '[]' check (json_valid("gear") and json_type("gear") = 'array'),
  "day_rate" text not null default '',
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "lang" text,
  primary key ("profile_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "tier_grants" (
  "profile_id" text not null,
  "tier" text not null check ("tier" in ('community', 'storyteller', 'talent', 'filmmaker', 'studio')),
  "ends_at" text,
  "note" text not null default '',
  "granted_by" text,
  "granted_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("profile_id"),
  foreign key ("granted_by") references "profiles" ("id") on delete set null,
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "tier_plans" (
  "tier" text not null check ("tier" in ('community', 'storyteller', 'talent', 'filmmaker', 'studio')),
  "price_cents" integer not null,
  "trial_days" integer not null default 0,
  "stripe_price_id" text,
  "updated_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key ("tier")
);
create table if not exists "translation_member_usage" (
  "day" text not null,
  "profile_id" text not null,
  "tokens" integer not null default 0,
  primary key ("day", "profile_id"),
  foreign key ("profile_id") references "profiles" ("id") on delete cascade
);
create table if not exists "translation_usage" (
  "day" text not null,
  "tokens" integer not null default 0,
  "translations" integer not null default 0,
  "refused" integer not null default 0,
  "failures" integer not null default 0,
  primary key ("day")
);
create table if not exists "trash_items" (
  "id" text not null default (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),
  "kind" text not null,
  "item_id" text not null,
  "label" text not null,
  "snapshot" text not null default '{}' check (json_valid("snapshot")),
  "note" text,
  "trashed_by" text,
  "trashed_at" text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  "purge_after" text not null,
  "restored_at" text,
  "restored_by" text,
  "purged_at" text,
  primary key ("id"),
  foreign key ("restored_by") references "profiles" ("id") on delete set null,
  foreign key ("trashed_by") references "profiles" ("id") on delete set null
);

create unique index if not exists challenge_entries_id_challenge on challenge_entries (id, challenge_id);
