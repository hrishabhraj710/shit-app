import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const RESUME_TEXT = `Priya Nair
Staff Backend Engineer
Skills: TypeScript, Node.js, PostgreSQL, Redis, Airflow
Experience:
Built an idempotent payment ledger processing 420 requests per second at p95 latency of 85 ms across 3 regions.
Used Redis idempotency keys and PostgreSQL transactions to eliminate duplicate charges during retries.
Reduced stockouts by 32% across 12 warehouses with safety stock calculation and daily Airflow replenishment runs.
Stored SKU-level demand history and reorder points in PostgreSQL.
`;

interface CapturedQuestion {
  id: string;
  response_format?: string;
  options?: string[];
  correct_option?: string;
  difficulty: number;
  is_remediation?: boolean;
  follow_up_depth?: number;
}

async function demoLogin(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: /One-Click Demo Developer Account/i }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 45_000 });
}

async function uploadResume(page: Page) {
  await page.goto('/#upload');
  await page.waitForFunction(() => {
    const el = document.querySelector('input[type="file"][accept=".pdf,.docx,.txt"]');
    return Boolean(el && Object.keys(el).some((k) => k.startsWith('__reactFiber$')));
  }, undefined, { timeout: 30_000 });
  await page.locator('input[type="file"][accept=".pdf,.docx,.txt"]').setInputFiles({
    name: 'priya-nair.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(RESUME_TEXT),
  });
  await expect(page.getByText('priya-nair.txt')).toBeVisible();
  await page.getByRole('button', { name: /Analyze My Resume/i }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 45_000 });
  await expect(page.getByText('Uploaded Resumes')).toBeVisible();
}

