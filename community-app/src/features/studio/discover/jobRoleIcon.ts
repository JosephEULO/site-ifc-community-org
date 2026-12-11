/**
 * The icon for a gig's role on Discover's Open Gigs tiles (Joey, Nov 16: "Open Gigs should have icons that represent
 * the roles"). The title wins over the department because it names the role ("Director of Photography" is camera, not
 * directing); a gig nothing matches keeps the briefcase. The icons match the departments' own on the category panels.
 */
import type { Job } from '@/core/collab';

export type JobRoleIcon =
  | 'camera' | 'mic' | 'bulb' | 'scissors' | 'clapper' | 'chair' | 'palette' | 'brush' | 'hanger' | 'cube' | 'masks' | 'walkie'
  | 'clipboard' | 'pen' | 'jobs';

// Checked in this order, so the more specific role wins: "sound editor" is sound, "art director" is art.
const BY_TITLE: [RegExp, JobRoleIcon][] = [
  [/\b(dp|d\.p\.|dop|cinematograph\w*|director of photography|camera|cam op|focus puller|steadicam|1st ac|2nd ac|dit)\b/i, 'camera'],
  [/\b(sound|audio|boom|mixer|foley)\b/i, 'mic'],
  [/\b(gaffer|lighting|electric\w*|grip|best boy)\b/i, 'bulb'],
  [/\b(hair|make-?up|mua|hmu|prosthetics?)\b/i, 'brush'],
  [/\b(wardrobe|costume\w*|dresser|seamstress|tailor)\b/i, 'hanger'],
  [/\b(art|production design\w*|set dec\w*|props?|scenic)\b/i, 'palette'],
  [/\b(vfx|visual effects|animat\w*|motion graphics|compositor)\b/i, 'cube'],
  [/\b(edit\w*|colou?rist|colou?r grad\w*|post-?production)\b/i, 'scissors'],
  [/\b(ad|1st ad|2nd ad|assistant director)\b/i, 'clapper'],
  [/\b(director|directing)\b/i, 'chair'],
  [/\b(pa|pas|production assistant|production coordinator|production manager|upm|location manager|runner)\b/i, 'walkie'],
  [/\b(producer|producing)\b/i, 'clipboard'],
  [/\b(writer|screenwriter|script ?writer)\b/i, 'pen'],
];

const BY_DEPARTMENT: Record<string, JobRoleIcon> = {
  Directing: 'chair', Producing: 'clipboard', Writing: 'pen', Production: 'walkie', Camera: 'camera', Sound: 'mic', 'Lighting & Grip': 'bulb',
  'Art Department': 'palette', 'Hair & Makeup': 'brush', Wardrobe: 'hanger', 'Hair, Makeup & Wardrobe': 'brush', 'VFX & Animation': 'cube',
  'Post-production': 'scissors', Acting: 'masks',
};

export function jobRoleIcon(job: Pick<Job, 'title' | 'department'>): JobRoleIcon {
  for (const [re, icon] of BY_TITLE) if (re.test(job.title)) return icon;
  return BY_DEPARTMENT[job.department] ?? 'jobs';
}
