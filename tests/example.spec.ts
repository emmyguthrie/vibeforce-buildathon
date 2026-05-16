import { test, expect } from '@playwright/test';

test('playwright.dev loads', async ({ page }) => {
  await page.goto('https://playwright.dev/', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveTitle(/Playwright/i);
  await expect(page.locator('body')).toBeVisible();
});
