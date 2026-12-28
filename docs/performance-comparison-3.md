# SH!T 3.0 Performance Before / After (Measured)

## Method & Environment

Both baseline and after runs were executed locally on the same Windows machine, same CPU, same Playwright Chromium binary (`chromium-1260/chrome-win64/chrome.exe`), against a **completed** Next.js production build (`npm run build --webpack` followed by `next start` on `http://127.0.0.1:3200`, with the build finished **before** the server started so `.next` manifests and chunks cannot mix).

Identical runtime env for both runs:
`AI_DISABLE_EXTERNAL_CALLS=true`, `AI_FORCE_DETERMINISTIC=true`, `AI_FREE_ONLY=true`, `AI_ALLOW_PAID_MODELS=false`, `AUTH_SECRET=perf-baseline-secret`, `AI_DASHBOARD_TOKEN=perf-baseline-token`, `BLOB_READ_WRITE_TOKEN=''`, `BLOB_STORE_ID=''`, `VERCEL=''`, `NEXT_PUBLIC_FIREBASE_API_KEY=''`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID=''`. (`.env.local` was present for non-public server env in both builds.)

Raw JSON artifacts:
- Baseline: `docs/performance-baseline-3.json` (measured 2026-12-28T08:27:39Z)
- After: `docs/performance-after-3.json` (measured 2026-12-28T11:47:11Z)
- Authenticated populated-workspace dashboard probes: `docs/performance-dashboard-after-3.json`

**Measurement caveats (important):**
1. Lighthouse was run **once per URL per condition** with `--throttling-method=simulate` (simulated 6x CPU / mobile throttling). Simulated TBT and FCP have large run-to-run variance on this host — e.g. two clean after runs of `/` scored **67 and 68** with FCP **778 ms and 1067 ms** and TBT **3522 ms and 3546 ms**. Small score differences (±2) are noise, not verified gains.
2. Unauthenticated visits to `/dashboard` redirect to `/login?next=%2Fdashboard` via `ProtectedRouteGuard` in **both** baseline and after builds (verified in browser: anonymous `/dashboard` resolved to `http://127.0.0.1:3200/login?next=%2Fdashboard`). Therefore Lighthouse `/dashboard` numbers measure the guard overlay + login redirect flow, **not** the authenticated dashboard.
3. `/api/integration-status` performs live outbound network reachability probes (OpenRouter / Identity Toolkit), so its latency is dominated by external network variance (and is not used by the SH!T 3 dashboard).

---

## 1. Lighthouse Mobile (Simulated Throttling)

| Metric | `/` Baseline | `/` After | Delta |
|---|---:|---:|---:|
| Performance score | 67 | 68 | +1 (within noise; 2 clean after runs: 67, 68) |
| FCP | 974.9 ms | 1066.9 ms | +92 ms (noisy; other clean after run: 777.5 ms) |
| LCP | 974.9 ms | 1066.9 ms | +92 ms (same element timing as FCP) |
| TBT | 5653.0 ms | 3546.5 ms | **−2106.5 ms (−37.2%)** — consistent across both clean after runs (3521.7 / 3546.5 ms) |
| CLS | 0.0178 | 0.0030 | −0.0148 (better) |
| Speed Index | 4535.1 ms | 4123.4 ms | −411.6 ms |
| Total byte weight | 242,104 B | 238,319 B | −3,785 B |
| JS bootup time | 718.0 ms | 804.5 ms | +86.5 ms |

| Metric | `/dashboard` Baseline (anon) | `/dashboard` After (anon) | Delta |
|---|---:|---:|---:|
| Performance score | 50 | 62 | +12 |
| FCP | 2711.6 ms | 770.4 ms | −1941.2 ms |
| LCP | 3784.2 ms | 3053.7 ms | −730.5 ms |
| TBT | 4913.0 ms | 2574.5 ms | −2338.5 ms |
| CLS | 0 | 0 | 0 |

*Interpretation:* Home TBT dropped consistently (~37%), consistent with removing heavy effects/bundle work on initial mount; home FCP/LCP/score are essentially unchanged within simulated-throttling noise. The `/dashboard` Lighthouse delta reflects the unauthenticated guard/login path (guard now caches/renders more efficiently) and must not be read as authenticated dashboard LCP.

## 2. Web Vitals Probe (Unthrottled Mobile Viewport)

| Metric | `/` Baseline | `/` After | `/dashboard` Baseline | `/dashboard` After |
|---|---:|---:|---:|---:|
| FCP (observed) | 2372 ms | 2176 ms | 256 ms | 452 ms |
| CLS | 0.0093 | 0.0434 | 0.0011 | 0.00025 |
| JS transfer bytes | 161,072 | 160,972 | 167,995 | 174,594 |
| LCP | null (observer timing) | null (observer timing) | null | null |

*Note:* JS transfer on `/dashboard` is +6.6 KB uncompressed-transfer (173.8 KB → 174.6 KB) due to the new dashboard UI/components, while `/` JS transfer is unchanged (−100 B).

## 3. API Latency (Warm Local Requests)

