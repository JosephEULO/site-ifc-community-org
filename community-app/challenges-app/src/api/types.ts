export type Kind = 'film' | 'script' | 'actor' | 'craft';
export type Status = 'draft' | 'signup' | 'live' | 'judging' | 'winners' | 'archived';
export type Modules = Record<string, boolean>;

export interface DateRow { stage: string; label: string; at: string; position?: number }
export interface ListItem {
  id: string; slug: string; kind: Kind; craft: string | null; title: string; status: Status; accent: string | null; team_mode: string;
  mark: string | null; tagline: string | null; group: string | null; season: string | null; signed_up: number; teams: number; entries: number;
  dates: DateRow[]; winner_line: string | null; year: string | null;
}
export interface Brief {
  mark?: string; mark2?: string; season?: string; tagline?: string; lede?: string; land?: string; length_label?: string;
  sealed?: { k: string; v: string | null; sealed?: boolean }[]; elements?: any[]; elements_note?: string; seal_note?: string; brief_line?: string;
  rules?: [string, string][]; spec?: [string, string][]; prizes?: [string, string][]; fees?: [string, string][];
  draw?: { label: string; note?: string; options: string[] }; timeline?: { when: string; what: string; note?: string }[];
  roles?: string[]; checklist?: string[]; checks?: string[]; rights?: string; casting_pool?: boolean; blind?: boolean;
  entry_fields?: { key: string; label: string; hint?: string }[]; uploads?: { kind: string; label: string; hint?: string; main?: boolean }[];
  screening?: { title: string; when: string; blocks: [string, string, string][] }; vote_note?: string; fest?: string; year?: string;
  word?: string; team_word?: string; crew_word?: string; material?: any; stats?: [string, string][]; art?: string; font?: string;
  ai_question?: string | null; ai_options?: string[] | null; group?: string; craft_name?: string; state_label?: string; next_label?: string;
  coming_soon?: boolean; winner_line?: string; top?: string; watch?: string;
}
export interface Windows { signupOpen: boolean; promptRevealed: boolean; uploadOpen: boolean; isLate: boolean; afterDeadline: boolean; votingOpen: boolean; judgingOpen: boolean; winnersOut: boolean }
export interface Detail {
  challenge: { id: string; slug: string; kind: Kind; craft: string | null; title: string; status: Status; team_mode: string; max_team: number | null;
    feedback_shared: boolean; votes_per_member: number; late_grace_min: number; accent: string | null; brief: Brief };
  dates: DateRow[]; criteria: { key: string; label: string; weight: number }[];
  stats: { signed_up: number; teams: number; looking: number; entries: number }; modules: Modules; windows: Windows;
  me: null | { user_id: string; registered: boolean; role: string | null; judge: boolean; organizer: boolean; teams: { id: string; name: string; lead_user_id: string; role: string; status: string }[] };
  awards: { id: string; name: string; tier: 'gold' | 'silver' | 'bronze'; style: 'crest' | 'classic'; entry_title: string; team_name: string | null; by_name: string | null }[];
  now: string;
}
export interface Person { user_id: string; display_name: string; avatar_url: string | null }
