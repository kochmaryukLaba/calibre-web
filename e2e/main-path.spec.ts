import {
  expect,
  expectNoSidewaysScroll,
  greenShare,
  openWorkshop,
  tabTo,
  test,
} from './fixtures.ts';

test('a booked watch is in the tracker with its finish', async ({ page }) => {
  await page.goto('/book?class=diver');
  await page.getByRole('radio', { name: 'Abyss 300M Emerald' }).click();
  await page.getByRole('checkbox', { checked: false }).first().click();
  await expectNoSidewaysScroll(page);
  await page.getByRole('button', { name: 'Choose Time' }).click();

  await page.getByRole('button', { name: /Ready:/ }).first().click();
  await expectNoSidewaysScroll(page);
  await page.getByRole('button', { name: 'Continue to Details' }).click();

  await page.getByLabel('Full name').fill('Test Visitor');
  await page.getByLabel('Phone number').fill('+1 (415) 555-0190');
  await expectNoSidewaysScroll(page);
  await page.getByRole('button', { name: 'Confirm Booking' }).click();

  const heading = page.getByRole('heading', { name: /^Order CS-\d{4}$/ });
  await expect(heading).toBeVisible();
  await expect(page.getByText('Test Visitor')).toBeVisible();
  await expectNoSidewaysScroll(page);
  const number = (await heading.innerText()).match(/CS-\d{4}/)![0];

  await page.goto('/track');
  const status = page.getByRole('region', { name: 'Order status' });
  const watch = status.locator('canvas').first();
  await expect(watch).toBeVisible();

  await page.getByLabel('Service order number').fill(number);
  await page.getByRole('button', { name: 'Track', exact: true }).click();
  await expect(status).toContainText(number);
  await expect(status).toContainText('Your booking is confirmed.');
  await expect.poll(() => greenShare(page, watch), { timeout: 20_000 }).toBeGreaterThan(0.02);
  await expectNoSidewaysScroll(page);
});

test('the owner approves additional work', async ({ page }) => {
  await page.goto('/track?order=CS-1035');
  const status = page.getByRole('region', { name: 'Order status' });
  await expect(status).toContainText(/\$830\s*→\s*\$1,090/);
  await status.getByRole('button', { name: 'Approve for $260' }).click();

  await expect(status.getByRole('button', { name: /^Approve/ })).toHaveCount(0);
  await expect(page.getByText('$1,090').first()).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test('an order is moved and put back', async ({ page, isMobile }) => {
  await openWorkshop(page, '/workshop/schedule?date=2027-01-16');
  const block = page.locator('button[title^="CS-1040"]').filter({ visible: true });
  await expect(block).toHaveAttribute('title', /10:00–12:40 UTC$/);
  await expectNoSidewaysScroll(page);

  if (!isMobile) {
    // Drag from Henrik at 10:00 to Marco at 14:00
    const lane = page.locator('.contents', { hasText: 'Marco Bellini' }).locator('.h-28');
    const from = (await block.boundingBox())!;
    const to = (await lane.boundingBox())!;
    await page.mouse.move(from.x + 15, from.y + 15);
    await page.mouse.down();
    await page.mouse.move(to.x + (to.width * 4) / 9 + 23, to.y + 40, { steps: 12 });
    await expect(page.locator('[data-drop="free"]')).toContainText('14:00');
    await page.mouse.up();
    await expect(block).toHaveAttribute('title', /14:00–16:40 UTC$/);
    await expect(page.getByText('CS-1040 moved to Marco Bellini, 14:00')).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
  } else {
    // A phone has no dragging between benches: the order itself offers the move
    await block.click();
    const drawer = page.getByRole('dialog');
    const panel = drawer.getByRole('region', { name: 'Move order' });
    const move = async (watchmaker: string, time: string) => {
      await drawer.getByRole('button', { name: 'Move', exact: true }).click();
      await panel.getByLabel('Watchmaker').selectOption({ label: watchmaker });
      await panel.getByRole('button', { name: time, exact: true }).click();
      await expectNoSidewaysScroll(page);
      await panel.getByRole('button', { name: 'Move order' }).click();
      await expect(panel).toHaveCount(0);
    };
    await move('Marco Bellini', '14:00');
    await expect(block).toHaveAttribute('title', /14:00–16:40 UTC$/);
    await move('Henrik Lindholm', '10:00');
  }
  await expect(block).toHaveAttribute('title', /10:00–12:40 UTC$/);
});

test('a watchmaker sees only their own bench', async ({ page }) => {
  const sections = page.getByRole('navigation', { name: 'Workshop sections' });
  const dialog = page.getByRole('dialog');
  // CS-1040 belongs to Henrik and CS-1038 to Marco, both wait in Received
  const own = page.getByText('CS-1040', { exact: true }).filter({ visible: true });
  const foreign = page.getByText('CS-1038', { exact: true }).filter({ visible: true });

  await openWorkshop(page, '/workshop');
  await expect(sections.getByRole('link', { name: 'Overview' })).toBeVisible();
  await expect(own).toHaveCount(1);
  await expect(foreign).toHaveCount(1);
  await page.getByRole('button', { name: /^Sign out/ }).click();

  await openWorkshop(page, '/workshop', 'Henrik Lindholm');
  await expect(sections.getByRole('link', { name: 'Schedule' })).toBeVisible();
  await expect(sections.getByRole('link', { name: 'Overview' })).toHaveCount(0);
  await expect(own).toHaveCount(1);
  await expect(foreign).toHaveCount(0);
  await expectNoSidewaysScroll(page);

  // A link does not open what the menu hides
  await page.goto('/workshop?order=bk-1040');
  await expect(dialog).toContainText('CS-1040');
  await page.goto('/workshop?order=bk-1038');
  await expect(page.getByText('CS-1038 is on the bench of Marco Bellini.')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.goto('/workshop/overview');
  await expect(
    page.getByRole('heading', { name: 'Only the owner sees this page' }),
  ).toBeVisible();

  // His schedule for a day when all four watchmakers are busy
  await page.goto('/workshop/schedule?date=2027-01-13');
  const blocks = page.locator('button[title^="CS-"]').filter({ visible: true });
  await expect(blocks).toHaveCount(1);
  await expect(blocks).toHaveAttribute('title', /^CS-1035/);
});

test('a watch is booked with the keyboard only', async ({ page, isMobile }) => {
  test.skip(isMobile, 'A phone has no keyboard');
  await page.goto('/book');
  const press = async (name: string | RegExp) => {
    await tabTo(page, page.getByRole('button', { name }).first());
    await page.keyboard.press('Enter');
  };
  const service = page.getByRole('checkbox').last();
  await tabTo(page, service);
  await page.keyboard.press('Space');
  await expect(service).toBeChecked();
  await press('Choose Time');
  await press(/Ready:/);
  await press('Continue to Details');
  await tabTo(page, page.getByLabel('Full name'));
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Keyboard Visitor');
  await press('Confirm Booking');
  await expect(page.getByRole('heading', { name: /^Order CS-\d{4}$/ })).toBeVisible();
  await expect(page.getByText('Keyboard Visitor')).toBeVisible();
});
