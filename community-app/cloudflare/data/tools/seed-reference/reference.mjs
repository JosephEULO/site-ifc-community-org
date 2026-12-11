// Reference rows for a FRESH dev D1 database: the role list, departments, role categories, the Lounge and the Lab,
// the starting module tiers, tier prices and resource categories, as Supabase's migrations leave them on a fresh install
// (later migrations followed). Rows are written as Supabase gives them (lists as arrays, true/false) and go through the
// data move's own translation (tools/move-data/lib.mjs translateRow), so the D1 shapes match what a move would load.
//
// Staging and production never use this: they get these rows, as the community has edited them, from the data move.
// Sources:
//   20261112100300_reference_data            role_categories, departments, roles, module_access, the Lounge and the Lab,
//                                            and each Space's activity / events / members_list switches
//   20261114110000_roles_cinematographer_dop  Cinematographer renamed (aliases 'cinematography'), DoP added
//   20261116120000_roles_above_the_line       Creator / Showrunner and Development added
//   20261117740000_split_hair_makeup_wardrobe 'art' renamed Art Department; Hair & Makeup and Wardrobe departments,
//                                            costume-designer and wardrobe -> wardrobe, makeup-artist and sfx-makeup -> hair-makeup
//   20261113120000_community_features         resources tier, resource categories
//   20261113130000_community_features_two     jobs, rough_cuts, screening tiers
//   20261113140000_ai_guide_live              live tier, the live-replays resource category
//   20261113100000_memberships_payments       tier prices
import { schema, translateRow, sqlLiteral } from '../move-data/lib.mjs';

export const ROLE_CATEGORIES = [
  { id: 'actor', label: 'Actor', description: 'Performers on screen, stage and mic.', sort_order: 1, active: true },
  { id: 'artist', label: 'Artist', description: 'Writers, composers, designers and visual artists.', sort_order: 2, active: true },
  { id: 'filmmaker', label: 'Filmmaker', description: 'Directors, producers and production crew.', sort_order: 3, active: true },
];

export const DEPARTMENTS = [
  { id: 'directing', label: 'Directing', sort_order: 1 },
  { id: 'producing', label: 'Producing', sort_order: 2 },
  { id: 'writing', label: 'Writing', sort_order: 3 },
  { id: 'camera', label: 'Camera', sort_order: 4 },
  { id: 'lighting-grip', label: 'Lighting & Grip', sort_order: 5 },
  { id: 'sound', label: 'Sound', sort_order: 6 },
  { id: 'post', label: 'Post', sort_order: 7 },
  { id: 'art', label: 'Art Department', sort_order: 8 },
  { id: 'hair-makeup', label: 'Hair & Makeup', sort_order: 9 },
  { id: 'wardrobe', label: 'Wardrobe', sort_order: 10 },
];

