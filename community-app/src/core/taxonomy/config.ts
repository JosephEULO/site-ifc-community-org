/**
 * Professional profile taxonomy (doc 02, "Professional profile categories and role selection").
 * Categories organize presentation only: they are not membership tiers and never affect Lab access.
 *
 * This is configuration, not UI code. To add a discipline, add entries here (later: the admin
 * taxonomy editor). Screens read from these lists and need no changes.
 * DRAFT role list approved as a starting point on 2026-11-11; Joey may edit it.
 */

export interface ProfileCategory {
  id: string;
  label: string;
  description: string;
  /** CSS color token used for the category accent. */
  accentVar: string;
  order: number;
  active: boolean;
}

export interface ProfessionalRole {
  id: string;
  label: string;
  categoryId: string;
  aliases: string[];
  /** Portfolio section ids this role exposes (milestone 2). */
  portfolioSections: string[];
  active: boolean;
  /** Titles a member may choose to show for this role. It stays one role for search and filters. */
  displayLabels?: string[];
  /** Crew department this role sits in (Joey, 2026-11-11). Roles outside his departments have none. */
  department?: string;
}

export interface Department {
  id: string;
  label: string;
  order: number;
}

/** Crew departments, in Joey's order (2026-11-11). A role keeps its category; the department groups it. */
export const departments: Department[] = [
  { id: 'directing', label: 'Directing', order: 1 },
  { id: 'producing', label: 'Producing', order: 2 },
  { id: 'writing', label: 'Writing', order: 3 },
  { id: 'camera', label: 'Camera', order: 4 },
  { id: 'lighting-grip', label: 'Lighting & Grip', order: 5 },
  { id: 'sound', label: 'Sound', order: 6 },
  { id: 'post', label: 'Post', order: 7 },
  // Joey: art, costume and makeup roles "go under artists" (2026-11-11). They stay in the Artist category.
  { id: 'art', label: 'Art Department', order: 8 },
  // Joey, Nov 16: Hair & Makeup and Wardrobe are separate departments, each with its own icon.
  { id: 'hair-makeup', label: 'Hair & Makeup', order: 9 },
  { id: 'wardrobe', label: 'Wardrobe', order: 10 },
];

export const categories: ProfileCategory[] = [
  { id: 'actor', label: 'Actor', description: 'Performers on screen, stage and mic.', accentVar: '--color-cat-actor', order: 1, active: true },
  { id: 'artist', label: 'Artist', description: 'Writers, composers, designers and visual artists.', accentVar: '--color-cat-artist', order: 2, active: true },
  { id: 'filmmaker', label: 'Filmmaker', description: 'Directors, producers and production crew.', accentVar: '--color-cat-filmmaker', order: 3, active: true },
];

const r = (id: string, label: string, categoryId: string, portfolioSections: string[], aliases: string[] = []): ProfessionalRole => ({
  id, label, categoryId, portfolioSections, aliases, active: true,
});

/** A filmmaker role in one of the crew departments. */
const crew = (department: string, id: string, label: string, portfolioSections: string[], aliases: string[] = []): ProfessionalRole => ({
  ...r(id, label, 'filmmaker', portfolioSections, aliases), department,
});

