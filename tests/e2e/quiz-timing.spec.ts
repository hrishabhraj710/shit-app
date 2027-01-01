import { test, expect } from '@playwright/test';
import { resume } from '../quiz-fixtures';

// Sequential loopback runs only. No calls to any model or remote origin.
test('local quiz timings', async ({ page, baseURL }) => {
  test.skip(process.env.QUIZ_TIMING !== '1');
  expect(baseURL).toBe('http://127.0.0.1:3100');
  await page.request.post('/api/auth/login', { data: { mode: 'demo' } });
  const pdf = await page.context().newPage();
  await pdf.setContent(resume);
  const bytes = await pdf.pdf();
  await pdf.close();
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Quick quiz' });
  await expect(panel.getByText('Upload résumé', { exact: true })).toBeEnabled();
  const ready = panel.getByRole('radio').first();
  const values: Record<string, number[]> = {};
  async function measure(name: string, button: string, count: number) {
    values[name] = [];
    for (let i = 0; i < count; i++) {
      if (name === 'pdf') {
        // Padding before the EOF marker leaves object and xref offsets intact.
        const end = bytes.lastIndexOf('%%EOF');
        const buffer = Buffer.concat([
          bytes.subarray(0, end),
          Buffer.alloc(1000000 - bytes.length, 32),
          bytes.subarray(end),
        ]);
        buffer.write(`%${i}\n`, end);
        await panel
          .locator('input[type=file]')
          .setInputFiles({ name: 'beta.pdf', mimeType: 'application/pdf', buffer });
      }
      const ms = await panel.evaluate(async (el, label) => {
        const btn = Array.from(el.querySelectorAll('button')).find((b) => b.innerText.startsWith(label));
        if (!btn || btn.disabled) throw Error('missing control');
        const start = performance.now();
        btn.click();
        while (performance.now() - start < 11000) {
          await new Promise(requestAnimationFrame);
          const input = el.querySelector<HTMLInputElement>('input[type=radio]:enabled');
          if (input && input.getClientRects().length) return performance.now() - start;
        }
        throw Error('timeout');
      }, button);
      values[name].push(Math.round(ms));
      await expect(ready).toBeEnabled();
      await panel.getByText('Back to quizzes').evaluate((button: HTMLElement) => button.click());
      await expect(ready).toHaveCount(0);
    }
    const sorted = [...values[name]].sort((a, b) => a - b);
    console.log(
      'TIMING',
      name,
      count,
      values[name][0],
      sorted[Math.ceil(count * 0.5) - 1],
      sorted[Math.ceil(count * 0.95) - 1],
      sorted.at(-1),
    );
  }
  await measure('pdf', 'Start from résumé', 5);
  await measure('resume', 'Resume quiz', 100);
  await measure('sample', 'Try a sample', 100);
  await page.request.delete('/api/profile');
});