export const ROLES = [
  {id: 'actor', label: 'Actor', category_id: 'actor', department_id: null, aliases: ['performer', 'actress'], display_labels: ['Actor', 'Actress'], portfolio_sections: ['headshots', 'acting-reel', 'acting-credits', 'special-skills'], active: true},
  {id: 'voice-actor', label: 'Voice Actor', category_id: 'actor', department_id: null, aliases: ['voiceover', 'vo'], display_labels: [], portfolio_sections: ['audio-samples', 'acting-credits', 'special-skills'], active: true},
  {id: 'stunt-performer', label: 'Stunt Performer', category_id: 'actor', department_id: null, aliases: ['stunts'], display_labels: [], portfolio_sections: ['headshots', 'acting-reel', 'special-skills'], active: true},
  {id: 'dancer', label: 'Dancer', category_id: 'actor', department_id: null, aliases: ['dance', 'choreography', 'dancer or movement artist'], display_labels: [], portfolio_sections: ['headshots', 'acting-reel', 'special-skills'], active: true},
  {id: 'movement-artist', label: 'Movement Artist', category_id: 'actor', department_id: null, aliases: ['movement', 'physical theatre', 'creature performer', 'dancer or movement artist'], display_labels: [], portfolio_sections: ['headshots', 'acting-reel', 'special-skills'], active: true},
  {id: 'host', label: 'Host or Presenter', category_id: 'actor', department_id: null, aliases: ['presenter', 'mc'], display_labels: [], portfolio_sections: ['headshots', 'acting-reel'], active: true},
  {id: 'background', label: 'Background Performer', category_id: 'actor', department_id: null, aliases: ['extra'], display_labels: [], portfolio_sections: ['headshots'], active: true},
  {id: 'screenwriter', label: 'Screenwriter', category_id: 'artist', department_id: 'writing', aliases: ['writer', 'scriptwriter'], display_labels: [], portfolio_sections: ['writing-samples', 'filmography'], active: true},
  {id: 'writer', label: 'Writer', category_id: 'artist', department_id: 'writing', aliases: ['author', 'playwright'], display_labels: [], portfolio_sections: ['writing-samples'], active: true},
  {id: 'composer', label: 'Composer', category_id: 'artist', department_id: 'sound', aliases: ['score', 'music'], display_labels: [], portfolio_sections: ['audio-samples', 'production-credits'], active: true},
  {id: 'musician', label: 'Musician', category_id: 'artist', department_id: null, aliases: ['music'], display_labels: [], portfolio_sections: ['audio-samples'], active: true},
  {id: 'photographer', label: 'Photographer', category_id: 'artist', department_id: null, aliases: ['stills', 'photography'], display_labels: [], portfolio_sections: ['gallery', 'equipment'], active: true},
  {id: 'illustrator', label: 'Illustrator or Storyboard Artist', category_id: 'artist', department_id: null, aliases: ['storyboards'], display_labels: [], portfolio_sections: ['gallery'], active: true},
  {id: 'animator', label: 'Animator', category_id: 'artist', department_id: null, aliases: ['animation'], display_labels: [], portfolio_sections: ['demo-reel', 'gallery'], active: true},
  {id: 'production-designer', label: 'Production Designer', category_id: 'artist', department_id: 'art', aliases: ['set design'], display_labels: [], portfolio_sections: ['gallery', 'production-credits'], active: true},
  {id: 'art-director', label: 'Art Director', category_id: 'artist', department_id: 'art', aliases: ['art department'], display_labels: [], portfolio_sections: ['gallery', 'production-credits'], active: true},
  {id: 'set-decorator', label: 'Set Decorator', category_id: 'artist', department_id: 'art', aliases: ['set dresser', 'set dec'], display_labels: [], portfolio_sections: ['gallery', 'production-credits'], active: true},
  {id: 'props', label: 'Props', category_id: 'artist', department_id: 'art', aliases: ['prop master', 'props master', 'props maker'], display_labels: [], portfolio_sections: ['gallery', 'production-credits'], active: true},
  {id: 'costume-designer', label: 'Costume Designer', category_id: 'artist', department_id: 'wardrobe', aliases: [], display_labels: [], portfolio_sections: ['gallery', 'production-credits'], active: true},
  {id: 'wardrobe', label: 'Wardrobe', category_id: 'artist', department_id: 'wardrobe', aliases: ['wardrobe supervisor', 'costumer', 'dresser'], display_labels: [], portfolio_sections: ['gallery', 'production-credits'], active: true},
  {id: 'makeup-artist', label: 'Hair & Makeup', category_id: 'artist', department_id: 'hair-makeup', aliases: ['hair and makeup', 'makeup artist', 'mua', 'hair stylist', 'hmu'], display_labels: [], portfolio_sections: ['gallery', 'production-credits'], active: true},
  {id: 'sfx-makeup', label: 'SFX Makeup', category_id: 'artist', department_id: 'hair-makeup', aliases: ['special effects makeup', 'prosthetics'], display_labels: [], portfolio_sections: ['gallery', 'production-credits'], active: true},
  {id: 'director', label: 'Director', category_id: 'filmmaker', department_id: 'directing', aliases: ['filmmaker'], display_labels: [], portfolio_sections: ['filmography', 'demo-reel'], active: true},
  {id: 'assistant-director', label: 'Assistant Director', category_id: 'filmmaker', department_id: 'directing', aliases: ['ad', '1st ad', '2nd ad'], display_labels: [], portfolio_sections: ['production-credits'], active: true},
  {id: 'casting-director', label: 'Casting Director', category_id: 'filmmaker', department_id: 'directing', aliases: ['casting'], display_labels: [], portfolio_sections: ['production-credits'], active: true},
  {id: 'script-supervisor', label: 'Script Supervisor', category_id: 'filmmaker', department_id: 'directing', aliases: ['scripty', 'continuity'], display_labels: [], portfolio_sections: ['production-credits'], active: true},
  {id: 'producer', label: 'Producer', category_id: 'filmmaker', department_id: 'producing', aliases: [], display_labels: [], portfolio_sections: ['filmography', 'production-credits'], active: true},
  {id: 'executive-producer', label: 'Executive Producer', category_id: 'filmmaker', department_id: 'producing', aliases: ['ep', 'exec producer'], display_labels: [], portfolio_sections: ['filmography', 'production-credits'], active: true},
  {id: 'line-producer', label: 'Line Producer', category_id: 'filmmaker', department_id: 'producing', aliases: [], display_labels: [], portfolio_sections: ['production-credits'], active: true},
  {id: 'location-manager', label: 'Location Manager', category_id: 'filmmaker', department_id: 'producing', aliases: ['locations', 'location scout'], display_labels: [], portfolio_sections: ['production-credits', 'gallery'], active: true},
  {id: 'production-manager', label: 'Production Manager', category_id: 'filmmaker', department_id: 'producing', aliases: ['upm', 'pm'], display_labels: [], portfolio_sections: ['production-credits'], active: true},
  {id: 'production-coordinator', label: 'Production Coordinator', category_id: 'filmmaker', department_id: 'producing', aliases: ['poc', 'coordinator'], display_labels: [], portfolio_sections: ['production-credits'], active: true},
  {id: 'production-assistant', label: 'Production Assistant', category_id: 'filmmaker', department_id: 'producing', aliases: ['pa', 'set pa'], display_labels: [], portfolio_sections: ['production-credits'], active: true},
  {id: 'story-editor', label: 'Story Editor', category_id: 'filmmaker', department_id: 'writing', aliases: ['script editor'], display_labels: [], portfolio_sections: ['writing-samples', 'production-credits'], active: true},
  {id: 'cinematographer', label: 'Cinematographer', category_id: 'filmmaker', department_id: 'camera', aliases: ['cinematography'], display_labels: [], portfolio_sections: ['demo-reel', 'production-credits', 'equipment'], active: true},
  {id: 'camera-operator', label: 'Camera Operator', category_id: 'filmmaker', department_id: 'camera', aliases: ['camera op', 'camera'], display_labels: [], portfolio_sections: ['demo-reel', 'production-credits', 'equipment'], active: true},
  {id: 'first-ac', label: '1st AC', category_id: 'filmmaker', department_id: 'camera', aliases: ['first ac', 'focus puller', '1st assistant camera'], display_labels: [], portfolio_sections: ['production-credits', 'equipment'], active: true},
  {id: 'second-ac', label: '2nd AC', category_id: 'filmmaker', department_id: 'camera', aliases: ['second ac', 'clapper loader', '2nd assistant camera'], display_labels: [], portfolio_sections: ['production-credits', 'equipment'], active: true},
  {id: 'dit', label: 'DIT', category_id: 'filmmaker', department_id: 'camera', aliases: ['digital imaging technician', 'data wrangler'], display_labels: [], portfolio_sections: ['production-credits', 'equipment'], active: true},
  {id: 'drone-operator', label: 'Drone Operator', category_id: 'filmmaker', department_id: 'camera', aliases: ['drone', 'aerial', 'uav'], display_labels: [], portfolio_sections: ['demo-reel', 'equipment'], active: true},
  {id: 'steadicam-operator', label: 'Steadicam Operator', category_id: 'filmmaker', department_id: 'camera', aliases: ['steadicam', 'gimbal'], display_labels: [], portfolio_sections: ['demo-reel', 'production-credits', 'equipment'], active: true},
  {id: 'bts-photographer', label: 'BTS Photographer', category_id: 'filmmaker', department_id: 'camera', aliases: ['bts', 'set photographer', 'unit stills'], display_labels: [], portfolio_sections: ['gallery', 'production-credits'], active: true},
  {id: 'gaffer', label: 'Gaffer', category_id: 'filmmaker', department_id: 'lighting-grip', aliases: ['lighting', 'chief lighting technician'], display_labels: [], portfolio_sections: ['production-credits', 'equipment'], active: true},
  {id: 'best-boy', label: 'Best Boy', category_id: 'filmmaker', department_id: 'lighting-grip', aliases: ['best boy electric', 'best boy grip'], display_labels: [], portfolio_sections: ['production-credits', 'equipment'], active: true},
  {id: 'key-grip', label: 'Key Grip', category_id: 'filmmaker', department_id: 'lighting-grip', aliases: [], display_labels: [], portfolio_sections: ['production-credits', 'equipment'], active: true},
  {id: 'grip', label: 'Grip', category_id: 'filmmaker', department_id: 'lighting-grip', aliases: ['dolly grip'], display_labels: [], portfolio_sections: ['production-credits', 'equipment'], active: true},
  {id: 'production-sound-mixer', label: 'Production Sound Mixer', category_id: 'filmmaker', department_id: 'sound', aliases: ['sound mixer', 'location sound', 'mixer'], display_labels: [], portfolio_sections: ['production-credits', 'equipment', 'audio-samples'], active: true},
  {id: 'boom-operator', label: 'Boom Operator', category_id: 'filmmaker', department_id: 'sound', aliases: ['boom', 'boom op'], display_labels: [], portfolio_sections: ['production-credits', 'equipment'], active: true},
  {id: 'sound', label: 'Sound Designer', category_id: 'filmmaker', department_id: 'sound', aliases: ['audio', 'sound design', 'foley'], display_labels: [], portfolio_sections: ['audio-samples', 'production-credits', 'equipment'], active: true},
  {id: 're-recording-mixer', label: 'Re-recording Mixer', category_id: 'filmmaker', department_id: 'sound', aliases: ['dubbing mixer', 'post mixer'], display_labels: [], portfolio_sections: ['audio-samples', 'production-credits'], active: true},
  {id: 'editor', label: 'Editor', category_id: 'filmmaker', department_id: 'post', aliases: ['post', 'cutter'], display_labels: [], portfolio_sections: ['demo-reel', 'production-credits'], active: true},
  {id: 'assistant-editor', label: 'Assistant Editor', category_id: 'filmmaker', department_id: 'post', aliases: ['ae'], display_labels: [], portfolio_sections: ['production-credits'], active: true},
  {id: 'colorist', label: 'Colorist', category_id: 'filmmaker', department_id: 'post', aliases: ['color grade'], display_labels: [], portfolio_sections: ['demo-reel', 'production-credits'], active: true},
  {id: 'vfx-artist', label: 'VFX Artist', category_id: 'filmmaker', department_id: 'post', aliases: ['visual effects', 'compositor'], display_labels: [], portfolio_sections: ['demo-reel', 'production-credits'], active: true},
  {id: 'motion-graphics', label: 'Motion Graphics', category_id: 'filmmaker', department_id: 'post', aliases: ['motion designer', 'mograph'], display_labels: [], portfolio_sections: ['demo-reel', 'gallery'], active: true},
  {id: 'dop', label: 'DoP', category_id: 'filmmaker', department_id: 'camera', aliases: ['dp', 'director of photography'], display_labels: [], portfolio_sections: ['demo-reel', 'production-credits', 'equipment'], active: true},
  {id: 'showrunner', label: 'Creator / Showrunner', category_id: 'filmmaker', department_id: 'producing', aliases: ['creator', 'showrunner', 'series creator'], display_labels: [], portfolio_sections: ['filmography', 'production-credits'], active: true},
  {id: 'development', label: 'Development', category_id: 'filmmaker', department_id: 'producing', aliases: ['development producer', 'development executive', 'script development', 'story development', 'packaging'], display_labels: [], portfolio_sections: ['production-credits', 'writing-samples'], active: true},
];

