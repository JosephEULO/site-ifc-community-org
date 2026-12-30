/**
 * Pilot HQ (PILOT-HQ-001) in a real browser, at computer and phone widths: To test, My scorecard and the public /beta page.
 * The kit pages read the data service, which the preview build doesn't have, so its answers are made up here (one Founding
 * Member, phase 1 running); the pages themselves are the real ones. Checks: every tap target is at least 44px tall, nothing
 * scrolls sideways, an answer is sent, and a guest on /beta gets Request an invite (to /join), never a sign-up form.
 * With SHOTS=<dir> it also saves screenshots as pilot-<name>-<project>.png.
 */
import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pilot-${name}-${test.info().project.name}.png`, fullPage: true });
};
const ON = { beta_builder_scorecard: true, beta_points: true, beta_hq: true, beta_to_test: true, beta_page: true };
const PHASES = [
  { id: 'desktop', device: 'desktop', starts_on: '2027-01-01', ends_on: '2027-01-31' },
  { id: 'mobile', device: 'mobile', starts_on: '2027-02-01', ends_on: '2027-03-14' },
  { id: 'tablet', device: 'tablet', starts_on: '2027-03-15', ends_on: '2027-04-04' },
  { id: 'release_candidate', device: null, starts_on: '2027-04-05', ends_on: '2027-04-18' },
];
const ITEMS = [
  ['desktop-sign-in', 'Sign out and sign in again', 'Sign out from the menu, then sign in again the way you usually do: an emailed code, Google, Facebook, Apple or a passkey.', '/sign-in', 'works'],
  ['desktop-profile', 'Edit your profile and add a link', 'Open Edit profile, change something small, add a link under Links (your website or a social page), save, and check your profile shows it.', '/me/edit', 'problem'],
  ['desktop-post', 'Post on Home', 'Write a short post on Home, add a photo if you like, then edit it once.', '/', null],
  ['desktop-rooms', 'Join a Room and say hello', 'Open Rooms, join one that fits you and post a hello in it.', '/spaces', null],
] as const;
const toTest = {
  phase: { ...PHASES[0], now: true }, phases: PHASES, points_on: true, daily_cap: 20, used_today: 12,
  done: { desktop: 2, tablet: 0, mobile: 0 }, total: 13, can_edit: false,
  items: ITEMS.map(([id, title, steps, link, answer], i) => ({
    id, position: i, title, steps, link, retired: false, testers: answer ? 4 : i === 2 ? 1 : 0,
    mine: answer ? { desktop: { answer, note: answer === 'problem' ? 'Save spun for a long time.' : '', answered_at: '2027-01-03T10:00:00Z' } } : {},
    untested_on: i === 3 ? ['desktop', 'tablet', 'mobile'] : ['tablet', 'mobile'],
  })),
};
const steps = [25, 60, 100, 150, 200, 260, 320, 390, 460, 540, 620, 700, 800, 900, 1000, 1100]
  .map((points, i) => ({ step: i + 1, kind: i < 12 ? 'step' : 'bonus', points, months: 1, reached: 112 >= points }));
const me = {
  stage: 'founding', points_on: true, points: 112,
  standing: { stage: 'founding', base_steps: 12, cap: 18, steps, step: 3, next_step: 4, next_kind: 'step', next_points: 150, to_next: 38, months: 3 },
  boost_now: { phase: PHASES[0], bug_bash: false, streak: true }, phase: PHASES[0], next_phase: PHASES[1],
};
const info = {
  phases: PHASES, current_phase: 'desktop', founding_cutoff: '2027-01-01T05:00:00.000Z',
  points: { bug_minor: 5, bug_major: 10, bug_critical: 20, helpful: 3, bug_duplicate: 1, fix_checked: 2, idea_accepted: 5, idea_shipped: 5, to_test_done: 2, to_test_untested: 2, phase_complete: 10 },
  boosts: { phase_focus: 2, bug_bash: 2, release_candidate: 2, streak: 1.5 }, to_test_daily_cap: 20,
  steps: { points: [25, 60, 100, 150, 200, 260, 320, 390, 460, 540, 620, 700], base: { founding: 12, pilot: 6 }, caps: { founding: 18, pilot: 12 }, bonus_every: 100, max_bonus: 4 },
};

async function open(page: Page, path: string, accountId: string | null) {
  const answers: unknown[] = [];
  await page.route('**/m/beta-to-test/items/*/answer', async (route) => {
    const body = route.request().postDataJSON() as { device: string; answer: string; note: string };
    answers.push(body);
    await route.fulfill({ json: { id: 'desktop-post', ...body, points: 8, phase_done: false, untested: false } });
  });
  await page.route(/\/m\/beta-to-test\/items(\?.*)?$/, (route) => route.fulfill({ json: toTest }));
  await page.route('**/m/beta-to-test/progress', (route) => route.fulfill({ json: { phase: { id: 'desktop', device: 'desktop' }, total: 13, done: { desktop: 2, tablet: 0, mobile: 0 } } }));
  await page.route('**/m/beta-hq/me', (route) => route.fulfill({ json: me }));
  await page.route('**/m/beta-page/info', (route) => route.fulfill({ json: info }));
  await page.addInitScript(([id, mods]) => {
    if (localStorage.getItem('e2e-ready')) return;
    localStorage.setItem('e2e-ready', '1');
    if (id) localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: id, joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
    localStorage.setItem('ifc.pilot.device', 'desktop');
  }, [accountId, ON] as const);
  await page.goto(path);
  return answers;
}
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
async function tallEnough(page: Page, scope: ReturnType<Page['locator']>) {
  for (const el of await scope.all()) {
    if (!(await el.isVisible())) continue;
    const box = await el.boundingBox();
    expect(box!.height, await el.innerText()).toBeGreaterThanOrEqual(44);
  }
}

test('To test: the phase list, answers per device, a tap that sends an answer', async ({ page }) => {
  const answers = await open(page, '/beta-hq', 'member');
  await expect(page).toHaveURL(/\/beta-hq\/to-test$/);
  await expect(page.getByRole('heading', { name: 'Post on Home' })).toBeVisible();
  await expect(page.getByText('2 of 13 done on a computer')).toBeVisible();
  await tallEnough(page, page.locator('main').getByRole('button'));
  await tallEnough(page, page.locator('main').getByRole('radio'));
  await noSideScroll(page);
  await shot(page, 'to-test');
  await page.getByRole('group', { name: 'Your answer for “Post on Home”' }).getByRole('button', { name: 'It works' }).click();
  await expect(page.getByRole('status')).toContainText('+8 Pilot points');
  expect(answers).toEqual([{ device: 'desktop', answer: 'works', note: '' }]);
  await page.getByRole('group', { name: 'Your answer for “Join a Room and say hello”' }).getByRole('button', { name: 'Found a problem' }).click();
  await expect(page.getByLabel('What went wrong? (optional)').last()).toBeVisible();
  await shot(page, 'to-test-problem');
});

test('My scorecard: points, steps, multiplier and the phase', async ({ page }) => {
  await open(page, '/beta-hq/scorecard', 'member');
  await expect(page.getByText('Founding Member: up to 18 free months')).toBeVisible();
  await expect(page.getByText('38 more points to step 4')).toBeVisible();
  await expect(page.getByText('×2 for testing on a computer in the Desktop phase')).toBeVisible();
  await expect(page.getByText('2 of 13 To test items done on a computer')).toBeVisible();
  await tallEnough(page, page.locator('main').getByRole('link', { name: /To test|My scorecard|Open To test|How Pilot points work/ }));
  await noSideScroll(page);
  await shot(page, 'scorecard');
});

test('/beta for a guest: Request an invite to /join, no sign-up form', async ({ page }) => {
  await open(page, '/beta', 'visitor');
  await expect(page.getByRole('heading', { name: 'Help us build the Collective' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Release candidate' })).toBeVisible();
  const request = page.locator('main').getByRole('link', { name: 'Request an invite' });
  await expect(request.first()).toHaveAttribute('href', '/join');
  await expect(page.locator('main').getByRole('textbox')).toHaveCount(0);
  await tallEnough(page, page.locator('main').getByRole('link', { name: /Request an invite|Already a member/ }));
  await noSideScroll(page);
  await shot(page, 'beta-guest');
});
