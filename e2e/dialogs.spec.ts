import { expect, openWorkshop, test } from './fixtures.ts';

test('Escape answers the question and leaves the order open', async ({ page }) => {
  await openWorkshop(page, '/workshop?order=bk-1039');
  const drawer = page.getByRole('dialog').filter({ hasText: 'CS-1039' }).first();
  const addPhoto = drawer.getByRole('button', { name: 'Add photo' });
  const bin = drawer.getByRole('button', { name: /^Remove photo:/ }).first();
  const question = page.getByRole('dialog', { name: 'Remove this photo?' });

  await bin.press('Enter');
  await expect(question.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(bin).toBeFocused();

  // After the removal its button is gone, so the focus goes to "Add photo"
  const photos = drawer.getByRole('button', { name: /^Open photo:/ });
  const before = await photos.count();
  await bin.press('Enter');
  await question.getByRole('button', { name: 'Remove photo' }).press('Enter');
  await expect(photos).toHaveCount(before - 1);
  await expect(addPhoto).toBeFocused();

  // With no question on the screen Escape closes the order
  await page.keyboard.press('Escape');
  await expect(addPhoto).toHaveCount(0);
});

test('Escape keeps an order from being cancelled', async ({ page }) => {
  await openWorkshop(page, '/workshop?order=bk-1040');
  const status = page.getByRole('dialog').getByLabel('Status').first();
  const question = page.getByRole('dialog', { name: 'Cancel order CS-1040?' });

  await status.focus();
  await status.selectOption('cancelled');
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(status).toHaveValue('received');
  await expect(status).toBeFocused();
});

test('signing in and out moves the focus to the new page', async ({ page }) => {
  await page.goto('/workshop');
  await page.getByRole('button', { name: /^Front desk/ }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Workshop Board' })).toBeFocused();
  await page.getByRole('button', { name: /^Sign out/ }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Who is at work?' })).toBeFocused();

  // An order opened by a link keeps the focus inside
  await page.goto('/workshop?order=bk-1040');
  await page.getByRole('button', { name: /^Owner/ }).press('Enter');
  const drawer = page.getByRole('dialog');
  await expect(drawer).toContainText('CS-1040');
  await expect
    .poll(() => drawer.evaluate((el) => el.contains(document.activeElement)))
    .toBe(true);
});

test('the stage of a new photo follows the order until it is picked', async ({ page }) => {
  await openWorkshop(page, '/workshop?order=bk-1040');
  const drawer = page.getByRole('dialog');
  const status = drawer.getByLabel('Status').first();
  const stage = drawer.getByLabel('Stage of the photo');

  await expect(stage).toHaveValue('intake');
  await status.selectOption('in_service');
  await expect(stage).toHaveValue('bench');
  await stage.selectOption('intake');
  await status.selectOption('ready');
  await expect(status).toHaveValue('ready');
  await expect(stage).toHaveValue('intake');
});
