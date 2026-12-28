/**
 * Short titles for the one-line role and city on member cards (Joey, Nov 27: "Primary role and location should be on only
 * one line. You can abbreviate positions to make room if needed." Cinematographer becomes DoP). Used only when the full
 * line doesn't fit; the full title stays on hover and on the profile. Keyed by the title the profile shows.
 */
export const SHORT_ROLE_TITLES: Readonly<Record<string, string>> = {
  'Cinematographer': 'DoP',
  'Director of Photography': 'DoP',
  'Assistant Director': 'AD',
  'Production Designer': 'PD',
  'Executive Producer': 'EP',
  'Production Manager': 'PM',
  'Production Coordinator': 'POC',
  'Production Assistant': 'PA',
  'Location Manager': 'Loc. Manager',
  'Production Sound Mixer': 'Sound Mixer',
  'Re-recording Mixer': 'Re-rec Mixer',
  'Script Supervisor': 'Script Sup',
  'Camera Operator': 'Camera Op',
  'Steadicam Operator': 'Steadicam Op',
  'Drone Operator': 'Drone Op',
  'Boom Operator': 'Boom Op',
  'Casting Director': 'Casting Dir.',
  'Costume Designer': 'Costume Des.',
  'Assistant Editor': 'Asst. Editor',
  'BTS Photographer': 'BTS Photog',
  'Set Decorator': 'Set Dec.',
  'Background Performer': 'Background',
  'Host or Presenter': 'Host',
  'Illustrator or Storyboard Artist': 'Storyboard Artist',
  'Creator / Showrunner': 'Showrunner',
  'Stunt Performer': 'Stunts',
};

/** The short title for a role title, or undefined when it has none (it's already short). */
export function shortRoleTitle(title: string): string | undefined {
  const s = SHORT_ROLE_TITLES[title.trim()];
  return s && s !== title ? s : undefined;
}