test.describe('SH!T 2.0 adaptive learning journey', () => {
  test('MCQ-first practice, one-remediation cap, keyboard controls, XP and concept mastery', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await demoLogin(page);
    await uploadResume(page);

    // Capture the browser's own session request so the first answer is deterministically wrong.
    let captured: CapturedQuestion[] = [];
    await page.route('**/api/practice/session', async (route) => {
      const response = await route.fetch();
      const raw = await response.text().catch(() => '');
      try {
        const body = JSON.parse(raw) as { questions?: CapturedQuestion[] };
        if (Array.isArray(body.questions)) captured = body.questions;
      } catch {
        // NDJSON stream: capture questions from the final `result` event.
        for (const line of raw.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const ev = JSON.parse(trimmed) as { type?: string; result?: { questions?: CapturedQuestion[] } };
            if (ev.type === 'result' && Array.isArray(ev.result?.questions)) captured = ev.result.questions;
          } catch { /* ping heartbeats or partial chunks */ }
        }
      }
      await route.fulfill({ response });
    });

    await page.locator('a[href^="/practice/"]').first().click();
    await expect(page).toHaveURL(/\/practice\//);
    await expect(page.getByRole('group', { name: 'Answer options' })).toBeVisible({ timeout: 45_000 });
    const options = page.getByRole('group', { name: 'Answer options' }).getByRole('button');
    await expect(options).toHaveCount(4);
    await expect(page.getByText(/0 XP · Lv 1/)).toBeVisible();

    // Hint + pause/resume are available before submitting.
    await page.getByRole('button', { name: /^Hint$/ }).click();
    await expect(page.getByText('Hint', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^Pause$/ }).click();
    await expect(page.getByText('Session paused')).toBeVisible();
    await page.getByRole('button', { name: /Resume challenge/i }).click();
    await expect(page.getByText('Session paused')).toBeHidden();

    const first = captured[0];
    expect(first).toBeTruthy();
    expect(first.response_format).toBe('multiple_choice');
    expect(first.difficulty).toBe(1);
    expect(first.correct_option).toBeUndefined();
    // Read only this synthetic account's local fixture, never send a grading key to the page.
    const {user}=await (await page.request.get('/api/profile')).json();
    expect(user.id).toMatch(/^demo-[a-zA-Z0-9_-]+$/);
    const fixture=JSON.parse(await readFile(`.data/workspaces/${user.id}.json`,'utf8'));
    const key=fixture.questions[first.id].correct_option;
    expect(key).toMatch(/^[A-D]$/);
    const wrongIndex = ['A', 'B', 'C', 'D'].findIndex((l) => l !== key);
    expect(wrongIndex).toBeGreaterThanOrEqual(0);
    // Keyboard A-D selection.
    await page.keyboard.press('abcd'[wrongIndex]);
    await expect(options.nth(wrongIndex)).toHaveClass(/border-neon-green\/60/);
    await page.keyboard.press('Enter');

    await expect(page.getByText(/Gap detected/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/\+5 XP/)).toBeVisible();
    await expect(page.getByText(/Adaptive engine/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Repair the gap/ })).toBeVisible();
    // Detailed breakdown is collapsible.
    await page.getByRole('button', { name: /Show detailed breakdown/ }).click();
    await expect(page.getByText('Score breakdown')).toBeVisible();
    await page.getByRole('button', { name: /Hide detailed breakdown/ }).click();
    await expect(page.getByText('Score breakdown')).toBeHidden();

    await page.getByRole('button', { name: /Repair the gap/ }).click();
    await expect(page.getByText(/Targeted repair/i)).toBeVisible();
    const remOptions = page.getByRole('group', { name: 'Answer options' }).getByRole('button');
    await expect(remOptions).toHaveCount(4);
    // Skip remediation without creating a follow-up chain.
    await page.getByRole('button', { name: /^Skip$/ }).click();
    await expect(page.getByText(/Targeted repair/i)).toBeHidden();

    // Submit subsequent challenges by clicking the first option until the completion screen.
    for (let i = 0; i < 24; i++) {
      if (await page.getByRole('heading', { name: 'Challenge complete' }).isVisible()) break;

      const repair = page.getByRole('button', { name: /Repair the gap/ });
      if (await repair.isVisible()) {
        await repair.click();
        await expect(page.getByText(/Targeted repair/i)).toBeVisible();
        // A remediation is allowed only once per original question; never a chain.
        await expect(page.getByRole('button', { name: /Repair the gap/ })).toHaveCount(0);
        const skip = page.getByRole('button', { name: /^Skip$/ });
        if (await skip.isVisible()) {
          await skip.click();
          await expect(page.getByText(/Targeted repair/i)).toBeHidden();
        }
        continue;
      }

      const mcq = page.getByRole('group', { name: 'Answer options' });
      if (await mcq.count() > 0) {
        await mcq.getByRole('button').first().click();
      } else if (await page.locator('input[type="number"]').count() > 0) {
        await page.locator('input[type="number"]').first().fill('400');
      } else {
        await page.locator('textarea').first().fill('Grounded explanation with the documented metrics and trade-offs.');
      }

      const submit = page.getByRole('button', { name: /Submit Answer/ });
      await expect(submit).toBeEnabled({ timeout: 10_000 });
      await submit.click();

      const action = page.getByRole('button', { name: /Next Challenge|View Results|Repair the gap/ });
      await expect(action).toBeVisible({ timeout: 30_000 });
      const label = ((await action.textContent()) || '').trim();
      await action.click();

      if (/Repair the gap/i.test(label)) {
        // Single-remediation path: answer the remediation, then continue.
        await expect(page.getByText(/Targeted repair/i)).toBeVisible();
        const mcqRem = page.getByRole('group', { name: 'Answer options' });
        if (await mcqRem.count() > 0) {
          await mcqRem.getByRole('button').first().click();
        } else {
          await page.locator('textarea').first().fill('Grounded remediation answer.');
        }
        const submitRem = page.getByRole('button', { name: /Submit Answer/ });
        if (await submitRem.isEnabled().catch(() => false)) await submitRem.click();
        const afterRem = page.getByRole('button', { name: /Next Challenge|View Results/ });
        await expect(afterRem).toBeVisible({ timeout: 30_000 });
        await afterRem.click();
      }
      // Next Challenge / View Results clicked.
    }

    await expect(page.getByRole('heading', { name: 'Challenge complete' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Earned this run')).toBeVisible();
    await expect(page.getByText(/total XP/)).toBeVisible();
    await expect(page.getByText('Best correct streak')).toBeVisible();

    // Dashboard and mastery reflect persisted gameplay state.
    await page.goto('/dashboard');
    await expect(page.getByText('Player Level')).toBeVisible();
    await expect(page.getByText('Total XP')).toBeVisible();
    await expect(page.getByText('Correct Streak')).toBeVisible();
    await expect(page.getByText(/Concepts Mastered/)).toBeVisible();

    await page.goto('/mastery');
    await expect(page.getByRole('heading', { name: /Mastery & Weaknesses/i })).toBeVisible();
    await expect(page.getByText(/States advance with repeated evidence/)).toBeVisible();
    await expect(page.getByText('Concept-specific mastery')).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
