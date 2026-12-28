/**
 * A founding member's feedback (FOUNDER-001) in a real browser, at computer and phone widths, on preview data: a project
 * made with a picture shows it beside the title, Edit is on the project's own page, a second project's details section is
 * open again, the chat button can be kept to Messages, and an old profile link moves to the current handle.
 * With SHOTS=<dir> it also saves screenshots as founder-<name>-<project>.png.
 */
import { deflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/founder-${name}-${test.info().project.name}.png` });
};

/** A plain poster-shaped PNG (2 wide by 3 tall), so nothing binary is kept in the repo. */
function poster(width = 400, height = 600): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * (width * 3 + 1) + 1 + x * 3;
    rows[i] = 30 + Math.round((160 * y) / height); rows[i + 1] = 40 + Math.round((60 * x) / width); rows[i + 2] = 70;
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

async function open(page: Page, path: string, accountId: string, modules: Record<string, boolean>) {
  await page.addInitScript(([id, mods]) => {
    if (localStorage.getItem('e2e-ready')) return;
    localStorage.setItem('e2e-ready', '1');
    localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: id, joinedMemberId: null }, version: 0 }));
    localStorage.setItem('ifc-demo-admin-v1', JSON.stringify({ modules: mods }));
  }, [accountId, modules] as const);
  await page.goto(path);
}
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

async function press(page: Page, dialog: ReturnType<Page['getByRole']>, title: string) {
  const tag = `TAP ${test.info().project.name} ${test.info().title.slice(0, 40)} #${test.info().retry} ${title}`;
  const button = dialog.getByRole('button', { name: 'Create project' });
  const look = async () => {
    const cdp = await page.context().newCDPSession(page);
    const { result } = await cdp.send('Runtime.evaluate', { expression: `[...document.querySelectorAll('[role=dialog] button[type=submit]')].at(-1)` });
    const quads = await cdp.send('DOM.getContentQuads', { objectId: result.objectId! }).catch((e: Error) => e.message);
    const metrics = await cdp.send('Page.getLayoutMetrics');
    const here = await button.evaluate(async (b) => {
      const dd = b.closest('[role=dialog]')!; const v = window.visualViewport!;
      const one = () => { const r = b.getBoundingClientRect(); const list = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).slice(0, 4).map((e) => e.outerHTML.slice(0, 45)); return { top: r.top, scroll: dd.scrollTop, list }; };
      const frames = []; for (let i = 0; i < 5; i++) { frames.push(one()); await new Promise((r) => setTimeout(r, 120)); }
      const box = (sel: string) => [...dd.querySelectorAll(sel)].map((e) => { const r = e.getBoundingClientRect(); return [sel, Math.round(r.top), Math.round(r.height)]; });
      return { frames, sheet: [dd.getBoundingClientRect().top, dd.scrollHeight, dd.clientHeight], visual: [v.width, v.height, v.offsetTop, v.scale], inner: [innerWidth, innerHeight], doc: document.documentElement.scrollWidth, boxes: [...box('form'), ...box('details'), ...box('details > div'), ...box('input[type=url]'), ...box('form > *')], focus: document.activeElement?.outerHTML.slice(0, 50) };
    });
    return JSON.stringify({ here, quads, css: [metrics.cssLayoutViewport, metrics.cssVisualViewport] });
  };
  try { await button.click({ timeout: 4_000 }); console.log(`${tag} ok`); } catch {
    console.log(`${tag} FAILED ${await look()}`);
    const b = (await button.boundingBox())!;
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(1500);
    console.log(`${tag} by finger: gone=${await dialog.count() === 0}`);
    if (await dialog.count()) {
      await page.mouse.move(195, 400); await page.mouse.wheel(0, -300); await page.waitForTimeout(600); await page.mouse.wheel(0, 3000); await page.waitForTimeout(800);
      console.log(`${tag} after a scroll ${await look()}`);
      const c = (await button.boundingBox())!;
      await page.touchscreen.tap(c.x + c.width / 2, c.y + c.height / 2); await page.waitForTimeout(1500);
      console.log(`${tag} by finger after a scroll: gone=${await dialog.count() === 0}`);
    }
  }
}

