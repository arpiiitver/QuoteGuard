import { expect, test } from '@playwright/test';

test('a visitor can step through the recorded demo', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Quote comparison' })).toContainText('4.96');
  await page.getByRole('button', { name: 'Next step' }).click();
  await expect(page.getByText('Draft counteroffer')).toBeVisible();
  await page.getByRole('link', { name: 'Results' }).click();
  await expect(page.getByRole('heading', { name: 'What each part is worth' })).toBeVisible();
});

test('a buyer can negotiate a live request to a deal', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Run it live/ }).click();
  await expect(page.getByText('Live request')).toBeVisible();
  await page.getByRole('button', { name: 'Negotiate' }).nth(2).click();

  const message = page.getByLabel('Message to the supplier');
  await expect(message).toBeVisible();
  await message.fill('We can pay 4.40 at most.');
  await page.getByRole('button', { name: 'Approve and send' }).click();
  await expect(page.getByRole('alert')).toContainText('reveals our budget limit');
  await page.getByLabel('Or tell the agent what to change').fill('Do not mention money we have');
  await page.getByRole('button', { name: 'Redraft' }).click();

  const deal = page.getByText(/^Deal at /);
  for (let i = 0; i < 6 && !(await deal.isVisible()); i++) {
    const approve = page.getByRole('button', { name: 'Approve and send' });
    await expect(approve.or(deal)).toBeVisible();
    if (await deal.isVisible()) break;
    const shown = await message.inputValue();
    expect(shown).not.toContain('4.40');
    await approve.click();
    await expect(page.getByText('The agent is working').or(deal)).toBeVisible().catch(() => {});
    await expect(approve.or(deal)).toBeVisible();
  }
  await expect(deal).toBeVisible();
  await page.getByText('Audit log').click();
  await expect(page.getByText('Accepted, Tamarind Tools').or(page.getByText(/approved: accept, Tamarind/i))).toBeVisible();
});

test('nothing overflows on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Quote comparison' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
