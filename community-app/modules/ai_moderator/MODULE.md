# AI Moderator (`ai_moderator`)

Task PRIV-001 (December 31, 2026).

## What it is

Reads new public and members-only posts and comments, and puts the ones a person should look at in the moderation queue. **It only flags. A person decides** (owner, December 31, 2026).

## Switch and level

- Switch: `ai_moderator`, in Admin › Modules and the Super Admin site. Starts **off**; a missing row reads off.
- Parent: none.

## How it is built

- `cloudflare/data/src/modules/aiModerator.js`, every 10 minutes, with Llama Guard on Cloudflare's own Workers AI. Only the words are sent, with no name, handle or id.
- It never hides, removes, warns or restricts. A test compares the posts, members and sanctions before and after.
- Never read: private messages, posts inside spaces, and what the guides write.
- At most 300 reads a day, inside the free allowance; the rest wait. Each version is read once.
- It can be wrong, and it reads some languages better than others.

## Before switching it on

In this order: `0500_ai_moderator.sql`; the `ai` binding named `AI` in `wrangler.jsonc`; a live privacy policy that names the service; Kindness Code wording that matches "flags only". Each needs the owner's yes.

## Turning it off again

Switch it off: nothing more is read. Flags already in the queue stay for a person.