/** The two Spaces every install has. Everyone joins the Lounge; the Lab is application-only. Their ids come from D1's
 *  default (a random uuid, as gen_random_uuid() gave on Supabase). */
export const SPACES = [
  { slug: 'lounge', name: 'Lounge', tagline: 'Everyone in the Collective, in one place.',
    description: 'The open room for every member: introductions, questions, wins and what you\'re making next.', visibility: 'public', kind: 'lounge', accent: 'tungsten' },
  { slug: 'lab', name: 'Indie Film Lab', tagline: 'Shoot with what you got.',
    description: 'Workshops, monthly challenges and Rough Cuts screenings for approved members.', visibility: 'application', kind: 'lab', accent: 'projector' },
];
/** Each of the two Spaces gets these switches, on. */
export const SPACE_MODULES = ['activity', 'events', 'members_list'];

export const MODULE_ACCESS = [
  { module_id: 'members', rule: { kind: 'min', tier: 'community', below: 'locked' } },
  { module_id: 'events', rule: { kind: 'min', tier: 'community', below: 'locked' } },
  { module_id: 'projects', rule: { kind: 'min', tier: 'storyteller', below: 'view' } },
  { module_id: 'talent', rule: { kind: 'min', tier: 'talent', below: 'view' } },
  { module_id: 'messages', rule: { kind: 'min', tier: 'community', below: 'locked' } },
  { module_id: 'resources', rule: { kind: 'min', tier: 'storyteller', below: 'view' } },
  { module_id: 'jobs', rule: { kind: 'min', tier: 'community', below: 'locked' } },
  { module_id: 'rough_cuts', rule: { kind: 'min', tier: 'community', below: 'locked' } },
  { module_id: 'screening', rule: { kind: 'min', tier: 'community', below: 'locked' } },
  { module_id: 'live', rule: { kind: 'min', tier: 'storyteller', below: 'locked' } },
];

