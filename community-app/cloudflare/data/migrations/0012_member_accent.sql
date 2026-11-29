-- Numbered 0012: post box adds 0010_comment_reactions and the front-site sync adds 0011_front_site_sync.
-- Accent colours (Joey, 2026-11-27: "allowing members to choose their own colors to make the Indie Film Collective community
-- their own"). Each member's pick, from the short set in src/core/settings/accentColors.ts. Gold is the brand default, so every
-- existing member keeps exactly what they see now. The member_accent module (off by default) decides whether picks show at all.
--   * Supabase has no such column and gets none (no new Supabase changes while the community moves to Cloudflare).
--   * The data service checks the value too (src/modules/members.js); the check here keeps a bad value out of the table.
alter table account_settings add column "accent" text not null default 'gold'
  check ("accent" in ('gold', 'amber', 'rose', 'violet', 'blue', 'cyan', 'emerald', 'silver'));