for (const n of [1, 2, 3]) for (const kind of ['picture', 'edit', 'picture and edit']) test(`temporary ${n}: ${kind}`, async ({ page }) => {
  test.skip(test.info().project.name !== 'phone');
  test.setTimeout(90_000);
  await open(page, '/projects', 'lab', { project_details: true });
  for (const title of ['One Reel', 'Two Reel']) {
    await page.getByRole('button', { name: 'Create a Project' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Create a Project' });
    await dialog.getByLabel(/^Title/).fill(title);
    await dialog.getByLabel(/^Logline/).fill('A projectionist finds a day that never happened.');
    if (title === 'One Reel' && kind.startsWith('picture')) {
      await dialog.locator('input[type=file]').first().setInputFiles({ name: 'poster.png', mimeType: 'image/png', buffer: poster() });
      await expect(dialog.getByRole('img', { name: `${title}: project image` })).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Create project' })).toBeEnabled();
    }
    await press(page, dialog, title);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    if (title === 'One Reel' && kind.endsWith('edit')) {
      await page.getByRole('button', { name: 'Edit project' }).click();
      const edit = page.getByRole('dialog', { name: 'Edit One Reel' });
      await edit.getByLabel(/^Title/).fill('One Reel II');
      await edit.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'One Reel II' })).toBeVisible();
    }
    await page.goto('/projects');
  }
});

test('a project with a picture: the poster beside the title, one opening line, Edit on its own page, and the next one starts open', async ({ page }) => {
  await open(page, '/projects', 'lab', { project_details: true });
  const create = async (title: string, line: string, picture: boolean) => {
    await page.getByRole('button', { name: 'Create a Project' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Create a Project' });
    await expect(dialog.locator('details')).toHaveAttribute('open', '');
    await expect(dialog.getByLabel(/^What it’s about/)).toHaveCount(0);
    await dialog.getByLabel(/^Title/).fill(title);
    await dialog.getByLabel(/^Logline/).fill(line);
    if (picture) {
      await dialog.locator('input[type=file]').first().setInputFiles({ name: 'poster.png', mimeType: 'image/png', buffer: poster() });
      await dialog.getByLabel(/^Synopsis/).fill('Typed while the picture uploads.');
      await expect(dialog.getByRole('img', { name: `${title}: project image` })).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Create project' })).toBeEnabled();
      await expect(dialog.getByLabel(/^Synopsis/)).toHaveValue('Typed while the picture uploads.');
    }
    await shot(page, picture ? 'create' : 'create-second');
    await press(page, dialog, title);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  };
  await create('Night Swim', 'A lifeguard searches the night sea for the brother she lost.', true);
  const art = page.getByRole('img', { name: 'Night Swim: project image' });
  await expect(art).toBeVisible();
  const [a, h] = [await art.boundingBox(), await page.getByRole('heading', { level: 1 }).boundingBox()];
  expect(a!.x + a!.width).toBeLessThanOrEqual(h!.x);           // beside the title, not above it
  expect(a!.height / a!.width).toBeCloseTo(1.5, 1);              // its own shape, not cropped
  expect(h!.y).toBeLessThan(a!.y + a!.height);
  await expect(page.getByText('A lifeguard searches the night sea for the brother she lost.')).toHaveCount(1);
  await noSideScroll(page);
  await shot(page, 'project');

  await page.getByRole('button', { name: 'Edit project' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Night Swim' });
  await expect(edit.getByLabel(/^Logline/)).toHaveValue(/lifeguard/);
  await shot(page, 'edit');
  await edit.getByLabel(/^Title/).fill('Night Swim II');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Night Swim II' })).toBeVisible();

  await page.goto('/projects');
  await create('Second Reel', 'A projectionist finds a day that never happened.', false);
});

test('the chat button: a member can keep it to Messages', async ({ page }) => {
  await open(page, '/settings', 'member', { chat_icon_setting: true });
  const fab = page.locator('.ifc-chat-fab');
  await expect(fab).toBeVisible();
  const toggle = page.getByRole('switch', { name: 'Show it only in Messages' });
  await toggle.scrollIntoViewIfNeeded();
  await toggle.click();
  await expect(fab).toHaveCount(0);
  await shot(page, 'chat-setting');
  await page.goto('/projects');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(fab).toHaveCount(0);
  await page.goto('/messages');
  await expect(fab).toBeVisible();
});

test('an old profile link opens the member at their current handle', async ({ page }) => {
  await open(page, '/settings', 'member', { handle_choice: true });
  const field = page.getByRole('textbox', { name: 'Handle' });
  const old = await field.inputValue();
  await field.fill('mayashoots');
  await page.getByRole('button', { name: 'Change handle' }).click();
  await expect(page.getByText(/You can still change it one more time now/)).toBeVisible();
  await noSideScroll(page);
  await shot(page, 'handle');
  await page.goto(`/members/${old}`);
  await expect(page).toHaveURL(/\/members\/mayashoots$/);
  await expect(page.getByRole('heading', { level: 1, name: /Maya Okafor/ })).toBeVisible();
});
