/**
 * The module kit (KIT-001): the generated files are current, the checker refuses what it must, the scaffolder makes a
 * module that passes, and kit modules join the switches, the catalog, the groups and the languages like any other.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { generatedFiles } from '../../../scripts/modules/generate.mjs';
import { checkModules } from '../../../scripts/modules/check.mjs';
import { importProblems, importProblemsIn } from '../../../scripts/modules/check-imports.mjs';
import { COMPLETE_LANGS, LANGS as SITE_LANGS, manifestProblems, readManifests, ruleOf, tablesTouched } from '../../../scripts/modules/manifest.mjs';
import { newModule } from '../../../scripts/modules/new-module.mjs';
import { checkWords } from '../../../scripts/check-i18n.mjs';
import { COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT, adminStore } from '../api/adminStore';
import { buildModuleCatalog, catalogModuleSource } from './catalog';
import { DESKTOP_MENU_GROUPS, GROUP_OF_MODULE, MODULE_GROUPS } from './groups';
import { HIERARCHY } from './hierarchy';
import { KIT_MANIFESTS } from './kit';
import { MODULE_UI } from './moduleUi.generated';
import { routes } from '@/app/router';
import { i18next, LANGUAGE_CODES, loadLanguage, STARTING_LANGUAGES } from '@/core/i18n';

// Tests run from community-app (vitest's root).
const APP = process.cwd();

describe('module kit: generated files', () => {
  it('match the manifests (run `pnpm gen:modules` after changing a module)', () => {
    for (const [path, text] of generatedFiles()) {
      expect(readFileSync(resolve(APP, path), 'utf8'), `${path} is out of date: run \`pnpm gen:modules\``).toBe(text);
    }
  });

  it('the repo passes the checker: manifests, blocks, migrations, both Super Admin areas and imports', async () => {
    expect(await checkModules()).toEqual([]);
  });
});

describe('module kit: switches', () => {
  it('a kit module is a switch beside the existing ones, off by default, in its group and with its level', () => {
    expect(KIT_MANIFESTS.map((m) => m.id)).toContain('example_hello');
    expect(COMMUNITY_MODULES.some((m) => m.id === 'example_hello')).toBe(true); // a sample: only in the tests
    expect(MODULES_OFF_BY_DEFAULT.has('example_hello')).toBe(true);
    expect(adminStore.isModuleSwitchOn('example_hello')).toBe(false);
    expect(HIERARCHY.example_hello).toEqual({ level: 'module' });
    expect(GROUP_OF_MODULE.get('example_hello')).toBe('production');
  });

  it('both Super Admin areas: in the catalog the app builds; a sample never in the data service copy', () => {
    const catalog = buildModuleCatalog();
    const hello = catalog.modules.find((m) => m.id === 'example_hello');
    expect(hello).toMatchObject({ defaultOn: false, optIn: true, level: 'module', code: 'M-EXAMPLE-HELLO', group: 'production' });
    expect(catalogModuleSource(catalog)).not.toContain('example_hello');
    expect(readFileSync(resolve(APP, 'cloudflare/data/src/moduleCatalog.js'), 'utf8')).not.toContain('example_hello');
  });

  it('adds the Production and Learning groups once, switched off, with no menu pages (the menus are unchanged)', () => {
    const ids = MODULE_GROUPS.map((g) => g.id);
    expect(ids.filter((id) => id === 'production' || id === 'learning')).toEqual(['production', 'learning']);
    for (const id of ['group_production', 'group_learning']) {
      expect(COMMUNITY_MODULES.some((m) => m.id === id)).toBe(true);
      expect(MODULES_OFF_BY_DEFAULT.has(id)).toBe(true); // new switches start off (R-001); migration 0065 seeds the rows off
    }
    expect(MODULE_GROUPS.find((g) => g.id === 'learning')?.moduleIds).toEqual([]);
    expect(DESKTOP_MENU_GROUPS.map((g) => g.id)).not.toContain('production');
  });

  it('never mounts a sample page, and kit pages never take an existing address', () => {
    expect(MODULE_UI.map((m) => m.id)).not.toContain('example_hello');
    const kitPaths = new Set(MODULE_UI.flatMap((m) => m.ui.routes.map((r) => r.path)));
    const top = routes[0]!.children![0]!.children!.map((r) => r.path).filter((p): p is string => typeof p === 'string');
    const site = top.filter((p) => !kitPaths.has(p));
    for (const p of kitPaths) expect(site, `${p} is already a page`).not.toContain(p);
  });

  it('a module’s words load with the language: its own namespace and its switch’s label in Admin', async () => {
    expect(i18next.t('mod_example_hello:screen.title')).toBe('Hello from the module kit');
    expect(i18next.t('admin:modules.example_hello.label')).toBe('Example hello');
    expect(await loadLanguage('es')).toBe(true);
    expect(i18next.getFixedT('es', 'mod_example_hello')('screen.title')).toBe('Hola desde el kit de módulos');
    expect(i18next.getFixedT('es', 'admin')('modules.example_hello.label')).toBe('Ejemplo hola');
    // The site's own Admin words are still there after the merge.
    expect(i18next.getFixedT('es', 'admin')('modules.group_production.label')).toBe('Grupo: Producción');
  });
});

describe('module kit: the manifest rules', () => {
  const good = { id: 'good_module', kind: 'module', parent: null, group: 'production', label: 'Good', description: 'Does good.', defaultOn: false, level: { min: 'community' } };

  it('levels use the new names and map to the stored ids (Emerging is storyteller, Creator is filmmaker)', () => {
    expect(ruleOf({ min: 'emerging' })).toEqual({ kind: 'min', tier: 'storyteller', below: 'locked' });
    expect(ruleOf({ pick: ['talent', 'creator'], below: 'view' })).toEqual({ kind: 'pick', tiers: ['talent', 'filmmaker'], below: 'view' });
    expect(ruleOf({ min: 'filmmaker' })).toBeNull(); // old names are not accepted in new manifests
    expect(ruleOf({ min: 'gold' })).toBeNull();
  });

  it('refuses defaultOn true, a missing level, a feature without a parent and an unknown field', () => {
    expect(manifestProblems(good, 'good_module')).toEqual([]);
    expect(manifestProblems({ ...good, defaultOn: true }, 'good_module').join()).toMatch(/defaultOn must be false/);
    const { level: _level, ...noLevel } = good;
    expect(manifestProblems(noLevel, 'good_module').join()).toMatch(/no level rule/);
    expect(manifestProblems({ ...good, kind: 'feature' }, 'good_module').join()).toMatch(/a feature needs a parent/);
    expect(manifestProblems({ ...good, color: 'red' }, 'good_module').join()).toMatch(/unknown field "color"/);
    expect(manifestProblems(good, 'other_folder').join()).toMatch(/named after the id/);
  });

  it('reads which tables a migration touches', () => {
    expect(tablesTouched(`create table if not exists a_one (id int);
      create index if not exists a_one_i on a_one (id);
      insert into profiles (id) values (1); -- touching the site's table
      update a_two set x = 1; delete from "a_three"; alter table a_four add column y int;`)).toEqual(['a_four', 'a_one', 'a_three', 'a_two', 'profiles']);
  });
});

describe('module kit: the checker on made-up modules', () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const LANGS = COMPLETE_LANGS;

  /** A temporary modules/ folder with one valid module, `alpha_one`, block 0100–0109. */
  function setUp(extra: Record<string, unknown> = {}, sql: Record<string, string> = { '0100_alpha_one.sql': 'create table if not exists alpha_one_items (id integer primary key);' }) {
    dir = mkdtempSync(join(tmpdir(), 'kit-'));
    writeFileSync(join(dir, 'MIGRATION-BLOCKS.md'), '| Module | Block |\n|---|---|\n| `alpha_one` | 0100–0109 |\n| `beta_two` | 0110–0119 |\n');
    const add = (id: string, m: Record<string, unknown>, files: Record<string, string>) => {
      mkdirSync(join(dir, id, 'i18n'), { recursive: true });
      mkdirSync(join(dir, id, 'migrations'));
      writeFileSync(join(dir, id, 'module.json'), JSON.stringify(m));
      for (const l of LANGS) writeFileSync(join(dir, id, 'i18n', `${l}.json`), JSON.stringify({ module: { label: id, description: id } }));
      for (const [f, s] of Object.entries(files)) writeFileSync(join(dir, id, 'migrations', f), s);
    };
    add('alpha_one', { id: 'alpha_one', kind: 'module', parent: null, group: 'production', label: 'Alpha', description: 'A.', defaultOn: false,
      level: { min: 'community' }, migrations: { block: [100, 109] }, tables: ['alpha_one_items'], ...extra }, sql);
    return { add };
  }
  const catalog = [{ id: 'alpha_one' }, { id: 'beta_two' }, { id: 'messages', level: 'module' }, { id: 'chat_photos', level: 'feature' }];
  const check = () => checkModules({ dir, catalog, imports: false });

  it('a valid module passes', async () => {
    setUp();
    expect(await check()).toEqual([]);
    expect(readManifests(dir).manifests[0]!.rule).toEqual({ kind: 'min', tier: 'community', below: 'locked' });
  });

  it('fails on defaultOn true', async () => {
    setUp({ defaultOn: true });
    expect((await check()).join('\n')).toMatch(/defaultOn must be false/);
  });

  it('fails on a missing parent, or a parent that is only a feature', async () => {
    setUp({ kind: 'feature', parent: 'no_such_switch' });
    expect((await check()).join('\n')).toMatch(/parent no_such_switch doesn't exist/);
    rmSync(dir, { recursive: true, force: true });
    setUp({ kind: 'feature', parent: 'chat_photos' });
    expect((await check()).join('\n')).toMatch(/parent chat_photos doesn't exist/);
    rmSync(dir, { recursive: true, force: true });
    setUp({ kind: 'feature', parent: 'messages' });
    expect(await check()).toEqual([]);
  });

  it('fails when a module is missing from the Super Admin site’s catalog', async () => {
    setUp();
    expect((await checkModules({ dir, catalog: [], imports: false })).join('\n')).toMatch(/not in the Super Admin site's catalog/);
  });

  it('fails on a migration outside the module’s block, or a block that isn’t the reserved one', async () => {
    setUp({}, { '0120_alpha_one.sql': 'create table if not exists alpha_one_items (id integer);' });
    expect((await check()).join('\n')).toMatch(/0120_alpha_one.sql is outside its block 100–109/);
    rmSync(dir, { recursive: true, force: true });
    setUp({ migrations: { block: [110, 119] } });
    expect((await check()).join('\n')).toMatch(/is not the one reserved/);
  });

  it('fails on a duplicate migration number, across modules or with the site’s own migrations', async () => {
    const { add } = setUp();
    add('beta_two', { id: 'beta_two', kind: 'module', parent: null, group: 'learning', label: 'Beta', description: 'B.', defaultOn: false,
      level: { min: 'talent' }, migrations: { block: [100, 109] }, tables: ['beta_two_items'] },
      { '0100_beta_two.sql': 'create table if not exists beta_two_items (id integer);' });
    const problems = (await check()).join('\n');
    expect(problems).toMatch(/migration number 0100 is used twice/);
    rmSync(dir, { recursive: true, force: true });
    setUp({}, { '0001_alpha_one.sql': 'create table if not exists alpha_one_items (id integer);' });
    expect((await check()).join('\n')).toMatch(/migration number 0001 is used twice/);
  });

  it('fails on a migration that touches another module’s table or the site’s', async () => {
    const { add } = setUp({}, { '0100_alpha_one.sql': 'create table if not exists alpha_one_items (id integer);\nalter table profiles add column alpha text;' });
    add('beta_two', { id: 'beta_two', kind: 'module', parent: null, group: 'learning', label: 'Beta', description: 'B.', defaultOn: false,
      level: { min: 'talent' }, migrations: { block: [110, 119] }, tables: ['beta_two_items'] },
      { '0110_beta_two.sql': 'create table if not exists beta_two_items (id integer);\ninsert into alpha_one_items (id) values (1);' });
    const problems = (await check()).join('\n');
    expect(problems).toMatch(/0100_alpha_one.sql touches table profiles, which is the existing site's/);
    expect(problems).toMatch(/0110_beta_two.sql touches table alpha_one_items, which is alpha_one's/);
  });

  it('fails when a module has no words for a language', async () => {
    setUp();
    rmSync(join(dir, 'alpha_one', 'i18n', 'pt.json'));
    expect((await check()).join('\n')).toMatch(/i18n\/pt.json needs module.label/);
  });

  it('asks for the four starting languages; the kit and the app read the same list of languages (LANG-015)', () => {
    expect(COMPLETE_LANGS).toEqual([...STARTING_LANGUAGES]);
    expect([...SITE_LANGS].sort()).toEqual([...LANGUAGE_CODES].sort());
  });
});

describe('module kit: imports', () => {
  const file = (rel: string) => resolve(APP, rel);

  it('the repo has no deep imports', () => {
    expect(importProblems()).toEqual([]);
  });

  it('a module may import its own files, the public doors and npm packages', () => {
    const f = file('modules/alpha_one/ui/Screen.tsx');
    expect(importProblemsIn(f, `import { useT } from '@/core/public';\nimport { x } from './parts';\nimport { useState } from 'react';\nimport { render } from '@testing-library/react';`)).toEqual([]);
    expect(importProblemsIn(file('modules/alpha_one/worker/routes.js'), `import { json } from '../../../cloudflare/data/src/public.js';`)).toEqual([]);
    expect(importProblemsIn(file('modules/alpha_one/tests/worker/a.test.mjs'), `import { startWorker } from '../../../../cloudflare/data/test/helpers.mjs';`)).toEqual([]);
  });

  it('refuses a deep import of the app’s or the data service’s private code, another module’s file, or a mock of one', () => {
    const f = file('modules/alpha_one/ui/Screen.tsx');
    expect(importProblemsIn(f, `import { adminStore } from '@/core/api/adminStore';`).join()).toMatch(/only through '@\/core\/public'/);
    expect(importProblemsIn(f, `import { adminStore } from '../../../src/core/api/adminStore';`).join()).toMatch(/deep import of private code \(src\/core\/api\/adminStore\)/);
    expect(importProblemsIn(file('modules/alpha_one/worker/routes.js'), `import { moduleOn } from '../../../cloudflare/data/src/modules.js';`).join()).toMatch(/deep import/);
    expect(importProblemsIn(f, `import { other } from '../../beta_two/ui/Screen';`).join()).toMatch(/another module's file/);
    expect(importProblemsIn(f, `vi.mock('@/core/api/adminStore');`).join()).toMatch(/only through/);
    expect(importProblemsIn(file('modules/alpha_one/ui/Screen.tsx'), `import { startWorker } from '../../../cloudflare/data/test/helpers.mjs';`).join()).toMatch(/deep import/);
  });

  it('outside modules/, only the generated wiring may import a module’s files', () => {
    const imp = 'import'; // kept apart so this file's own scan doesn't read the sample code below as an import
    expect(importProblemsIn(file('src/app/router.tsx'), `${imp} { ui } from '../../modules/alpha_one/ui';`).join()).toMatch(/Only the generated wiring/);
    expect(importProblemsIn(file('src/core/modules/moduleUi.generated.ts'), `${imp} { ui } from '../../../modules/alpha_one/ui';`)).toEqual([]);
  });
});

describe('module kit: pnpm new:module', () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('makes a module from the template that passes the checker, with its reserved block and every kind of test', async () => {
    dir = mkdtempSync(join(tmpdir(), 'kit-new-'));
    cpSync(resolve(APP, 'modules/_template'), join(dir, '_template'), { recursive: true });
    writeFileSync(join(dir, 'MIGRATION-BLOCKS.md'), '| `mentorship` | 0250–0259 |\n');
    const path = newModule('mentorship', { label: 'Mentorship', group: 'learning', dir });
    const m = JSON.parse(readFileSync(join(path, 'module.json'), 'utf8'));
    expect(m).toMatchObject({ id: 'mentorship', defaultOn: false, group: 'learning', migrations: { block: [250, 259] }, level: { min: 'community' } });
    expect(readFileSync(join(path, 'worker/routes.js'), 'utf8')).toContain("path: '/m/mentorship/status', module: ID");
    expect(readFileSync(join(path, 'package.json'), 'utf8')).toContain('modules/mentorship/tests/worker');
    for (const kind of ['unit/manifest.test.ts', 'ui/Screen.test.tsx', 'worker/routes.test.mjs', 'e2e/journey.test.mjs']) {
      expect(readFileSync(join(path, 'tests', kind), 'utf8')).not.toContain('template_module');
    }
    expect(await checkModules({ dir, catalog: [{ id: 'mentorship' }], imports: false })).toEqual([]);
    // It starts with the four complete languages; a made-up folder leaves the real list of waiting words alone.
    expect(readdirSync(join(path, 'i18n')).sort()).toEqual(['en.json', 'es.json', 'fr.json', 'pt.json']);
    expect(() => newModule('mentorship', { dir })).toThrow(/already exists/);
    expect(() => newModule('Bad-Id', { dir })).toThrow(/isn't a module id/);
  });

  it('puts the other languages on the list of waiting words, so the languages check passes (LANG-015)', () => {
    dir = mkdtempSync(join(tmpdir(), 'kit-words-'));
    cpSync(resolve(APP, 'modules/_template'), join(dir, '_template'), { recursive: true });
    // As if the template had every language: the new module must not start with the template's own words.
    for (const l of SITE_LANGS.filter((x) => x !== 'en')) cpSync(join(dir, '_template/i18n/en.json'), join(dir, '_template/i18n', `${l}.json`));
    const pendingFile = join(dir, 'pending.json');
    writeFileSync(pendingFile, '{}\n');
    newModule('mentorship', { label: 'Mentorship', group: 'learning', dir, pendingFile });
    const later = SITE_LANGS.filter((l) => !COMPLETE_LANGS.includes(l));
    const pending = JSON.parse(readFileSync(pendingFile, 'utf8'));
    expect(pending).toEqual(Object.fromEntries(later.map((l) => [l, ['modules/mentorship:*']])));
    // The module's own words are what this is about, so the site's languages come without the site's own (all sixteen,
    // three times over, took seconds).
    const localesDir = join(dir, 'locales');
    for (const l of SITE_LANGS) cpSync(resolve(APP, 'src/locales', l, '_meta.json'), join(localesDir, l, '_meta.json'));
    const mine = (p: string) => p.includes('mentorship');
    expect(checkWords({ localesDir, modules: dir, pending }).problems.filter(mine)).toEqual([]);
    expect(checkWords({ localesDir, modules: dir, pending: {} }).problems.filter(mine)).toEqual(later.map((l) => `modules/mentorship/i18n/${l}.json: missing (no file)`));
    // The words arrive: the check says the list is out of date.
    cpSync(join(dir, 'mentorship/i18n/en.json'), join(dir, `mentorship/i18n/${later[0]}.json`));
    expect(checkWords({ localesDir, modules: dir, pending }).problems.filter(mine)).toEqual([`pending.json: ${later[0]} "modules/mentorship:*" isn't missing any more: run pnpm i18n:pending`]);
  });
});
