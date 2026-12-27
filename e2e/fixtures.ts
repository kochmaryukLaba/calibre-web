import { expect, test as base, type Locator, type Page } from '@playwright/test';

/** The demo is seeded around the current time, so a fixed one keeps every run the same. */
const NOW = process.env.E2E_NOW ?? '2027-01-13T11:00:00.000Z';

/** Every test fails on console errors, uncaught exceptions and requests to other hosts. */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') problems.push(`console: ${message.text()}`);
      });
      page.on('pageerror', (error) => problems.push(`exception: ${error.message}`));
      await page.route(
        (url) => url.protocol.startsWith('http') && url.hostname !== 'localhost',
        (route) => {
          problems.push(`outside request: ${route.request().url()}`);
          return route.abort();
        },
      );
      await page.clock.setFixedTime(NOW);
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function expectNoSidewaysScroll(page: Page) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(extra, 'pixels wider than the screen').toBeLessThanOrEqual(0);
}

/** Opens a workshop page and signs in when the workshop asks who is there. */
export async function openWorkshop(page: Page, path: string, person = 'Owner') {
  await page.goto(path);
  const signIn = page.getByRole('button', { name: new RegExp(`^${person}`) });
  const heading = page.getByRole('heading', { name: /^(Workshop Board|Your bench|Bench Schedule)$/ });
  await expect(signIn.or(heading).first()).toBeVisible();
  if (await signIn.isVisible()) await signIn.click();
  await expect(heading).toBeVisible();
}

/** Moves the focus with Tab only, the way a keyboard user gets there. */
export async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let i = 0; i < 80; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab never reached ${target}`);
}

/** Share of clearly green pixels in the picture of the watch, from 0 to 1. */
export async function greenShare(page: Page, stage: Locator) {
  const png = (await stage.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data: rgba } = context.getImageData(0, 0, image.width, image.height);
    let green = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 1] > 25 && rgba[i + 1] > rgba[i] * 1.4 && rgba[i + 1] > rgba[i + 2] * 1.1) green++;
    }
    return green / (rgba.length / 4);
  }, png);
}
