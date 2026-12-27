import { test, expect } from '@playwright/test';

const RESUME_TEXT = `Jane Doe
Senior Backend Engineer
Skills: Python, SQL, Docker, Redis, FastAPI
Experience:
Led payments migration at Acme Corp, reducing checkout latency by 42% and increasing throughput from 1200 to 2400 requests per second across 3 regions.
Built a Redis caching layer that cut database reads by 65% and saved $18,000 monthly.
Designed idempotent webhook processing with PostgreSQL, achieving 99.95% delivery reliability for 2.4M monthly events.
Education: B.Tech Computer Science, State University, 2019
`;

async function demoLogin(page: import('@playwright/test').Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: /One-Click Demo Developer Account/i }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 45_000 });
}

test.describe('SH!T core user journey (deterministic mode)', () => {
  test('demo auth -> resume upload -> dashboard -> practice -> mastery/history/profile -> delete', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await demoLogin(page);
    await expect(page.getByRole('heading', { name: /Welcome back/i })).toBeVisible();

    // Upload real resume text via hidden file input and observe real progress UI.
    await page.goto('/#upload');
    // Wait for React hydration so the file input's onChange handler is attached.
    await page.waitForFunction(() => {
      const el = document.querySelector('input[type="file"][accept=".pdf,.docx,.txt"]');
      return Boolean(el && Object.keys(el).some((k) => k.startsWith('__reactFiber$')));
    }, undefined, { timeout: 30_000 });
    await page.locator('input[type="file"][accept=".pdf,.docx,.txt"]').setInputFiles({
      name: 'jane-doe.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(RESUME_TEXT),
    });
    await expect(page.getByText('jane-doe.txt')).toBeVisible();
    await page.getByRole('button', { name: /Analyze My Resume/i }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 45_000 });
    await expect(page.getByText('Uploaded Resumes')).toBeVisible();
    await expect(page.getByText('jane-doe.txt')).toBeVisible();

    // Start a practice session from the first project card.
    const practiceLink = page.locator('a[href^="/practice/"]').first();
    await expect(practiceLink).toBeVisible();
    await practiceLink.click();
    await expect(page).toHaveURL(/\/practice\//);

    // Answer the first question using the streaming submission path.
    await expect(page.getByRole('button', { name: /Submit Answer/i })).toBeVisible({ timeout: 30_000 });
    const mcOptions = page.locator('button.w-full.text-left.p-4');
    if (await mcOptions.count() > 0) {
      await mcOptions.first().click();
    } else if (await page.locator('input[type="number"]').count() > 0) {
      await page.locator('input[type="number"]').first().fill('42');
    } else {
      await page.locator('textarea').first().fill('I reduced checkout latency by 42% using profiling and caching while maintaining correctness.');
    }
    const submitBtn = page.getByRole('button', { name: /Submit Answer/i });
    await expect(submitBtn).toBeEnabled({ timeout: 10_000 });
    await submitBtn.click();
    await expect(page.getByText(/Correct|Incorrect|Partially correct|Evaluation/i).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');

    // Mastery, history, profile pages render persisted data.
    await page.goto('/mastery');
    await expect(page.getByRole('heading', { name: /Mastery & Weaknesses/i })).toBeVisible();
    await expect(page.getByText('Performance by difficulty level')).toBeVisible();

    await page.goto('/history');
    await expect(page.getByRole('heading', { name: /Interview History/i })).toBeVisible();
    await expect(page.getByText('Practice Sessions')).toBeVisible();
    await expect(page.getByText('Answer Attempts')).toBeVisible();

    await page.goto('/profile');
    const nameInput = page.locator('input[type="text"]').first();
    await nameInput.fill('E2E Candidate');
    await page.getByRole('button', { name: /Save Profile/i }).click();
    await expect(page.getByText('Saved Changes')).toBeVisible({ timeout: 10_000 });

    // Delete account closes the session and removes the workspace data.
    await page.getByRole('button', { name: /Delete Account/i }).click();
    if (await page.getByRole('button', { name: /Confirm|Yes, delete/i }).count()) {
      await page.getByRole('button', { name: /Confirm|Yes, delete/i }).click();
    }
    await expect(page).toHaveURL(/\/$|\/login/, { timeout: 15_000 });

    expect(consoleErrors).toEqual([]);
  });

  test('admin quality dashboard requires authorization and shows measured-only data', async ({ page, browser }) => {
    await page.goto('/admin/ai-quality');
    await expect(page.getByText(/Forbidden|set AI_DASHBOARD_TOKEN/i)).toBeVisible();

    const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-ai-admin-token': 'playwright-e2e-admin-token' } });
    const admin = await ctx.newPage();
    await admin.goto('/admin/ai-quality');
    await expect(admin.getByRole('heading', { name: /AI Quality Dashboard/i })).toBeVisible();
    await expect(admin.getByText('Eval status')).toBeVisible();
    await expect(admin.getByText('Model Availability & Quality Leaderboard (measured only)')).toBeVisible();
    await expect(admin.getByText('Repeated-Run Statistics (mean / stddev / 95% CI)')).toBeVisible();
    await ctx.close();
  });

  test('unauthenticated dashboard shows no private resume/session data', async ({ page }) => {
    await page.goto('/dashboard');
    // Production/auth-gated behavior may redirect anonymous users to login.
    // Either outcome is acceptable as long as no private workspace data is exposed.
    const loginHeading = page.getByRole('heading', { name: /Welcome Back/i });
    const emptyUploads = page.getByText('Uploaded Resumes (0)');
    const outcome = await Promise.race([
      loginHeading.waitFor({ state: 'visible', timeout: 15_000 }).then(() => 'login' as const),
      emptyUploads.waitFor({ state: 'visible', timeout: 15_000 }).then(() => 'empty' as const),
    ]);
    if (outcome === 'login') {
      await expect(page.getByText('No practice sessions yet.')).toHaveCount(0);
      await expect(page.getByText('jane-doe.txt')).toHaveCount(0);
      return;
    }
    await expect(page.getByText('No resumes uploaded yet.')).toBeVisible();
    await expect(page.getByText('No practice sessions yet.')).toBeVisible();
  });
});
