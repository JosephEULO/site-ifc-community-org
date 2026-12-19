/**
 * A starting help text for the support helper. DRAFT: Joey writes and keeps the real one current in Admin > Support;
 * the helper answers only from what's here. draftHelpText() is the same text in the admin's language (core.json).
 */
import { t } from '@/core/i18n';

export const draftHelpText = () => t('core:Operations.draftHelpText');

export const DRAFT_HELP_TEXT = `About the Indie Film Collective
The Indie Film Collective is a community for independent filmmakers: actors, writers, crew and everyone who makes films. Membership starts free.

Membership and tiers
Community membership is free forever. The paid levels (Collective+ Emerging, Collective+ Talent, Collective+ Creator and Studio) open more of the site, like Projects and Actors & Crew. Choose or change your tier in Settings, Membership.

Billing
To change tier, update your card, see receipts or cancel, open Settings, Membership, then Manage billing. Payments are handled by Stripe; card details never reach the community site. If you cancel, you keep your tier until the end of the period you paid for. If a payment fails, you keep your tier for a short grace period while you update your card.

Indie Film Lab
Indie Film Lab is a private Room for filmmakers who apply and are accepted. Apply from the Lab page. Every application is read and decided by the community's founder; there is no automatic approval, and support can't speed it up or tell you a decision early. You'll get an email when there's news, and you can see your application's status on the Lab page.

Your profile and settings
Edit your profile from your profile page. Choose who can see your profile, tag you and message you in Settings. You can download your data or delete your account in Settings, Account.

Rooms
Rooms are groups for a craft, a place or a project. Join open Rooms from the Rooms page. Private Rooms need an invite link from a moderator.

Reporting a problem
To report a post or comment, use its menu and choose Report. To report a bug with the site, use Report a bug on the Help page, or tell the support helper what happened.`;