export const roles: ProfessionalRole[] = [
  // Actor
  // One Actor role; each member chooses whether it shows as Actor or Actress (Joey, 2026-11-11).
  { ...r('actor', 'Actor', 'actor', ['headshots', 'acting-reel', 'acting-credits', 'special-skills'], ['performer', 'actress']), displayLabels: ['Actor', 'Actress'] },
  r('voice-actor', 'Voice Actor', 'actor', ['audio-samples', 'acting-credits', 'special-skills'], ['voiceover', 'vo']),
  r('stunt-performer', 'Stunt Performer', 'actor', ['headshots', 'acting-reel', 'special-skills'], ['stunts']),
  // Two roles since 2026-11-12 (Joey); they used to be one, "Dancer or Movement Artist".
  r('dancer', 'Dancer', 'actor', ['headshots', 'acting-reel', 'special-skills'], ['dance', 'choreography', 'dancer or movement artist']),
  r('movement-artist', 'Movement Artist', 'actor', ['headshots', 'acting-reel', 'special-skills'], ['movement', 'physical theatre', 'creature performer', 'dancer or movement artist']),
  r('host', 'Host or Presenter', 'actor', ['headshots', 'acting-reel'], ['presenter', 'mc']),
  r('background', 'Background Performer', 'actor', ['headshots'], ['extra']),
  // Artist
  // Screenwriter and Composer stay Artists but also sit in the Writing and Sound departments.
  { ...r('screenwriter', 'Screenwriter', 'artist', ['writing-samples', 'filmography'], ['writer', 'scriptwriter']), department: 'writing' },
  { ...r('writer', 'Writer', 'artist', ['writing-samples'], ['author', 'playwright']), department: 'writing' }, // Writing department, Joey 2026-11-12
  { ...r('composer', 'Composer', 'artist', ['audio-samples', 'production-credits'], ['score', 'music']), department: 'sound' },
  r('musician', 'Musician', 'artist', ['audio-samples'], ['music']),
  r('photographer', 'Photographer', 'artist', ['gallery', 'equipment'], ['stills', 'photography']),
  r('illustrator', 'Illustrator or Storyboard Artist', 'artist', ['gallery'], ['storyboards']),
  r('animator', 'Animator', 'artist', ['demo-reel', 'gallery'], ['animation']),
  // Art, costume and makeup (Joey, 2026-11-11): Artist category. Since Nov 16, three departments: Art, Wardrobe, Hair & Makeup.
  { ...r('production-designer', 'Production Designer', 'artist', ['gallery', 'production-credits'], ['set design']), department: 'art' },
  { ...r('art-director', 'Art Director', 'artist', ['gallery', 'production-credits'], ['art department']), department: 'art' },
  { ...r('set-decorator', 'Set Decorator', 'artist', ['gallery', 'production-credits'], ['set dresser', 'set dec']), department: 'art' },
  { ...r('props', 'Props', 'artist', ['gallery', 'production-credits'], ['prop master', 'props master', 'props maker']), department: 'art' },
  { ...r('costume-designer', 'Costume Designer', 'artist', ['gallery', 'production-credits']), department: 'wardrobe' },
  { ...r('wardrobe', 'Wardrobe', 'artist', ['gallery', 'production-credits'], ['wardrobe supervisor', 'costumer', 'dresser']), department: 'wardrobe' },
  // Keeps the old "Makeup Artist" id so current profiles still match.
  { ...r('makeup-artist', 'Hair & Makeup', 'artist', ['gallery', 'production-credits'], ['hair and makeup', 'makeup artist', 'mua', 'hair stylist', 'hmu']), department: 'hair-makeup' },
  { ...r('sfx-makeup', 'SFX Makeup', 'artist', ['gallery', 'production-credits'], ['special effects makeup', 'prosthetics']), department: 'hair-makeup' },
  // Filmmaker, by department (Joey, 2026-11-11). Existing ids are kept so current profiles still match.
  // Directing
  crew('directing', 'director', 'Director', ['filmography', 'demo-reel'], ['filmmaker']),
  crew('directing', 'assistant-director', 'Assistant Director', ['production-credits'], ['ad', '1st ad', '2nd ad']),
  crew('directing', 'casting-director', 'Casting Director', ['production-credits'], ['casting']),
  crew('directing', 'script-supervisor', 'Script Supervisor', ['production-credits'], ['scripty', 'continuity']),
  // Producing
  crew('producing', 'producer', 'Producer', ['filmography', 'production-credits']),
  crew('producing', 'executive-producer', 'Executive Producer', ['filmography', 'production-credits'], ['ep', 'exec producer']),
  crew('producing', 'line-producer', 'Line Producer', ['production-credits']),
  crew('producing', 'location-manager', 'Location Manager', ['production-credits', 'gallery'], ['locations', 'location scout']),
  crew('producing', 'production-manager', 'Production Manager', ['production-credits'], ['upm', 'pm']),
  crew('producing', 'production-coordinator', 'Production Coordinator', ['production-credits'], ['poc', 'coordinator']),
  crew('producing', 'production-assistant', 'Production Assistant', ['production-credits'], ['pa', 'set pa']),
  // Above-the-Line roles from Joey's Discover mockup (2026-11-16).
  crew('producing', 'showrunner', 'Creator / Showrunner', ['filmography', 'production-credits'], ['creator', 'showrunner', 'series creator']),
  crew('producing', 'development', 'Development', ['production-credits', 'writing-samples'], ['development producer', 'development executive', 'script development', 'story development', 'packaging']),
  // Writing
  crew('writing', 'story-editor', 'Story Editor', ['writing-samples', 'production-credits'], ['script editor']),
  // Camera
  crew('camera', 'cinematographer', 'Cinematographer', ['demo-reel', 'production-credits', 'equipment'], ['cinematography']),
  crew('camera', 'dop', 'DoP', ['demo-reel', 'production-credits', 'equipment'], ['dp', 'director of photography']),
  crew('camera', 'camera-operator', 'Camera Operator', ['demo-reel', 'production-credits', 'equipment'], ['camera op', 'camera']),
  crew('camera', 'first-ac', '1st AC', ['production-credits', 'equipment'], ['first ac', 'focus puller', '1st assistant camera']),
  crew('camera', 'second-ac', '2nd AC', ['production-credits', 'equipment'], ['second ac', 'clapper loader', '2nd assistant camera']),
  crew('camera', 'dit', 'DIT', ['production-credits', 'equipment'], ['digital imaging technician', 'data wrangler']),
  crew('camera', 'drone-operator', 'Drone Operator', ['demo-reel', 'equipment'], ['drone', 'aerial', 'uav']),
  crew('camera', 'steadicam-operator', 'Steadicam Operator', ['demo-reel', 'production-credits', 'equipment'], ['steadicam', 'gimbal']),
  crew('camera', 'bts-photographer', 'BTS Photographer', ['gallery', 'production-credits'], ['bts', 'set photographer', 'unit stills']),
  // Lighting & Grip
  crew('lighting-grip', 'gaffer', 'Gaffer', ['production-credits', 'equipment'], ['lighting', 'chief lighting technician']),
  crew('lighting-grip', 'best-boy', 'Best Boy', ['production-credits', 'equipment'], ['best boy electric', 'best boy grip']),
  crew('lighting-grip', 'key-grip', 'Key Grip', ['production-credits', 'equipment']),
  crew('lighting-grip', 'grip', 'Grip', ['production-credits', 'equipment'], ['dolly grip']),
  // Sound (Composer above also sits here). The old "Sound Designer or Mixer" role keeps its id as Sound Designer.
  crew('sound', 'production-sound-mixer', 'Production Sound Mixer', ['production-credits', 'equipment', 'audio-samples'], ['sound mixer', 'location sound', 'mixer']),
  crew('sound', 'boom-operator', 'Boom Operator', ['production-credits', 'equipment'], ['boom', 'boom op']),
  crew('sound', 'sound', 'Sound Designer', ['audio-samples', 'production-credits', 'equipment'], ['audio', 'sound design', 'foley']),
  crew('sound', 're-recording-mixer', 'Re-recording Mixer', ['audio-samples', 'production-credits'], ['dubbing mixer', 'post mixer']),
  // Post
  crew('post', 'editor', 'Editor', ['demo-reel', 'production-credits'], ['post', 'cutter']),
  crew('post', 'assistant-editor', 'Assistant Editor', ['production-credits'], ['ae']),
  crew('post', 'colorist', 'Colorist', ['demo-reel', 'production-credits'], ['color grade']),
  crew('post', 'vfx-artist', 'VFX Artist', ['demo-reel', 'production-credits'], ['visual effects', 'compositor']),
  crew('post', 'motion-graphics', 'Motion Graphics', ['demo-reel', 'gallery'], ['motion designer', 'mograph']),
];

