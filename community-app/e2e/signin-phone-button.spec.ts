import { expect, test } from '@playwright/test';

test('signed out, the phone top bar offers Sign in; wider screens keep both', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ifc-demo-session', JSON.stringify({ state: { accountId: 'visitor', joinedMemberId: null }, version: 0 })));
  await page.goto('/');
  const bar = page.locator('header').first();
  const join = bar.getByRole('link', { name: 'Request an invite' });
  const signIn = bar.getByRole('link', { name: 'Sign in' });
  await expect(signIn).toHaveCount(1);
  await expect(signIn).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) < 640) await expect(join).toHaveCount(0);
  else await expect(join).toBeVisible();
  await signIn.click();
  await expect(page).toHaveURL(/\/sign-in/);
});
