/**
 * email_send_controls' wording editor (EMAILSEND-002): which parts of an email can change, the placeholders, and the same
 * checks the data service makes (cloudflare/data/src/modules/emailWording.js validateWording and fillWording), so the
 * editor marks a mistake as it is typed and the preview's mock draws the same words. The data service checks again on
 * every save and approval; this copy is only for the screen.
 */

export type WordingKey = 'subject' | 'heading' | 'greeting' | 'body' | 'button' | 'small';
export type Placeholder = 'first_name' | 'link_days' | 'whatsapp_link' | 'kindness_code_link';
export interface WordingField { key: WordingKey; max: number; multiline: boolean; allowed: Placeholder[]; required: Placeholder[] }
export interface Wording { subject: string; blocks: Partial<Record<Exclude<WordingKey, 'subject'>, string>> }
/** One saved version. Version 0 is the built-in words. */
export interface WordingVersion extends Wording { id: string | null; version: number; createdAt?: string; approvedAt?: string | null; restoredFrom?: number | null }
export interface WordingVersionRow {
  id: string; version: number; status: 'draft' | 'approved'; live: boolean; restoredFrom: number | null;
  createdBy: string | null; createdAt: string; approvedBy: string | null; approvedAt: string | null;
}
/** Everything the editor shows for one email. */
export interface WordingView {
  email: string; fields: WordingField[]; builtIn: Wording; live: WordingVersion; draft: WordingVersion | null; versions: WordingVersionRow[];
}
export type WordingProblemCode = 'missing' | 'too_long' | 'new_line' | 'bad_characters' | 'link' | 'unknown_placeholder'
  | 'broken_placeholder' | 'required_placeholder' | 'not_editable';
export interface WordingProblem { field: string; code: WordingProblemCode; placeholder?: string; max?: number }

export const LINK_DAYS = '30';
export const PLACEHOLDERS: Placeholder[] = ['first_name', 'link_days', 'whatsapp_link', 'kindness_code_link'];
/** The body's link placeholders and the words each link shows (INVITE-010); the data service keeps their addresses. */
export const LINK_WORDS = { whatsapp_link: 'WhatsApp group', kindness_code_link: 'Kindness Code' } as const;
/** Link placeholders drawn with `draw` (the preview's inert links), or as their words alone. */
export const drawLinks = (s: string, draw: (words: string) => string = (w) => w) =>
  s.replace(/\{\{[^\S\r\n]*(whatsapp_link|kindness_code_link)[^\S\r\n]*\}\}/g, (_, k: keyof typeof LINK_WORDS) => draw(LINK_WORDS[k]));

/** Only email 1 (the invite) has words this service sends. */
export const WORDING_FIELDS: Record<string, WordingField[]> = {
  '1': [
    { key: 'subject', max: 150, multiline: false, allowed: ['first_name'], required: [] },
    { key: 'heading', max: 120, multiline: false, allowed: ['first_name'], required: [] },
    { key: 'greeting', max: 120, multiline: false, allowed: ['first_name'], required: ['first_name'] },
    { key: 'body', max: 1500, multiline: true, allowed: ['first_name', 'link_days', 'whatsapp_link', 'kindness_code_link'], required: [] },
    { key: 'button', max: 40, multiline: false, allowed: [], required: [] },
    { key: 'small', max: 600, multiline: true, allowed: ['link_days'], required: ['link_days'] },
  ],
};
export const editableEmail = (email: string) => Boolean(WORDING_FIELDS[email]);
export const wordingFields = (email: string): WordingField[] => WORDING_FIELDS[email] ?? [];

/** The built-in words (version 0), as the data service's renderInviteEmail writes them. */
export const BUILT_IN_WORDING: Record<string, Wording> = {
  '1': {
    subject: 'You’re invited to the Indie Film Collective',
    blocks: {
      heading: 'Your spot is *ready*',
      greeting: 'Hi {{first_name}},',
      body: 'Thanks for signing up. Your spot in the Indie Film Collective is ready: actors, artists and filmmakers sharing work, crewing up and making films together.',
      button: 'Come join us',
      small: 'The link works for {{link_days}} days. It fills in the join form with what you told us; you sign in with a code we email you, or with Google. If this wasn’t you, ignore this email.',
    },
  },
};

const TOKEN = /\{\{[^\S\r\n]*([^{}]*?)[^\S\r\n]*\}\}/g;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;
const LINKISH = /(https?:\/\/|www\.|mailto:|javascript:|data:)/i;

/** An email's built-in words (empty for an email with none). */
export const builtInWording = (email: string): Wording => BUILT_IN_WORDING[email] ?? { subject: '', blocks: {} };

const valueOf = (w: Wording, key: WordingKey) => (key === 'subject' ? w.subject : w.blocks[key]);

/** The same checks as the data service; an empty list means the words can be saved. */
export function validateWording(email: string, w: Wording): WordingProblem[] {
  const fields = WORDING_FIELDS[email];
  if (!fields) return [{ field: 'email', code: 'not_editable' }];
  const problems: WordingProblem[] = [];
  for (const f of fields) {
    const raw = valueOf(w, f.key);
    if (typeof raw !== 'string' || !raw.trim()) { problems.push({ field: f.key, code: 'missing' }); continue; }
    const v = raw.trim();
    if ([...v].length > f.max) problems.push({ field: f.key, code: 'too_long', max: f.max });
    if (!f.multiline && /[\r\n]/.test(v)) problems.push({ field: f.key, code: 'new_line' });
    if (CONTROL.test(v)) problems.push({ field: f.key, code: 'bad_characters' });
    if (LINKISH.test(v)) problems.push({ field: f.key, code: 'link' });
    const used = new Set<string>();
    for (const m of v.matchAll(TOKEN)) {
      const name = m[1] ?? '';
      if (!(f.allowed as string[]).includes(name)) problems.push({ field: f.key, code: 'unknown_placeholder', placeholder: name.slice(0, 40) });
      else used.add(name);
    }
    if (/[{}]/.test(v.replace(TOKEN, ''))) problems.push({ field: f.key, code: 'broken_placeholder' });
    for (const need of f.required) if (!used.has(need)) problems.push({ field: f.key, code: 'required_placeholder', placeholder: need });
  }
  return problems;
}

/** The words with their placeholders filled (a missing first name takes its space with it). */
export function fillWording(w: Wording, { firstName = '', linkDays = LINK_DAYS }: { firstName?: string; linkDays?: string } = {}): Wording {
  const name = firstName.trim();
  const fill = (s: string | undefined) => String(s ?? '')
    .replace(name ? /\{\{\s*first_name\s*\}\}/g : /\s*\{\{\s*first_name\s*\}\}/g, name)
    .replace(/\{\{\s*link_days\s*\}\}/g, linkDays);
  const blocks: Wording['blocks'] = {};
  for (const [k, v] of Object.entries(w.blocks)) blocks[k as keyof Wording['blocks']] = fill(v);
  return { subject: fill(w.subject).replace(/^\s+/, ''), blocks };
}

/** Whether two sets of words are the same (after trimming), to know if there is anything to save. */
export function sameWording(a: Wording, b: Wording): boolean {
  const keys: WordingKey[] = ['subject', 'heading', 'greeting', 'body', 'button', 'small'];
  return keys.every((k) => String(valueOf(a, k) ?? '').trim() === String(valueOf(b, k) ?? '').trim());
}