/**
 * ROLES-002 (owner, Dec 20, 2026: categories "for people that will be fans of film, sponsors and such"; chosen: Film Lover,
 * Sponsor, Supporter, Industry, Learning). Behind the switch role_categories_v2, which starts off: while it is off these
 * categories and roles are left out of the live lists (index.ts applyRoleCategoriesV2), so every screen is as before.
 * They have no crew department, so the picker shows each category as one list. Their accents reuse the three existing
 * category colours (already checked for contrast in both themes). The data service has the same rows
 * (migration 0067_role_categories_v2.sql).
 */
export const ROLE_CATEGORIES_V2_SWITCH = 'role_categories_v2';

export const categoriesV2: ProfileCategory[] = [
  { id: 'film-lover', label: 'Film Lover', description: 'Fans, festival-goers, critics, podcasters and film club hosts.', accentVar: '--color-cat-actor', order: 4, active: true },
  { id: 'sponsor', label: 'Sponsor', description: 'Sponsors, brand partners and investors who back independent film.', accentVar: '--color-cat-filmmaker', order: 5, active: true },
  { id: 'supporter', label: 'Supporter', description: 'Donors, patrons, venue and location owners and volunteers.', accentVar: '--color-cat-actor', order: 6, active: true },
  { id: 'industry', label: 'Industry', description: 'Agents, managers, casting, distribution, festivals, publicity and sales.', accentVar: '--color-cat-filmmaker', order: 7, active: true },
  { id: 'learning', label: 'Learning', description: 'Students, teachers, mentors and aspiring filmmakers.', accentVar: '--color-cat-artist', order: 8, active: true },
];

