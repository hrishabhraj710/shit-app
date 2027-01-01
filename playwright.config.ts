import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'playwright-report/results.json' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'chromium-mobile', use: { ...devices['Pixel 5'] } },
  ],
  webServer: {
    // Use an optimized production build for stable E2E timing (no dev recompiles).
    command: `npm run build --webpack && npm run start -- --port ${PORT} --hostname 127.0.0.1`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      AI_DISABLE_EXTERNAL_CALLS: 'true',
      AI_FORCE_DETERMINISTIC: 'true',
      AI_FREE_ONLY: 'true',
      AI_ALLOW_PAID_MODELS: 'false',
      AUTH_SECRET: 'playwright-e2e-session-secret',
      AI_DASHBOARD_TOKEN: 'playwright-e2e-admin-token',
      BLOB_READ_WRITE_TOKEN: '',
      BLOB_STORE_ID: '',
      VERCEL: '',
      NEXT_PUBLIC_FIREBASE_API_KEY: '',
      FIREBASE_SERVICE_ACCOUNT_KEY: '',
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: '',
    },
  },
});