export const TIER_PLANS = [
  { tier: 'storyteller', price_cents: 999 },
  { tier: 'talent', price_cents: 1999 },
  { tier: 'filmmaker', price_cents: 2999 },
  { tier: 'studio', price_cents: 4999 },
];

export const RESOURCE_CATEGORIES = [
  { id: 'agreements', label: 'Agreements and contracts', sort_order: 1 },
  { id: 'releases', label: 'Releases and permissions', sort_order: 2 },
  { id: 'call-sheets', label: 'Call sheets and schedules', sort_order: 3 },
  { id: 'budgets', label: 'Budgets', sort_order: 4 },
  { id: 'guides', label: 'Guides and checklists', sort_order: 5 },
  { id: 'templates', label: 'Templates', sort_order: 6 },
  { id: 'live-replays', label: 'Live replays', sort_order: 7 },
];

/** Tables this seed fills, parents first. A database that already has rows in any of them is not fresh. */
export const SEEDED_TABLES = ['role_categories', 'departments', 'roles', 'spaces', 'space_modules', 'module_access', 'tier_plans', 'resource_categories'];

const q = (n) => '"' + n.replace(/"/g, '""') + '"';
const tableOf = (name) => {
  const t = schema.tables.find((x) => x.name === name);
  if (!t) throw new Error(`${name} is not in the move schema`);
  return t;
};
function insert(name, rows) {
  const t = tableOf(name);
  const out = rows.map((r) => translateRow(t, r, { emails: new Map() }));
  const cols = Object.keys(out[0]);
  return `insert into ${q(name)} (${cols.map(q).join(', ')}) values\n  `
    + out.map((r) => '(' + cols.map((c) => sqlLiteral(r[c])).join(', ') + ')').join(',\n  ') + ';';
}

/** The seed as SQL statements, one per table, in an order that keeps every link valid. Needs migrations 0001 to 0007
 *  (module_access points at the community_modules rows 0007 adds). */
export function seedStatements() {
  return [
    insert('role_categories', ROLE_CATEGORIES),
    insert('departments', DEPARTMENTS),
    insert('roles', ROLES),
    insert('spaces', SPACES),
    `insert into "space_modules" ("space_id", "module_id", "enabled")\n  select s."id", m."column1", 1 from "spaces" s, (values ${SPACE_MODULES.map((m) => `(${sqlLiteral(m)})`).join(', ')}) m\n  where s."slug" in (${SPACES.map((s) => sqlLiteral(s.slug)).join(', ')});`,
    insert('module_access', MODULE_ACCESS),
    insert('tier_plans', TIER_PLANS),
    insert('resource_categories', RESOURCE_CATEGORIES),
  ];
}

/** The same as one SQL file (what `wrangler d1 execute --file` runs, all or nothing). No comments inside, so nothing
 *  can strip part of a value. */
export const seedSql = () => seedStatements().join('\n') + '\n';

/** One query that says whether a database is fresh enough to seed: no members, none of the seeded rows, and the
 *  module rows from 0007 that module_access needs. */
export function checkSql() {
  const counts = SEEDED_TABLES.map((n) => `(select count(*) from ${q(n)}) as ${q(n)}`);
  const ids = MODULE_ACCESS.map((m) => sqlLiteral(m.module_id)).join(', ');
  return `select (select count(*) from "profiles") as "profiles", ${counts.join(', ')}, `
    + `(select count(*) from "community_modules" where "id" in (${ids})) as "module_rows"`;
}

/** Problems that stop the seed, from checkSql's one row. Empty when the database is fresh. */
export function freshProblems(row, { allowMembers = false } = {}) {
  const problems = [];
  if (row.profiles > 0 && !allowMembers) problems.push(`it already has ${row.profiles} member account(s) (--allow-members if they are only test sign-ins)`);
  for (const n of SEEDED_TABLES) if (row[n] > 0) problems.push(`${n} already has ${row[n]} row(s)`);
  if (row.module_rows < MODULE_ACCESS.length) problems.push('the module rows are missing: apply the migrations first (0007_module_rows.sql)');
  return problems;
}
