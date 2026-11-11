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
}

export const categories: ProfileCategory[] = [
  { id: 'actor', label: 'Actor', description: 'Performers on screen, stage and mic.', accentVar: '--color-cat-actor', order: 1, active: true },
  { id: 'artist', label: 'Artist', description: 'Writers, composers, designers and visual artists.', accentVar: '--color-cat-artist', order: 2, active: true },
  { id: 'filmmaker', label: 'Filmmaker', description: 'Directors, producers and production crew.', accentVar: '--color-cat-filmmaker', order: 3, active: true },
];

const r = (id: string, label: string, categoryId: string, portfolioSections: string[], aliases: string[] = []): ProfessionalRole => ({
  id, label, categoryId, portfolioSections, aliases, active: true,
});

export const roles: ProfessionalRole[] = [
  // Actor
  // One Actor role; each member chooses whether it shows as Actor or Actress (Joey, 2026-11-11).
  { ...r('actor', 'Actor', 'actor', ['headshots', 'acting-reel', 'acting-credits', 'special-skills'], ['performer', 'actress']), displayLabels: ['Actor', 'Actress'] },
  r('voice-actor', 'Voice Actor', 'actor', ['audio-samples', 'acting-credits', 'special-skills'], ['voiceover', 'vo']),
  r('stunt-performer', 'Stunt Performer', 'actor', ['headshots', 'acting-reel', 'special-skills'], ['stunts']),
  r('dancer', 'Dancer or Movement Artist', 'actor', ['headshots', 'acting-reel', 'special-skills'], ['choreography', 'movement']),
  r('host', 'Host or Presenter', 'actor', ['headshots', 'acting-reel'], ['presenter', 'mc']),
  r('background', 'Background Performer', 'actor', ['headshots'], ['extra']),
  // Artist
  r('screenwriter', 'Screenwriter', 'artist', ['writing-samples', 'filmography'], ['writer', 'scriptwriter']),
  r('writer', 'Writer', 'artist', ['writing-samples'], ['author', 'playwright']),
  r('composer', 'Composer', 'artist', ['audio-samples', 'production-credits'], ['score', 'music']),
  r('musician', 'Musician', 'artist', ['audio-samples'], ['music']),
  r('photographer', 'Photographer', 'artist', ['gallery', 'equipment'], ['stills', 'photography']),
  r('illustrator', 'Illustrator or Storyboard Artist', 'artist', ['gallery'], ['storyboards']),
  r('animator', 'Animator', 'artist', ['demo-reel', 'gallery'], ['animation', 'motion graphics']),
  r('makeup-artist', 'Makeup Artist', 'artist', ['gallery', 'production-credits'], ['mua', 'sfx makeup']),
  r('costume-designer', 'Costume Designer', 'artist', ['gallery', 'production-credits'], ['wardrobe']),
  r('production-designer', 'Production Designer', 'artist', ['gallery', 'production-credits'], ['art director', 'set design']),
  // Filmmaker
  r('director', 'Director', 'filmmaker', ['filmography', 'demo-reel'], ['filmmaker']),
  r('producer', 'Producer', 'filmmaker', ['filmography', 'production-credits'], ['line producer', 'ep']),
  r('cinematographer', 'Cinematographer', 'filmmaker', ['demo-reel', 'production-credits', 'equipment'], ['dp', 'dop', 'camera']),
  r('editor', 'Editor', 'filmmaker', ['demo-reel', 'production-credits'], ['post', 'cutter']),
  r('sound', 'Sound Designer or Mixer', 'filmmaker', ['audio-samples', 'production-credits', 'equipment'], ['audio', 'boom', 'mixer']),
  r('colorist', 'Colorist', 'filmmaker', ['demo-reel', 'production-credits'], ['color grade']),
  r('gaffer', 'Gaffer', 'filmmaker', ['production-credits', 'equipment'], ['lighting', 'grip']),
  r('assistant-director', 'Assistant Director', 'filmmaker', ['production-credits'], ['ad', '1st ad']),
  r('production-manager', 'Production Manager', 'filmmaker', ['production-credits'], ['upm', 'coordinator']),
  r('vfx-artist', 'VFX Artist', 'filmmaker', ['demo-reel', 'production-credits'], ['visual effects', 'compositor']),
];

export const MAX_ROLES = 3;

/**
 * Portfolio section definitions. Each section lists its fields and a layout; a generic renderer
 * draws any section from this data, so new sections and fields need no new screens.
 */
export type FieldType = 'text' | 'longText' | 'url' | 'year' | 'select' | 'media';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: string[];
  placeholder?: string;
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

export const portfolioSections: PortfolioSectionDef[] = [
  { id: 'headshots', label: 'Headshots', description: 'Current headshots with photographer credit.', layout: 'media-grid', maxItems: 6,
    fields: [{ key: 'media', label: 'Image', type: 'media', required: true }, { key: 'caption', label: 'Photographer or caption', type: 'text' }] },
  { id: 'acting-reel', label: 'Acting reel', description: 'A reel with captions and a still.', layout: 'reel', maxItems: 2,
    fields: [{ key: 'media', label: 'Video', type: 'media', required: true }, { key: 'title', label: 'Title', type: 'text', required: true }, { key: 'length', label: 'Length', type: 'text', placeholder: '1:30' }] },
  { id: 'acting-credits', label: 'Acting credits', description: 'Production, role, director and year.', layout: 'credits', maxItems: 20, fields: credit('Character or role') },
  { id: 'special-skills', label: 'Special skills', description: 'Accents, languages, combat, instruments.', layout: 'chips', maxItems: 20,
    fields: [{ key: 'item', label: 'Skill', type: 'text', required: true }] },
  { id: 'filmography', label: 'Filmography', description: 'Titles, years, roles and festivals.', layout: 'credits', maxItems: 30, fields: credit('Role on the film') },
  { id: 'production-credits', label: 'Production credits', description: 'Title, department, position and year.', layout: 'credits', maxItems: 30, fields: credit('Position') },
  { id: 'demo-reel', label: 'Demo reel', description: 'A craft reel for crew and post roles.', layout: 'reel', maxItems: 2,
    fields: [{ key: 'media', label: 'Video', type: 'media', required: true }, { key: 'title', label: 'Title', type: 'text', required: true }, { key: 'length', label: 'Length', type: 'text', placeholder: '2:00' }] },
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
