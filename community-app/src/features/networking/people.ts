/** Who gets a pass: members picked in Admin, or rows from a spreadsheet (names and roles typed by the team). */
import { getRole, roles, roleText, roleTitleText } from '@/core/taxonomy';
import { groupForRole, type RoleColorGroup, type RoleColorSettings } from '@/core/roleColors';
import type { Member } from '@/core/types';

export interface PassRole {
  /** A role on the community's list, when the name matched one. */
  roleId?: string;
  /** What shows on the pass. */
  text: string;
}

export interface PassPerson {
  key: string;
  name: string;
  roles: PassRole[];
  chapter?: string;
  /** Where the front QR code leads (the member's profile in phase 1), or none. */
  qrUrl?: string;
  /** A number the team typed in the spreadsheet; otherwise one is given in print order. */
  number?: string;
}

export function personFromMember(m: Member, origin: string): PassPerson {
  return {
    key: m.id,
    name: m.displayName,
    // The title each role shows on the member's profile ("Show as", e.g. Actress), translated (Governor, report 42).
    roles: [...(m.roles ?? [])].sort((a, b) => a.rank - b.rank).slice(0, 3).map((s) => ({
      roleId: s.roleId,
      text: getRole(s.roleId) ? roleTitleText(s) : s.roleId,
    })),
    qrUrl: m.handle ? `${origin}/members/${m.handle}` : undefined,
  };
}

/** Find a community role by its id, name, other titles or the words members search it by, in English or translated. */
export function matchRole(text: string): string | undefined {
  const q = text.trim().toLowerCase();
  if (!q) return undefined;
  // A role's own name wins over another role's search word ("Writer" is a role, and also a word for Screenwriter).
  const exact = roles.find((r) => r.id === q || r.label.toLowerCase() === q || roleText(r).toLowerCase() === q || r.displayLabels?.some((l) => l.toLowerCase() === q));
  return (exact ?? roles.find((r) => r.aliases.includes(q)))?.id;
}

export function passGroup(p: PassPerson, settings: RoleColorSettings): RoleColorGroup | null {
  return groupForRole(p.roles[0]?.roleId, settings);
}

// --- Spreadsheet (CSV) ---------------------------------------------------------------------------

/** Split CSV text into rows of cells: quoted cells, doubled quotes, commas or semicolons, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const delimiter = (text.split(/\r?\n/, 1)[0] ?? '').split(';').length > (text.split(/\r?\n/, 1)[0] ?? '').split(',').length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
}

const COLUMNS = {
  name: ['name', 'full name', 'preferred name', 'attendee', 'nombre', 'nom', 'nome'],
  role1: ['primary role', 'primary', 'role', 'role 1', 'rol principal', 'rôle principal', 'função principal', 'papel principal'],
  role2: ['secondary role', 'secondary', 'role 2', 'rol secundario', 'rôle secondaire', 'função secundária', 'papel secundário'],
  role3: ['third role', 'tertiary role', 'tertiary', 'role 3', 'tercer rol', 'troisième rôle', 'terceira função', 'terceiro papel'],
  chapter: ['chapter', 'capítulo', 'chapitre'],
  link: ['profile link', 'link', 'profile', 'url', 'enlace', 'lien'],
  number: ['pass number', 'number', 'pass', 'id', 'número', 'numéro'],
} as const;

/** Links longer than this are left off passes: a QR code can't hold them and they're usually tracking links (code check, Low 4). */
export const MAX_LINK = 1000;

/** A link a pass can use: http or https, and short enough for a QR code. */
export function safeLink(link: string | undefined): string | undefined {
  const v = (link ?? '').trim();
  return /^https?:\/\//i.test(v) && v.length <= MAX_LINK ? v : undefined;
}

export const SAMPLE_CSV = 'name,primary role,secondary role,third role,chapter,profile link\n'
  + 'Jordan Ellis,Cinematographer,Director,Producer,New York City,\n'
  + 'Dana Morales,Actor,Writer,,New York City,\n';

/** Rows from a spreadsheet: with a header row the columns can be in any order; without one, name and three roles. */
export function peopleFromCsv(text: string): PassPerson[] {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const header = rows[0]!.map((h) => h.toLowerCase());
  const find = (names: readonly string[]) => header.findIndex((h) => names.includes(h));
  const hasHeader = find(COLUMNS.name) >= 0;
  const idx = hasHeader
    ? { name: find(COLUMNS.name), role1: find(COLUMNS.role1), role2: find(COLUMNS.role2), role3: find(COLUMNS.role3), chapter: find(COLUMNS.chapter), link: find(COLUMNS.link), number: find(COLUMNS.number) }
    : { name: 0, role1: 1, role2: 2, role3: 3, chapter: 4, link: 5, number: -1 };
  const at = (r: string[], i: number) => (i >= 0 ? r[i]?.trim() ?? '' : '');
  return (hasHeader ? rows.slice(1) : rows).flatMap((r, n) => {
    const name = at(r, idx.name);
    if (!name) return [];
    const roleCells = [at(r, idx.role1), at(r, idx.role2), at(r, idx.role3)].filter(Boolean);
    const link = at(r, idx.link);
    return [{
      key: `csv-${n}`,
      name,
      roles: roleCells.map((text) => {
        const roleId = matchRole(text);
        const role = roleId ? getRole(roleId) : undefined;
        return { roleId, text: role ? roleText(role) : text };
      }),
      chapter: at(r, idx.chapter) || undefined,
      qrUrl: safeLink(link),
      number: at(r, idx.number) || undefined,
    }];
  });
}