| Endpoint (p50 / p95 ms) | Baseline | After | Delta (p50) |
|---|---:|---:|---:|
| `GET /api/integration-status` | 398 / 805 | 599 / 799 | +201 ms p50 (external outbound probe network variance) |
| `GET /api/auth/me` | 13 / 25 | 14 / 26 | +1 ms (noise) |
| `POST /api/auth/login (demo)` | 34 / 51 | 31 / 46 | −3 ms |
| `GET /api/projects` | 25 / 26 | 15 / 26 | −10 ms |
| `GET /api/resumes` | 17 / 19 | 14 / 16 | −3 ms |
| `GET /api/mastery` | 22 / 27 | 16 / 16 | −6 ms |
| `GET /api/history` | 18 / 25 | 17 / 17 | −1 ms (noise) |
| `GET /api/analytics` | 9 / 13 | 16 / 17 | +7 ms (both <20 ms local noise on 3 samples) |

## 4. Authenticated Dashboard Data Loading (Populated Workspace, Apples-to-Apples)

Measured on the **same** after-build server and the **same** populated workspace (1 uploaded resume `perf-jane.txt`, 1 persisted project, 1 practice session, 3 answered MCQs, **240 XP** persisted from real attempts, `pageErrors: []`). Because legacy endpoints are unchanged, running HEAD's exact client request sequence against this server measures the old data-loading pattern faithfully:

- **HEAD sequence** (from `git show HEAD:src/app/dashboard/page.tsx` + `Navbar` + `ProtectedRouteGuard`):
  - `Promise.all` of 6 endpoints (`/api/auth/me`, `/api/projects`, `/api/analytics`, `/api/mastery`, `/api/resumes`, `/api/history?limit=6`), awaiting every `.json()` body;
  - **then sequentially** `fetch('/api/sessions?limit=6')`;
  - **plus** 2 additional `/api/auth/me` fetches from `ProtectedRouteGuard` and `Navbar` (9 HTTP requests total).
- **SH!T 3 sequence**: one `GET /api/dashboard` (`DataRepository.getDashboardOverview` single workspace read), plus **one shared, deduplicated** `/api/auth/me` from `client-session.ts` shared by Guard and Navbar.

| Metric (9 timed iterations after 2 warmups) | HEAD-equivalent sequence | SH!T 3 sequence | Change |
|---|---:|---:|---:|
| HTTP requests for dashboard data (excluding guard/nav auth check) | 7 sequential-dependent requests | 1 | −86% |
| Total HTTP requests including guard + navbar auth checks | **9** | **2** | **−78%** |
| Client-side data fetch wall time p50 | **54 ms** (min 46, max 73) | **11 ms** (min 10, max 13) | **−80%** |
| Client-side data fetch wall time min–max | 46–73 ms | 10–13 ms | — |

### Real Browser Authenticated `/dashboard` Timings (new in SH!T 3; no baseline recorded)

| Scenario | Wall time to visible persisted UI | `/api/*` XHR/fetch requests observed | Notes |
|---|---:|---|---|
| Cold browser load `/dashboard` | **578 ms** to `Player Level`, `Total XP`, and `perf-jane.txt` visible | `["/api/auth/me", "/api/dashboard"]` (2) | Previously 9+ requests and full-screen guard overlay on each navigation |
| Client-side nav `/mastery` → `/dashboard` (after clicking Mastery link from `/dashboard`) | **329 ms** to metrics + resume visible | `["/api/dashboard"]` (1) | Session already verified (`ProtectedRouteGuard` does not flash full-screen overlay); `Navbar` `/api/auth/me` served from 15s in-memory session cache |

### What Was Actually Optimized (Code Facts, Not Unmeasured Claims)

1. **Dashboard request consolidation:** New additive `GET /api/dashboard` backed by one `DataRepository.getDashboardOverview(userId)` workspace read replaces 6 parallel + 1 sequential legacy fetches and eliminates 2 duplicate `/api/auth/me` calls per page load. Legacy endpoints remain intact.
2. **Session check deduplication (`src/lib/client-session.ts`):** `ProtectedRouteGuard`, `Navbar`, and `/profile` share a single in-flight `/api/auth/me` request; authenticated results are cached for 15s (anonymous results are **never** TTL-cached, and cache is invalidated on login, signup, logout, profile save, and account deletion).
3. **No guard overlay flash on subsequent navigations:** Once a protected session is verified in the tab, client-side route transitions do not re-mount the full-screen `z-50` loading overlay (API routes remain the authoritative auth boundary).
4. **History N+1 removal:** Additive `DataRepository.getProjectsWithSessions(userId)` and `GET /api/projects?includeSessions=1` let `/history` fetch projects + sessions in one parallel batch instead of per-project session calls; report details open in a `Modal` without extra route navigations.
5. **Deterministic guardrail speedups:** Memoized numeric token parsing (`extractNumbers`, bounded 400-entry cache), single-pass regex validation, and precompiled per-token regexes in GitHub cross-validation reduced CPU overhead in question validation and repository cross-checks (covered by unit and eval timings; full unit suite runs 106 tests in ~8s, `shit3-intelligence.test.ts` 17 tests in ~200 ms).
