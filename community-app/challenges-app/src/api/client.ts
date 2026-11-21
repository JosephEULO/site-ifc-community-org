// One door to the Challenges API. The real site sends requests to /api on the same host.
// The preview swaps in a transport that runs the real Worker rules in the browser.

export type Transport = (req: Request) => Promise<Response>;

let transport: Transport = (req) => fetch(req);
let tokenSource: () => string | null = () => null;
const listeners = new Set<() => void>();

export function setTransport(t: Transport) { transport = t; }
export function setTokenSource(fn: () => string | null) { tokenSource = fn; }
export function onDataChange(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function notifyDataChange() { listeners.forEach((fn) => fn()); }

export class ApiError extends Error {
  status: number; code: string; detail: any;
  constructor(status: number, code: string, detail?: any) { super(code); this.status = status; this.code = code; this.detail = detail; }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; raw?: BodyInit } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const token = tokenSource();
  if (token) headers.Authorization = 'Bearer ' + token;
  let body: BodyInit | undefined;
  if (opts.raw !== undefined) body = opts.raw;
  else if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.body); }
  const method = opts.method || (body !== undefined ? 'POST' : 'GET');
  const res = await transport(new Request(new URL('/api' + path, location.origin === 'null' ? 'https://challenges.local' : location.origin).toString(), { method, headers, body }));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'error', data);
  if (method !== 'GET') notifyDataChange();
  return data as T;
}

// Plain words for each refusal the API can give.
const MESSAGES: Record<string, string> = {
  not_signed_in: 'Sign in with your IFC account first.',
  community_unavailable: 'The community sign-in is not answering. Try again in a minute.',
  module_off: 'That part of Challenges is switched off right now.',
  signup_closed: 'Sign up for this challenge is closed.',
  judge_cannot_enter: 'You judge this challenge, so you can’t enter it.',
  already_entered: 'That member has already entered this challenge, so they can’t judge it.',
  solo_only: 'This challenge is solo only.',
  teams_closed: 'Teams can’t be formed at this stage.',
  lead_only: 'Only the team lead can do that.',
  only_the_invited_member_can_answer: 'Only the person invited can accept.',
  team_full: 'That team is full.',
  team_closed_to_requests: 'That team isn’t taking asks right now.',
  already_on_team: 'Already on this team.',
  you_are_invited: 'You already have an invite from this team. Accept it in My teams.',
  they_asked_already: 'They already asked to join. Accept their ask instead.',
  boxes_not_ticked: 'Tick every box to submit.',
  ai_disclosure_required: 'Answer the AI tools question to submit.',
  uploads_closed: 'Uploads are closed for this challenge.',
  entry_locked: 'Your entry was selected, so it’s locked now.',
  title_required: 'Add a title.',
  storage_not_set_up: 'File storage isn’t set up yet, so files can’t be uploaded.',
  file_too_big: 'That file is over the size limit.',
  voting_closed: 'Voting isn’t open.',
  no_votes_left: 'You’ve used all your votes. Take one back to vote for another.',
  cannot_vote_for_own_entry: 'You can’t vote for your own entry.',
  judges_only: 'Only this challenge’s judges can see that.',
  judging_closed: 'Judging isn’t open.',
  bad_scores: 'Each score has to be from 0 to 10.',
  organizers_only: 'Only organizers can do that.',
  weights_must_add_to_100: 'The scorecard weights have to add up to 100.',
  no_such_member: 'That member hasn’t used Challenges yet.',
  role_required: 'Pick a role.',
  name_required: 'Add a name.',
};
export function explain(e: unknown): string {
  if (e instanceof ApiError) return MESSAGES[e.code] || 'Something went wrong (' + e.code + ').';
  return 'Something went wrong.';
}
