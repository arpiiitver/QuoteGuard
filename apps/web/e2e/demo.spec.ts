import { expect, test } from '@playwright/test';

test('a visitor can step through the recorded demo', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Try the demo' }).first().click();
  await expect(page.getByRole('region', { name: 'Quote comparison' })).toContainText('4.96');
  await page.getByRole('button', { name: 'Check quote' }).first().click();
  await expect(page.getByRole('dialog').locator('mark').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Start negotiating' }).click();
  for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Approve and send' }).click();
  await expect(page.getByText('Deal at 3.74')).toBeVisible();
  // The next supplier's letterhead is in capitals. The demo must still move to it.
  await page.getByRole('button', { name: 'Start with Kestrel' }).click();
  await expect(page.getByRole('button', { name: /Kestrel Metalworks/, pressed: true })).toBeVisible();
  await page.getByRole('link', { name: 'Results' }).click();
  await expect(page.getByRole('heading', { name: 'What each part is worth' })).toBeVisible();
});

test('a buyer can negotiate a live request to a deal', async ({ page }) => {
  await page.goto('/#/demo');
  await page.getByRole('button', { name: 'Run it live' }).click();
  await expect(page.getByText('A live run in free mode')).toBeVisible();
  await page.getByRole('button', { name: 'Start negotiating' }).nth(2).click();

  const message = page.getByLabel('Message to the supplier');
  await expect(message).toBeVisible();
  await message.fill('We can pay 4.40 at most.');
  await page.getByRole('button', { name: 'Approve and send' }).click();
  await expect(page.getByRole('alert')).toContainText('reveals our budget limit');
  await page.getByRole('button', { name: 'Ask for changes' }).click();
  await page.getByLabel('What should the agent change?').fill('Do not mention money we have');
  await page.getByRole('button', { name: 'Write a new draft' }).click();

  // The old draft stays on screen until the server has taken the request.
  await expect(message).not.toHaveValue('We can pay 4.40 at most.');

  const deal = page.getByText(/^Deal at /);
  for (let i = 0; i < 6 && !(await deal.isVisible()); i++) {
    const approve = page.getByRole('button', { name: 'Approve and send' });
    await expect(approve.or(deal)).toBeVisible();
    if (await deal.isVisible()) break;
    const shown = await message.inputValue();
    expect(shown).not.toContain('4.40');
    await approve.click();
    await expect(page.getByText('The agent is working on').or(deal)).toBeVisible().catch(() => {});
    await expect(approve.or(deal)).toBeVisible();
  }
  await expect(deal).toBeVisible();
  await page.getByRole('button', { name: /Activity/ }).click();
  await expect(page.getByText('Accepted, Tamarind Tools').or(page.getByText(/approved: accept, Tamarind/i))).toBeVisible();
});

test('nothing overflows on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await width()).toBeLessThanOrEqual(375);
  await page.goto('/#/demo');
  await expect(page.getByRole('region', { name: 'Quote comparison' })).toBeVisible();
  expect(await width()).toBeLessThanOrEqual(375);
  await page.getByRole('button', { name: 'Next step' }).click();
  await expect(page.getByRole('button', { name: 'Approve and send' })).toBeVisible();
  expect(await width()).toBeLessThanOrEqual(375);
});
