import { test } from '@playwright/test';
test('trace old', async ({ page }) => {
  test.skip(!process.env.QUIZ_BASELINE);
  await page.request.post('/api/auth/login', { data: { mode: 'demo' } });
  await page.goto('/#upload');
  await page
    .getByText('Not connected', { exact: true })
    .or(page.getByText('Not configured', { exact: true }))
    .first()
    .waitFor();
  const pdf = await page.context().newPage();
  await pdf.setContent(
    'Beta Candidate<br>Skills: SQL, Python, analytics<br>Projects: Built sales dashboard using SQL and Python to track orders by region and reduce monthly reporting time.',
  );
  const buffer = await pdf.pdf();
  await pdf.close();
  await page
    .locator('input[accept=".pdf,.docx,.txt"]')
    .setInputFiles({ name: 'beta.pdf', mimeType: 'application/pdf', buffer });
  const t = Date.now();
  page.on('requestfinished', (r) => {
    if (r.url().includes('/api/'))
      console.log(
        r.url().split('/api/')[1].split('/proj_')[0],
        Math.round(r.timing().responseEnd),
        Date.now() - t,
      );
  });
  page.on('response', (r) => {
    if (r.headers()['server-timing']) console.log(r.headers()['server-timing']);
  });
  await page.getByRole('button', { name: /Analyze My Resume/ }).click();
  const link = page.locator('a[href^="/practice/"]').first();
  await link.waitFor();
  const ready = async () => page.locator('button.w-full.text-left.p-4').first().waitFor();
  console.log('dashboard', Date.now() - t);
  await link.click();
  await ready();
  console.log('first', Date.now() - t);
  const s = Date.now();
  await page.reload();
  await ready();
  console.log('resume', Date.now() - s);
  const a = Date.now();
  await page.goto(page.url().split('?')[0] + '?mode=rapid_fire');
  await ready();
  console.log('repeat mode', Date.now() - a);
  await page.request.delete('/api/profile');
});
