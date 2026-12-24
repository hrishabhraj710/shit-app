// Measures Lighthouse (mobile), Web Vitals, and API latency against a running production server.
// Usage: node scripts/measure-performance.mjs [baseUrl] [chromePath]
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const execFileAsync = promisify(execFile);
const baseUrl = process.argv[2] || 'http://127.0.0.1:3200';
const chromePath = process.argv[3] || 'C:\\Users\\hrish\\AppData\\Local\\ms-playwright\\chromium-1260\\chrome-win64\\chrome.exe';

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function runLighthouse(path) {
  const { stdout } = await execFileAsync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    [
      '--yes',
      'lighthouse',
      `${baseUrl}${path}`,
      '--output=json',
      '--output-path=stdout',
      '--only-categories=performance',
      '--form-factor=mobile',
      '--screenEmulation.mobile=true',
      '--throttling-method=simulate',
      '--chrome-flags=--headless=new --no-sandbox --disable-dev-shm-usage',
      `--chrome-path=${chromePath}`,
      '--quiet',
    ],
    { maxBuffer: 30 * 1024 * 1024, timeout: 180_000, shell: process.platform === 'win32' },
  );
  const data = JSON.parse(stdout.slice(stdout.indexOf('{')));
  const audits = data.audits || {};
  return {
    url: `${baseUrl}${path}`,
    performanceScore: Math.round((data.categories?.performance?.score ?? 0) * 100),
    fcpMs: audits['first-contentful-paint']?.numericValue ?? null,
    lcpMs: audits['largest-contentful-paint']?.numericValue ?? null,
    tbtMs: audits['total-blocking-time']?.numericValue ?? null,
    cls: audits['cumulative-layout-shift']?.numericValue ?? null,
    speedIndexMs: audits['speed-index']?.numericValue ?? null,
    totalByteWeightBytes: audits['total-byte-weight']?.numericValue ?? null,
    bootupTimeMs: audits['bootup-time']?.numericValue ?? null,
    unusedJavascriptBytes: audits['unused-javascript']?.details?.overallSavingsBytes ?? null,
  };
}

async function measureWebVitals(browser, path) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__vitals = {};
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === 'LCP') window.__vitals.lcpMs = entry.startTime;
          if (entry.name === 'FCP') window.__vitals.fcpMs = entry.startTime;
          if (entry.name === 'CLS' && !entry.hadRecentInput) {
            window.__vitals.cls = (window.__vitals.cls || 0) + entry.value;
          }
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === 'first-contentful-paint') window.__vitals.fcpMs = entry.startTime;
        }
      }).observe({ type: 'paint', buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) window.__vitals.cls = (window.__vitals.cls || 0) + entry.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          window.__vitals.inpMs = Math.max(window.__vitals.inpMs || 0, entry.duration);
        }
      }).observe({ type: 'event', buffered: true });
    } catch { /* observer unsupported */ }
  });
  await page.goto(`${baseUrl}${path}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  const vitals = await page.evaluate(() => window.__vitals);
  const resources = await page.evaluate(() =>
    performance.getEntriesByType('resource').map((r) => ({ name: r.name, transferSize: r.transferSize, initiatorType: r.initiatorType })),
  );
  await context.close();
  return {
    url: `${baseUrl}${path}`,
    ...vitals,
    jsTransferBytes: resources
      .filter((r) => r.name.endsWith('.js'))
      .reduce((sum, r) => sum + r.transferSize, 0),
    fcpMs: vitals.fcpMs ?? null,
    lcpMs: vitals.lcpMs ?? null,
    cls: vitals.cls ?? 0,
    inpProxyMs: vitals.inpMs ?? 0,
  };
}

async function measureApi() {
  const timings = new Map();
  const record = (name, ms) => {
    if (!timings.has(name)) timings.set(name, []);
    timings.get(name).push(Math.round(ms));
  };
  let cookie = '';
  const call = async (name, url, init = {}) => {
    const headers = { ...(init.headers || {}) };
    if (cookie) headers.cookie = cookie;
    const start = performance.now();
    const res = await fetch(`${baseUrl}${url}`, { ...init, headers });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    await res.arrayBuffer();
    record(name, performance.now() - start);
    return res;
  };

  for (let i = 0; i < 5; i++) {
    await call('GET /api/integration-status', '/api/integration-status');
    await call('GET /api/auth/me', '/api/auth/me');
  }
  for (let i = 0; i < 3; i++) {
    await call('POST /api/auth/login (demo)', '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'demo' }),
    });
  }
  for (let i = 0; i < 3; i++) {
    await call('GET /api/projects', '/api/projects');
    await call('GET /api/resumes', '/api/resumes');
    await call('GET /api/mastery', '/api/mastery');
    await call('GET /api/history', '/api/history');
    await call('GET /api/analytics', '/api/analytics');
  }
  return Object.fromEntries(
    [...timings.entries()].map(([name, values]) => [name, {
      samples: values.length,
      p50Ms: percentile(values, 50),
      p95Ms: percentile(values, 95),
      minMs: Math.min(...values),
      maxMs: Math.max(...values),
    }]),
  );
}

async function main() {
  const browser = await chromium.launch({ executablePath: chromePath, headless: true });
  try {
    const report = {
      measuredAt: new Date().toISOString(),
      baseUrl,
      lighthouseMobile: [
        await runLighthouse('/'),
        await runLighthouse('/dashboard'),
      ],
      webVitalsMobile: [
        await measureWebVitals(browser, '/'),
        await measureWebVitals(browser, '/dashboard'),
      ],
      apiLatency: await measureApi(),
      baseline: {
        lighthouseMobileHomeScore: 65,
        jsBundleKb: 1561,
        tbtMs: 7650,
        apiLatencyMs: [400, 1500],
        eslintErrors: 20,
      },
    };
    await writeFile('docs/performance-report.json', JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
