# Performance & Quality Report (measured, local production build)

Measured with `node scripts/measure-performance.mjs` against `next start -p 3200` (`npm run build --webpack`, Next.js 16.4.6), Lighthouse 13.9.1 mobile simulation, Playwright Chromium Web Vitals, and repeated API fetches. Raw measurements: `docs/performance-report.json`.

## Baseline vs after

| Metric | Baseline | After (home `/`) | After (`/dashboard`) | Notes |
| --- | --- | --- | --- | --- |
| Lighthouse mobile performance | 65 | **69** | 66 | +4 points on home |
| Total blocking time (TBT) | 7,650 ms | **3,022.5 ms** | 4,483 ms | 60.5% reduction on home |
| JS transferred on first load | 1,561 KB | **156.6 KB** | 163.3 KB | ~90% reduction |
| Lighthouse FCP / LCP | — | 870 ms / 870 ms | 776 ms / 776 ms | CLS 0 in both |
| API latency (p50 / p95) | 400–1,500 ms | **9–30 ms / 15–43 ms** for core routes | — | `/api/integration-status` is 367 / 791 ms (live external probes) |
| ESLint errors | 20 | **0** (33 warnings) | — | `npm run lint` |

Web Vitals from Playwright (`performance` observer, mobile 390×844): CLS 0.0047 on `/`, 0.0008 on `/dashboard`; INP proxy 0 ms; no long interaction observed on unthrottled local run. Lighthouse LCP/FCP/TBT are the simulated mobile numbers above.

## Changes that produced the improvement

1. `src/app/login/page.tsx` — Firebase client SDK is imported on demand only when Google sign-in is clicked; removed ~120 KB of Firebase chunks from `/login` initial load and `/` link prefetch.
2. `src/lib/db/index.ts` — workspace reads prefer durable private Blob state on every request (with legacy public read fallback) instead of serving stale in-memory cache across serverless containers; unhandled Firestore fallback rejections removed.
3. `src/lib/firebase/server.ts` — `getAdminFirestore()` returns `null` without `FIREBASE_SERVICE_ACCOUNT_KEY`, eliminating unhandled `Could not load the default credentials` rejections that previously delayed requests.
4. `src/components/IntegrationStatusPanel.tsx` — local-only widget uses `useSyncExternalStore` for hydration-safe hostname detection (fixes hydration mismatch, satisfies React Compiler lint rule).

## Verification after changes

- `npm run lint`: 0 errors, 33 warnings.
- `npx tsc --noEmit`: clean.
- `npm run test`: 3 files, 15 tests passed.
- `npm run test:e2e`: 6/6 passed (desktop + mobile Chromium), end-to-end run time dropped from 4.7m to 2.8m.
- `npm run build --webpack`: compiled cleanly, 23 routes generated.

## Out of scope / caveats

- Lighthouse TBT remains above the "good" 200 ms threshold on simulated slow mobile CPU; no further major bundle work was done to avoid destabilizing verified functionality.
- Local measurements do not include Vercel edge/network latency; production values must be measured separately after deployment.
- Measurements were taken before the final production runtime fixes (`firebase-admin` lazy import and cross-container Blob reads). Those are server-only changes with no added client bundle; a fresh local measurement has not been rerun after them.
