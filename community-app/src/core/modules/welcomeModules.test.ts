/**
 * The member onboarding and feedback switches (owner, Dec 2026), each R-001: registered in both Super Admin areas (the
 * app's Admin, Modules and the catalog the Super Admin site reads), starting off, and seeded off by its migration.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { buildModuleCatalog } from '@/core/modules/catalog';
import { gateOf } from '@/core/modules/hierarchy';
import { MODULE_GROUPS } from '@/core/modules/groups';

// Tests run from community-app (vitest's root), as in catalog.sync.test.ts.
const migrationText = (file: string) => readFileSync(resolve(process.cwd(), 'cloudflare/data/migrations', file), 'utf8');
const workerCatalog = () => readFileSync(resolve(process.cwd(), 'cloudflare/data/src/moduleCatalog.js'), 'utf8');
const SWITCHES = [
  { id: 'code_of_conduct', group: 'signin', gate: null, migration: '0053_code_of_conduct.sql' },
  { id: 'kindness_code_v2', group: 'signin', gate: 'code_of_conduct', migration: '0081_kindness_code_v2.sql' },
  { id: 'kindness_cards_split', group: 'signin', gate: 'code_of_conduct', migration: '0086_kindness_cards_split.sql' },
  { id: 'profile_required', group: 'you', gate: null, migration: '0054_profile_required.sql' },
  { id: 'bug_report_v2', group: 'you', gate: 'report_bug', migration: '0055_feedback_forms.sql' },
  { id: 'feature_suggestions', group: 'you', gate: null, migration: '0055_feedback_forms.sql' },
  { id: 'beta_builder_scorecard', group: 'you', gate: null, migration: '0056_beta_builder_scorecard.sql' },
  { id: 'beta_points', group: 'you', gate: 'beta_builder_scorecard', migration: '0059_beta_points.sql' },
  { id: 'beta_rewards', group: 'you', gate: 'beta_builder_scorecard', migration: '0090_beta_rewards.sql' },
  { id: 'invite_only_join', group: 'outreach', gate: 'onboarding', migration: '0061_invite_only_join.sql' },
  { id: 'signin_to_front_site', group: 'outreach', gate: 'onboarding', migration: '0083_signin_to_front_site.sql' },
  { id: 'finish_signup_first', group: 'outreach', gate: 'onboarding', migration: '0083_signin_to_front_site.sql' },
  { id: 'approve_after_signup', group: 'outreach', gate: 'onboarding', migration: '0083_signin_to_front_site.sql' },
  { id: 'front_door_v2', group: 'outreach', gate: 'onboarding', migration: '0062_front_door_v2.sql' },
  { id: 'email_tracking', group: 'outreach', gate: 'onboarding', migration: '0063_email_tracking.sql' },
  { id: 'admin_card_v2', group: 'outreach', gate: 'onboarding', migration: '0064_admin_card_v2.sql' },
  { id: 'signup_card_edit', group: 'outreach', gate: 'onboarding', migration: '0075_signup_card_edit.sql' },
  { id: 'newsletter_subscribers_view', group: 'outreach', gate: null, migration: '0092_newsletter_subscribers_view.sql' },
  { id: 'messenger_chat_heads', group: 'everyday', gate: 'messages', migration: '0097_messenger_chat_heads.sql' },
  { id: 'messenger_group_calls', group: 'everyday', gate: 'messages', migration: '0098_messenger_group_calls.sql' },
  { id: 'messenger_call_push', group: 'everyday', gate: 'messages', migration: '0099_messenger_call_push.sql' },
  { id: 'near_me', group: 'everyday', gate: null, migration: '0084_near_me.sql' },
  { id: 'email_send_controls', group: 'outreach', gate: 'onboarding', migration: '0072_email_send_controls.sql' },
  { id: 'email_insights', group: 'outreach', gate: 'onboarding', migration: '0074_email_insights.sql' },
  { id: 'collective_plus', group: 'you', gate: null, migration: '0060_collective_plus.sql' },
  { id: 'teen_membership', group: 'signin', gate: null, migration: '0070_teen_membership.sql' },
  { id: 'teen_jurisdiction_rules', group: 'signin', gate: 'teen_membership', migration: '0071_teen_place_rules.sql' },
  { id: 'guided_tour', group: 'you', gate: null, migration: '0057_guided_tour.sql' },
  { id: 'link_hints', group: 'you', gate: null, migration: '0057_guided_tour.sql' },
  { id: 'quiet_online_dot', group: 'people', gate: null, migration: '0091_founder_feedback.sql' },
  { id: 'chat_icon_setting', group: 'everyday', gate: 'messages', migration: '0091_founder_feedback.sql' },
  { id: 'member_notice_emails', group: 'everyday', gate: null, migration: '0079_member_notice_emails.sql' },
  { id: 'handle_choice', group: 'you', gate: null, migration: '0091_founder_feedback.sql' },
  { id: 'account_hibernation', group: 'staff', gate: null, migration: '0058_account_hibernation.sql' },
  { id: 'member_levels_editor', group: 'staff', gate: null, migration: '0087_member_levels_editor.sql' },
  { id: 'member_actions', group: 'staff', gate: null, migration: '0069_member_actions.sql' },
  { id: 'member_activity_page', group: 'staff', gate: null, migration: '0068_member_activity_page.sql' },
] as const;

describe.each(SWITCHES)('$id', ({ id, group, gate, migration }) => {
  it('is registered, starts off, and is in both Super Admin areas', () => {
    adminStore.replaceModules({});
    expect(COMMUNITY_MODULES.some((m) => m.id === id)).toBe(true);
    expect(MODULES_OFF_BY_DEFAULT.has(id)).toBe(true);
    expect(adminStore.isModuleOn(id)).toBe(false);
    expect(gateOf(id as never)).toBe(gate);
    expect(MODULE_GROUPS.find((g) => g.moduleIds.includes(id as never))?.id).toBe(group);
    expect(buildModuleCatalog().modules.find((m) => m.id === id)).toMatchObject({ defaultOn: false });
    // The catalog the separate Super Admin site reads from the data service (kept in step by catalog.sync.test.ts).
    expect(workerCatalog()).toContain(`"id": "${id}"`);
  });

  it('is seeded off by its migration', () => {
    expect(migrationText(migration)).toContain(`insert or ignore into community_modules (id, enabled) values ('${id}', 0);`);
  });
});
