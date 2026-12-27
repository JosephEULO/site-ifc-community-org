// Copies what the app must show exactly as the website does (role names, short role names, role colors, icon shapes) from
// ../community-app, so nothing is typed in twice. Run `npm run sync` after the website's lists change; a test fails while
// they differ. Also copies the website's made-up demo members and pictures for the app's sample mode. Writes only in this folder.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('../../community-app/src/', import.meta.url));
const pictures = fileURLToPath(new URL('../../community-app/public/', import.meta.url));
const here = fileURLToPath(new URL('../', import.meta.url));
const ICONS = ['home', 'spaces', 'messages', 'members', 'card', 'search', 'heart', 'applause', 'insight', 'comment', 'send', 'arrow', 'chevron', 'plus', 'pin', 'check', 'lock', 'sun', 'moon', 'monitor', 'globe', 'spark', 'users', 'warning'];

export async function build() {
  const tax = await import(web + 'core/taxonomy/config.ts');
  const { SHORT_ROLE_TITLES } = await import(web + 'core/taxonomy/shortTitles.ts');
  const { DEFAULT_GROUPS, DEFAULT_RULES, NO_ROLE_COLOR } = await import(web + 'core/roleColors/defaults.ts');
  const color = (role) => {
    const rule = DEFAULT_RULES.find((r) => r.kind === 'role' && r.value === role.id)
      ?? (role.department && DEFAULT_RULES.find((r) => r.kind === 'department' && r.value === role.department))
      ?? DEFAULT_RULES.find((r) => r.kind === 'category' && r.value === role.categoryId);
    return DEFAULT_GROUPS.find((g) => g.id === rule?.groupId)?.color ?? NO_ROLE_COLOR;
  };
  const roles = Object.fromEntries([...tax.roles, ...tax.rolesV2].map((r) => [r.id, { label: r.label, color: color(r) }]));
  const source = readFileSync(web + 'design-system/Icon.tsx', 'utf8');
  const icons = Object.fromEntries(ICONS.map((name) => {
    const m = new RegExp(`^  ${name}: '([^']+)',$`, 'm').exec(source);
    if (!m) throw new Error(`The website has no icon called ${name}`);
    return [name, m[1]];
  }));
  return `// Made by scripts/sync-from-community.mjs from ../community-app. Don't edit by hand: run \`npm run sync\`.\n`
    + `export const ROLES: Record<string, { label: string; color: string }> = ${JSON.stringify(roles, null, 2)};\n\n`
    + `export const SHORT_ROLE_TITLES: Record<string, string> = ${JSON.stringify(SHORT_ROLE_TITLES, null, 2)};\n\n`
    + `export const NO_ROLE_COLOR = ${JSON.stringify(NO_ROLE_COLOR)};\n\n`
    + `export const ICONS = ${JSON.stringify(icons, null, 2)} as const;\n`;
}

/** The website's demo members (src/core/demo): every name, face and word here is made up. */
const PEOPLE = ['maya-okafor', 'elena-rivera', 'marcus-reed', 'lena-cho', 'darius-cole', 'jasmine-allen', 'ethan-brooks', 'marisol-vega', 'victor-diaz', 'priya-raman', 'sam-whitlock', 'rosa-delgado', 'amara-lin', 'dev-patel-rios', 'june-park', 'nia-brooks', 'theo-marsh', 'kenji-watanabe'];
const STILLS = { 'still-city': 'lab/card-one-location', 'still-screening': 'lab/card-rough-cuts', 'still-lens': 'lab/card-shoot-with-what-you-got', 'still-crew': 'lab/lab-hero' };
export function buildSample() {
  const seed = JSON.parse(readFileSync(web + 'core/demo/seed.json', 'utf8'));
  const people = PEOPLE.map((slug) => {
    const p = seed.people.find((x) => x.slug === slug);
    if (!p) throw new Error(`The website has no demo member called ${slug}`);
    return { slug, name: p.name, role: p.roles[0], city: p.city, bio: p.bio, skills: p.skills, verified: !!p.verified };
  });
  const rooms = seed.spaces.map(({ slug, name, tagline, topics }) => ({ slug, name, tagline, topics }));
  const files = [
    ...PEOPLE.map((s) => [s, `demo/person-${s}`]), ...rooms.map((r) => [`room-${r.slug}`, `demo/space-${r.slug}`]), ...Object.entries(STILLS),
  ];
  const id = (name) => name.replace(/-(\w)/g, (_, c) => c.toUpperCase());
  const text = `// Made by scripts/sync-from-community.mjs from the website's made-up demo members. Don't edit by hand: run \`npm run sync\`.\n`
    + files.map(([name]) => `import ${id(name)} from '@/assets/sample/${name}.webp';\n`).join('')
    + `\nexport const SAMPLE_PICTURES = {\n${files.map(([name]) => `  '${name}': ${id(name)},`).join('\n')}\n};\n`
    + `export type SamplePicture = keyof typeof SAMPLE_PICTURES;\n`
    + `export const SAMPLE_PEOPLE: { slug: string; name: string; role: string; city: string; bio: string; skills: string[]; verified: boolean }[] = ${JSON.stringify(people, null, 2)};\n`
    + `export const SAMPLE_ROOMS: { slug: string; name: string; tagline: string; topics: string[] }[] = ${JSON.stringify(rooms, null, 2)};\n`;
  return { text, files };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(`${here}src/generated/community.ts`, await build());
  const sample = buildSample();
  writeFileSync(`${here}src/generated/sample.ts`, sample.text);
  mkdirSync(`${here}assets/sample`, { recursive: true });
  for (const [name, from] of sample.files) copyFileSync(`${pictures}${from}.webp`, `${here}assets/sample/${name}.webp`);
  console.log(`wrote src/generated and ${sample.files.length} sample pictures`);
}
