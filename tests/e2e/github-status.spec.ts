import { test, expect } from '@playwright/test';

test('GitHub distinguishes signed-out, unavailable and unconfigured states', async ({ page }) => {
  await page.goto('/#upload');
  const panel = page.getByRole('region', { name: 'GitHub repository ingestion' });
  const login = panel.getByRole('link', { name: 'Log in to connect GitHub' });
  await expect(login).toHaveAttribute('href', '/login?next=%2F%23upload');
  await expect(panel).not.toContainText('Not configured');
  const refresh = panel.getByRole('button', { name: 'Refresh GitHub status' });
  let status = 503;
  let configured = false;
  await page.route('**/api/github/status', route => route.fulfill({status, json: {configured}}));
  await refresh.click();
  await expect(panel).toContainText('Status unavailable');
  await expect(panel).not.toContainText('Not configured');
  status = 200;
  await refresh.click();
  await expect(panel).toContainText('Not configured');
  configured = true;
  await refresh.click();
  await expect(panel.getByRole('link', {name: 'Connect GitHub'})).toHaveAttribute('href','/api/github/connect?returnTo=%2F%23upload');
  status = 401;
  await refresh.click();
  await login.click();
  await expect(page).toHaveURL(/\/login\?next=%2F%23upload/);
  await page.getByRole('button', { name: /One-Click Demo Developer Account/i }).click();
  await expect(page).toHaveURL(/\/#upload$/);
  await page.request.delete('/api/profile');
});