export const rolesV2: ProfessionalRole[] = [
  // Film Lover
  r('film-fan', 'Film Fan', 'film-lover', [], ['fan', 'cinephile', 'movie lover', 'film lover']),
  r('festival-goer', 'Festival-goer', 'film-lover', [], ['festival goer', 'festivals']),
  r('critic', 'Critic or Reviewer', 'film-lover', ['writing-samples'], ['critic', 'reviewer', 'film critic', 'film reviewer']),
  r('podcaster', 'Podcaster', 'film-lover', ['audio-samples'], ['podcast', 'podcast host']),
  r('film-club-host', 'Film Club Host', 'film-lover', [], ['film club', 'film society', 'screening host']),
  // Sponsor
  r('sponsor', 'Sponsor', 'sponsor', [], ['sponsorship']),
  r('brand-partner', 'Brand Partner', 'sponsor', [], ['brand', 'partner', 'brand partnership']),
  r('investor', 'Investor', 'sponsor', [], ['financier', 'film finance', 'backer']),
  // Supporter
  r('donor', 'Donor or Patron', 'supporter', [], ['donor', 'patron', 'philanthropist']),
  r('venue-owner', 'Venue or Location Owner', 'supporter', ['gallery'], ['venue', 'location owner', 'property owner', 'cinema owner']),
  r('volunteer', 'Volunteer', 'supporter', [], ['volunteering']),
  // Industry (Casting Director is not repeated: the existing casting-director role is linked into this list, see categoryLinks)
  r('agent-manager', 'Agent or Manager', 'industry', [], ['agent', 'manager', 'talent agent', 'talent manager', 'literary agent']),
  r('distributor', 'Distributor', 'industry', [], ['distribution', 'film distributor']),
  r('festival-programmer', 'Festival Programmer', 'industry', [], ['programmer', 'festival director', 'curator']),
  r('publicist', 'Publicist', 'industry', [], ['pr', 'publicity', 'press']),
  r('sales-agent', 'Sales Agent', 'industry', [], ['sales', 'international sales', 'sales agency']),
  // Learning (the website's "Student / Emerging" choice links to Student)
  r('student', 'Student', 'learning', [], ['film student', 'emerging', 'student / emerging']),
  r('film-teacher', 'Film Teacher or Educator', 'learning', [], ['teacher', 'educator', 'film teacher', 'professor', 'instructor']),
  r('mentor', 'Mentor', 'learning', [], ['mentoring', 'coach']),
  r('aspiring-filmmaker', 'Aspiring Filmmaker', 'learning', [], ['aspiring', 'beginner', 'emerging filmmaker', 'new filmmaker']),
];

/**
 * Existing roles also listed under another category, so nothing is defined twice: the role keeps its one id and its own
 * category (Casting Director stays Filmmaker › Directing) and is offered in the linked category's list too.
 */
export const categoryLinks: Record<string, string[]> = {
  industry: ['casting-director'],
};

export const MAX_ROLES = 3;

/**
 * Portfolio section definitions. Each section lists its fields and a layout; a generic renderer
 * draws any section from this data, so new sections and fields need no new screens.
 */
/** 'video' is a YouTube or Vimeo link shown as a player (Joey, 2026-11-12); only Super Admins may upload a file. */
export type FieldType = 'text' | 'longText' | 'url' | 'year' | 'select' | 'media' | 'video';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: string[];
  placeholder?: string;
  /** Shown only while photo uploads are on (switch headshot_uploads): a field that belongs beside a real photo. */
  uploadsOnly?: boolean;
}

/** How a section is drawn. Add a layout here and a renderer in features/profiles/portfolio. */
export type SectionLayout = 'media-grid' | 'reel' | 'credits' | 'samples' | 'chips';

export interface PortfolioSectionDef {
  id: string;
  label: string;
  description: string;
  layout: SectionLayout;
  fields: FieldDef[];
  maxItems: number;
}

const credit = (roleLabel: string): FieldDef[] => [
  { key: 'title', label: 'Title', type: 'text', required: true, placeholder: 'Project title' },
  { key: 'role', label: roleLabel, type: 'text', required: true },
  { key: 'year', label: 'Year', type: 'year' },
  { key: 'note', label: 'Director, festival or link', type: 'text' },
];

