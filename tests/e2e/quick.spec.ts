import { test, expect, type Page } from '@playwright/test';
import { resume } from '../quiz-fixtures';

async function clock(page: Page) {
  await page.evaluate(() => {
    const trace: { event: string; at: number }[] = [];
    Object.assign(window, { quizTrace: trace });
    const panel = document.querySelector('[aria-label="Quick quiz"]')!;
    for (const type of ['click', 'change']) {
      panel.addEventListener(
        type,
        (e) => {
          const el = e.target as HTMLInputElement;
          if (type === 'click' && el.tagName === 'BUTTON')
            trace.push({ event: el.textContent!, at: performance.now() });
          if (type === 'change' && el.type === 'radio') trace.push({ event: 'pick', at: performance.now() });
        },
        true,
      );
    }
    let last = '';
    const frame = () => {
      const radio = panel.querySelector<HTMLInputElement>('input[type=radio]:enabled');
      const result = !radio && panel.querySelector('h2')?.textContent?.startsWith('Score ·');
      const next = result
        ? 'score'
        : radio
          ? radio.value + !!panel.querySelector(':checked[type=radio]')
          : '';
      if (next !== last && next)
        trace.push({
          event: result ? 'score' : next.endsWith('true') ? 'selected' : 'ready',
          at: performance.now(),
        });
      last = next;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
async function dump(page: Page) {
  console.log(
    'TRACE',
    JSON.stringify(
      await page.evaluate(() => {
        const trace = (window as unknown as { quizTrace: { event: string; at: number }[] }).quizTrace;
        return trace.map(({ event, at }, i) => [event, Math.round(at - (trace[i - 1]?.at ?? at))]);
      }),
    ),
  );
}
test('private PDF through score, lost ack, refresh and revision', async ({ page }) => {
  await page.request.post('/api/auth/login', { data: { mode: 'demo' } });
  const pdf = await page.context().newPage();
  await pdf.setContent(resume);
  const buffer = await pdf.pdf();
  await pdf.close();
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Quick quiz' });
  const radio = panel.getByRole('radio').first();
  const submit = panel.getByRole('button', { name: 'Submit & next' });
  await expect(panel.getByRole('button', { name: 'Upload résumé' })).toBeEnabled();
  await panel
    .locator('input[type=file]')
    .setInputFiles({ name: 'beta.pdf', mimeType: 'application/pdf', buffer });
  page.on('response', (r) => {
    if (r.url().endsWith('/api/quiz'))
      console.log('SERVER', r.headers()['x-quiz-trace'], r.status(), r.headers()['server-timing']);
  });
  await clock(page);
  await panel.getByText('Start from résumé').click();
  await expect(radio).toBeEnabled();
  await expect(panel).toContainText('Résumé skill · SQL');
  const order = await panel
    .getByRole('radio')
    .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  await dump(page);
  await page.reload();
  await panel.getByText(/Resume quiz/).waitFor();
  await clock(page);
  await panel.getByText(/Resume quiz/).click();
  await expect(radio).toBeEnabled();
  expect(
    await panel.getByRole('radio').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value)),
  ).toEqual(order);
  await radio.focus();
  await page.keyboard.press('Space');
  await page.route(
    '**/api/quiz',
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await submit.click();
  await expect(panel).toContainText('Save unconfirmed');
  await expect(radio).toBeChecked();
  await panel.getByText('Retry save').click();
  await expect(panel).toContainText('Question 2 of 10');
  let project = 0;
  for (let i = 2; i <= 10; i++) {
    await expect(panel).toContainText(`Question ${i} of 10`);
    if ((await panel.innerText()).includes('Project scenario')) project++;
    await radio.click();
    await submit.click();
  }
  await expect(panel).toContainText('Score ·');
  await dump(page);
  expect(project).toBe(2);
  await panel.getByText('Yes', { exact: true }).click();
  await expect(panel).toContainText('Saved privately');
  await panel.getByText('Choose next practice').click();
  await panel.getByText(/SQL · Revision/).click();
  await expect(radio).toBeEnabled();
  await dump(page);
  await page.request.delete('/api/profile');
});
test('sample keyboard practice and cancelled delayed response', async ({ page }) => {
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Quick quiz' });
  await expect(panel).toContainText('Sign in to upload');
  await panel.getByRole('checkbox').check();
  await clock(page);
  await panel.getByText('Try a sample').click();
  const radio = panel.getByRole('radio').first();
  await radio.focus();
  await page.keyboard.press('Space');
  await panel.getByText('Check answer').click();
  await panel.getByText('Next', { exact: true }).click();
  await expect(radio).toBeEnabled();
  await dump(page);
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  await panel.getByText('Back to quizzes').click();
  await page.route(
    '**/api/quiz?sample=1',
    async (route) => {
      const response = await route.fetch();
      await panel.getByText('Cancel').click();
      await route.fulfill({ response }).catch(() => {});
    },
    { times: 1 },
  );
  await panel.getByText('Try a sample').click();
  await expect(panel).toContainText('Stopped waiting');
  await expect(radio).toHaveCount(0);
});

test('two tabs, sparse profiles, private report, replacement and deletion', async ({ page, context }) => {
  await page.request.post('/api/auth/login', { data: { mode: 'demo' } });
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Quick quiz' });
  await expect(panel.getByText('Upload résumé', { exact: true })).toBeEnabled();
  async function load(text: string) {
    await panel
      .locator('input[type=file]')
      .setInputFiles({ name: 'test.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
    await panel.getByText('Start from résumé').click();
  }
  await load('Student. History and art.');
  await expect(panel).toContainText('No reliable match');
  await load('Skills: Finance');
  await expect(panel).toContainText('Short quiz');
  await panel.getByRole('button', { name: 'Finance · 3' }).click();
  await expect(panel).toContainText('Question 1 of 3');
  const other = await context.newPage();
  await other.goto('/');
  await other.getByText(/Resume quiz/).click();
  await expect(other.getByRole('radio').first()).toBeEnabled();
  await panel.getByRole('combobox').selectOption('Duplicate');
  await expect(panel).toContainText('Reported privately');
  await Promise.all(
    [page, other].map(async (p) => {
      await p.getByRole('radio').first().click();
      await p.getByText('Submit & next').click();
    }),
  );
  await expect
    .poll(async () =>
      Promise.all([page, other].map((p) => p.getByText('Question 2 of 3', { exact: false }).count())).then(
        (ns) => ns[0] + ns[1],
      ),
    )
    .toBe(1);
  await page.reload();
  await panel.getByText(/Resume quiz/).click();
  await expect(panel).toContainText('Question 2 of 3');
  await panel.getByText('Skip', { exact: true }).click();
  await expect(panel).toContainText('Question 3 of 3');
  await panel.getByText('Skip', { exact: true }).click();
  await expect(panel).toContainText('Score ·');
  await page.request.delete('/api/profile');
  await other.reload();
  await expect(other.getByText('Sign in to upload résumé')).toBeVisible();
  await expect(other.getByText(/Resume quiz/)).toHaveCount(0);
});

test('bounded foreground wait with a fake clock', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Quick quiz' });
  await expect(panel).toContainText('Sign in to upload');
  let finish!: () => void;
  const hold = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route('**/api/quiz?sample=1', async (route) => {
    await hold;
    await route.abort().catch(() => {});
  });
  await panel.getByText('Try a sample').click();
  await page.clock.fastForward(1100);
  await expect(panel).toContainText('Still waiting');
  await page.clock.fastForward(4000);
  await expect(panel.getByText('Cancel')).toBeEnabled();
  await page.clock.fastForward(5000);
  await expect(panel).toContainText('Time limit reached');
  finish();
});
