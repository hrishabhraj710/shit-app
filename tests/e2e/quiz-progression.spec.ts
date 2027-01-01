import { test, expect } from '@playwright/test';
import { resume } from '../quiz-fixtures';

test('loopback fast reader: confirmed progression and project timing', async ({ page, baseURL }) => {
  test.skip(process.env.QUIZ_PROGRESSION !== '1');
  expect(baseURL).toBe('http://127.0.0.1:3100');
  await page.request.post('/api/auth/login', { data: { mode: 'demo' } });
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Quick quiz' });
  await expect(panel.getByText('Upload résumé', { exact: true })).toBeEnabled();
  await panel.locator('input[type=file]').setInputFiles({
    name: 'beta.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(resume.replaceAll('<br>', '\n')),
  });
  const report = await panel.evaluate(async (el: HTMLElement) => {
    function click(label: string) {
      const button = Array.from(el.querySelectorAll('button')).find((b) => b.innerText.startsWith(label));
      if (!button || button.disabled) throw Error(`Unavailable: ${label}`);
      button.click();
    }
    const visible = () => el.querySelector<HTMLInputElement>('input[type=radio]:enabled');
    const wait = async (check: () => unknown) => {
      const t = performance.now();
      do {
        await new Promise(requestAnimationFrame);
        if (check()) return;
      } while (performance.now() - t < 11000);
      throw Error('No enabled question, result or topic');
    };
    const data: Record<string, number[]> = { start: [], pick: [], submit: [], score: [], project: [] };
    for (let round = 0; round < 10; round++) {
      const start = performance.now();
      click(round ? 'SQL · Revision' : 'Start from résumé');
      await wait(visible);
      data.start.push(performance.now() - start);
      let project = false;
      for (let i = 0; i < 10; i++) {
        if (!project && el.innerText.includes('Project scenario')) {
          data.project.push(performance.now() - start);
          project = true;
        }
        const radio = visible()!;
        const id = radio.value;
        const tap = performance.now();
        radio.click();
        await wait(() => radio.checked);
        data.pick.push(performance.now() - tap);
        const save = performance.now();
        click('Submit & next');
        await wait(() => (i === 9 ? el.innerText.includes('Score ·') : visible() && visible()!.value !== id));
        data[i === 9 ? 'score' : 'submit'].push(performance.now() - save);
      }
      click('Choose next practice');
      await wait(() => el.innerText.includes('SQL · Revision'));
    }
    return Object.fromEntries(
      Object.entries(data).map(([name, values]) => {
        const first = values[0];
        const sorted = values.sort((a, b) => a - b);
        return [
          name,
          [
            values.length,
            first,
            sorted[Math.ceil(0.5 * values.length) - 1],
            sorted[Math.ceil(0.95 * values.length) - 1],
            sorted.at(-1)!,
          ].map(Math.round),
        ];
      }),
    );
  });
  console.log('PROGRESSION', JSON.stringify(report));
  expect(report.project[0]).toBe(10);
  await page.request.delete('/api/profile');
});