/** Several reels per section, side by side (Joey, 2026-11-12). */
export const REEL_MAX = 6;

export const portfolioSections: PortfolioSectionDef[] = [
  { id: 'headshots', label: 'Headshots', description: 'Current headshots with photographer credit.', layout: 'media-grid', maxItems: 6,
    fields: [{ key: 'media', label: 'Image', type: 'media', required: true }, { key: 'photographer', label: 'Photographer', type: 'text', placeholder: 'Who took the photo', uploadsOnly: true },
      { key: 'caption', label: 'Photographer or caption', type: 'text' }] },
  { id: 'acting-reel', label: 'Acting reel', description: 'Reels from YouTube or Vimeo, shown side by side.', layout: 'reel', maxItems: REEL_MAX,
    fields: [{ key: 'video', label: 'Video link', type: 'video', placeholder: 'https://youtube.com/watch?v=…' }, { key: 'title', label: 'Title', type: 'text', required: true }, { key: 'length', label: 'Length', type: 'text', placeholder: '1:30' }] },
  { id: 'acting-credits', label: 'Acting credits', description: 'Production, role, director and year.', layout: 'credits', maxItems: 20, fields: credit('Character or role') },
  { id: 'special-skills', label: 'Special skills', description: 'Accents, languages, combat, instruments.', layout: 'chips', maxItems: 20,
    fields: [{ key: 'item', label: 'Skill', type: 'text', required: true }] },
  { id: 'filmography', label: 'Filmography', description: 'Titles, years, roles and festivals.', layout: 'credits', maxItems: 30, fields: credit('Role on the film') },
  { id: 'production-credits', label: 'Production credits', description: 'Title, department, position and year.', layout: 'credits', maxItems: 30, fields: credit('Position') },
  { id: 'demo-reel', label: 'Demo reel', description: 'Craft reels from YouTube or Vimeo, shown side by side.', layout: 'reel', maxItems: REEL_MAX,
    fields: [{ key: 'video', label: 'Video link', type: 'video', placeholder: 'https://youtube.com/watch?v=…' }, { key: 'title', label: 'Title', type: 'text', required: true }, { key: 'length', label: 'Length', type: 'text', placeholder: '2:00' }] },
  { id: 'writing-samples', label: 'Writing samples', description: 'Title, logline, format and page count.', layout: 'samples', maxItems: 10,
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true },
      { key: 'format', label: 'Format', type: 'select', options: ['Feature', 'Short', 'Pilot', 'Play', 'Other'] },
      { key: 'detail', label: 'Logline', type: 'longText' },
      { key: 'meta', label: 'Pages', type: 'text', placeholder: '12 pages' },
    ] },
  { id: 'audio-samples', label: 'Audio samples', description: 'Tracks, voice samples or mixes.', layout: 'samples', maxItems: 10,
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true },
      { key: 'format', label: 'Type', type: 'select', options: ['Score', 'Song', 'Voice sample', 'Mix', 'Sound design'] },
      { key: 'detail', label: 'Notes', type: 'longText' },
      { key: 'meta', label: 'Length', type: 'text', placeholder: '0:45' },
    ] },
  { id: 'gallery', label: 'Gallery', description: 'Images with captions.', layout: 'media-grid', maxItems: 12,
    fields: [{ key: 'media', label: 'Image', type: 'media', required: true }, { key: 'caption', label: 'Caption', type: 'text' }] },
  { id: 'equipment', label: 'Equipment', description: 'Gear you own or bring to set.', layout: 'chips', maxItems: 30,
    fields: [{ key: 'item', label: 'Item', type: 'text', required: true }] },
];

/**
 * What a video in Featured Work can be (Joseph, Dec 31, 2026; switch video_types): saved in English beside the video, shown in
 * the reader's language. The reels follow the roles above; a member can also write their own, up to VIDEO_KIND_MAX characters.
 */
export const VIDEO_KINDS: readonly string[] = [
  'Demo reel', 'Acting reel', 'Edit reel', 'Directing reel', 'Cinematography reel',
  'Camera reel', 'Steadicam reel', 'Drone reel', 'Color reel', 'VFX reel',
  'Motion graphics reel', 'Animation reel', 'Sound reel', 'Music reel', 'Commercial reel',
  'Hosting reel', 'Voice-over reel', 'Stunt reel', 'Dance reel', 'Short film',
  'Scene', 'Trailer', 'Music video', 'Commercial', 'Behind the scenes',
];
export const VIDEO_KIND_MAX = 40;
