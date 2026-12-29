# SH!T 3.0 Product Release Report

**Production URL:** `https://shit-app-seven.vercel.app/` (also aliased to `https://shit-app-hrishabh7.vercel.app`)
**Repository:** `https://github.com/hrishabhraj710/shit-app` (`origin/main`)
**Release dates:** 2026-12-28 to 2026-12-30 (final code deployment 2026-12-30 00:06:39 IST / 2026-12-29 18:36:39 UTC; release report finalized 2026-12-30)
**Latest verified production code commit:** `e99987864325086bd3c8a972e23f51e1555e3a96` (`e999878`)
**Latest verified production deployment:** `dpl_A6KdS9gTWo1oXGYubUHm3vMsUQEL` (`https://shit-6l374ky8a-hrishabh7.vercel.app`) — `status: Ready`, `target: production`, build 44s, aliased to `https://shit-app-seven.vercel.app` and `https://shit-app-hrishabh7.vercel.app` (verified via `vercel inspect`).

---

## 1. Executive Summary

SH!T 3.0 was delivered **additively and backward-compatibly** on top of the SH!T 2.0 / 2.1 architecture: `WorkspaceState.version` remains `2`, and Firebase authentication (including the Google provider button and Identity Toolkit email/password), Google OAuth configuration, user isolation, users/resumes/projects/sessions/attempts/history/mastery persistence, `DataRepository`, evaluator, adaptive engine, guardrails, multi-provider model router, 5 difficulty levels, and all existing routes are preserved. All infrastructure and model calls remain **zero-cost** (`AI_FREE_ONLY=true`, `AI_ALLOW_PAID_MODELS=false`).

- All local quality gates (**lint, typecheck, 114/114 unit & integration tests, deterministic eval 100, offline mock eval 100, production build, Playwright E2E 8/8**) passed on the final code commit `e999878`. Live free-tier eval also passed earlier on the SH!T 3.0 tree (score **97.44**, with explicit caveats in Section 5).
- Production was deployed to the existing Vercel project `shit-app` (`prj_G7nFadGELxxJLnwciNHJAQOCBfL6`) via **cloud build** (`vercel --prod --yes`) without pulling or overwriting environment variables.
- **Live production verification on `e999878` / `dpl_A6KdS9gTWo1oXGYubUHm3vMsUQEL`:** all **20/20** automated verification criteria are verified passing on that exact commit and deployment — **18/20** in a single full-suite pass (Run C), with the 2 non-passing criteria (both the non-streaming session probe checks, which failed only because probe #1's `POST /api/upload` hit a pooled HTTP/1.1 keep-alive socket `ECONNRESET` before reaching `/api/practice/session`) subsequently verified **PASS 3/3** in a focused same-deployment re-run using `Connection: close` (and probe #0 inside Run C also passed at **20,823 ms**). We do **not** claim a single unmodified 20/20 pass; the exact raw Run C booleans are reported in Section 7.
- Zero uncaught browser page errors, zero unexpected API failures, and 100% account-deletion data/XP wipe (verified by re-sending the original pre-delete signed cookie) on desktop, native mobile, and API probes.

Items **not** verified end-to-end (explicitly **not** claimed as passing):
1. Full Google OAuth sign-in completion (no real Google credentials available; presence and enabled state of `Continue with Google` verified only).
2. Real GitHub OAuth / repository ingestion in production (`GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are unset in Vercel production; API and UI honestly report `configured: false, connected: false` and are never faked; private repo contents additionally require an unimplemented GitHub App).
3. Live LLM judge metric (`llm_judge_agreement`): unmeasured/unavailable because the free-tier circuit breaker was open for `openrouter/google/gemma-4-31b-it:free`.

---

## 2. Commit History and Verified Deployment Mapping

All SH!T 3.0 code commits on `origin/main` in chronological order. Deployment IDs, URLs, `Ready` status, and aliases were verified with `node <vercel-cli>/dist/vc.js inspect <deployment-host>`.

| # | Full commit SHA | Short | Commit subject | Deployment ID | Deployment URL | Status / alias |
|---|---|---|---|---|---|---|
| 1 | `9f43a1385d419680ff97bca5d0b268eed2f22f5a` | `9f43a13` | feat: SH!T 3.0 design system, question intelligence, GitHub cross-validation, and dashboard consolidation | `dpl_7o1gQRUm7a9oNiSZUS9X3jnjsVHn` | `https://shit-lr6sr0o8l-hrishabh7.vercel.app` | Ready (production); superseded |
| 2 | `0f27a2c62e31b04d522233454e52e8177255dd01` | `0f27a2c` | fix(practice): bound question generation budgets and stream session creation via NDJSON | `dpl_23CGMjPgEdyKEjGcfjP4BzofXCzw` | `https://shit-hpfo1wexa-hrishabh7.vercel.app` | Ready (production); superseded |
| 3 | `6f819875e091c712acc0faa8819beb3ae2cab40b` | `6f81987` | fix(practice): make Practice Again start a fresh session instead of only router.refresh | `dpl_75NZzRM6eqn4Vx56yfT3MrvnyvQM` | `https://shit-4khkyj4js-hrishabh7.vercel.app` | Ready (production); superseded |
| 4 | `b36c1eed2c6ba85af9e76f683770161a83f7bc11` | `b36c1ee` | fix(practice): bound non-streaming session generation budget to avoid proxy idle resets | `dpl_8ajjAig9H1bC7syHK3czNiEKvHpQ` | `https://shit-97xsmhiyi-hrishabh7.vercel.app` | Ready (production); superseded |
| 5 | `80cc1e6b33cdf8f19d786603ca4b089bd4b02402` | `80cc1e6` | fix(history): generate and persist reports for all completed sessions on View and surface report errors | `dpl_DdRoM8q6jwdqQ9zQtDFyCm9qymzJ` | `https://shit-jlyl04xzz-hrishabh7.vercel.app` | Ready (production); superseded |
| 6 | `e5717b80e8e817d62565f750a62031631adee64f` | `e5717b8` | fix(account): wipe gameplay XP, concept maps, and GitHub state on Delete Account | `dpl_2bmogztmxtCm2j6nFCMYHBojqp6e` | `https://shit-ep7o0q0h7-hrishabh7.vercel.app` | Ready (production); superseded (Run B target) |
| 7 | `e99987864325086bd3c8a972e23f51e1555e3a96` | `e999878` | fix(practice): keep non-streaming session budget below 30s proxy idle-reset window | `dpl_A6KdS9gTWo1oXGYubUHm3vMsUQEL` | `https://shit-6l374ky8a-hrishabh7.vercel.app` | **Ready (production); current live alias target for `https://shit-app-seven.vercel.app` and `shit-app-hrishabh7.vercel.app`** |

**Final code commit:** `e99987864325086bd3c8a972e23f51e1555e3a96`.
**Docs-only release commit:** this report is committed on top of `e999878` as a docs-only commit touching only `docs/SHIT_3_PRODUCT_RELEASE_REPORT.md`. Its SHA is intentionally not embedded inside its own contents; it is reported in the final delivery summary. Vercel Git integration is not connected, so pushing the docs-only commit does not redeploy or change production.

### Deployment method and environment preservation
- Deployed via Vercel CLI cloud builds from repo root (`node <vercel-cli>/dist/vc.js --prod --yes` using existing `.vercel/project.json` -> `shit-app`, `orgId: team_rRttKTIalmvXtqEuUBr6aGH3`). No `vercel pull`, no `--prebuilt`, and `.env.local` was never pushed to Vercel.
- `e999878` cloud build exit code: `0`; `queued: 1987 ms`, `building: 43,094 ms`, `aliasing: 3 ms`; `vercel inspect` build duration `44s`, created `Wed Dec 30 2026 00:06:39 GMT+0530`, aliases `https://shit-app-seven.vercel.app` and `https://shit-app-hrishabh7.vercel.app`.
- Production env vars were never modified. Post-deploy and post-verification live `/api/integration-status` checks returned HTTP 200 with Firebase `configured: true, connected: true` (`projectId: shit-app-dcf1b`, `mode: identity_toolkit`), database `vercel_blob_workspace_store`, and `AI_FREE_ONLY=true` / `AI_ALLOW_PAID_MODELS=false`.
- No secrets, `.env*` files, `.github/` directory, or generated `src/lib/evals/reports/*.json` artifacts were committed.

---

## 3. What SH!T 3.0 Delivers (Additive / Backward-Compatible)

### Preserved from SH!T 2.0 / 2.1
- Firebase auth (Identity Toolkit email/password and configured Google provider), Google sign-in button, demo sessions, per-user data isolation, users/resumes/projects/sessions/attempts/history/mastery persistence, `WorkspaceState.version = 2`, `DataRepository` abstraction (Vercel Blob workspace store in production, local file store in dev/test), 5 difficulty levels, adaptive blueprint + evaluator + guardrails + model router.
- **>=85% MCQ ratio** and typed questions restricted to advanced levels; **maximum one automatic remediation follow-up** per concept gap. Measured in evals: `shit2_mcq_ratio = 90%` (27/30), `shit2_typed_advanced_only = 100%`, `shit2_single_remediation_policy = 100%` ("Exactly one easier MCQ per gap, no chains"). Live sessions exercised `Repair the gap` remediation and completed with `View Results`.
- **Server-side MCQ speed XP** (`src/lib/adaptive-engine/gameplay.ts` -> `speedBonusXp`, lines 106–117): MCQ-only and correct-answer-only, secondary to accuracy/mastery:
  - Correct MCQ `<=30s`: `+10` speed XP; `30–60s`: `+5`; `>60s`: `+0`; **`<2000 ms` (<2s): `+0` anti-farm guard**.
  - Wrong non-remediation MCQ: `+5` base XP / `+0` speed XP. Remediation wrong: `+0` / `+0`.
  - Partial credit: `round(score * 0.35)` base XP / `+0` speed XP.
  - UI renders `Base XP`, `Speed bonus`, `Total XP`, and `Response time` directly from server-computed evaluation awards. All six boundaries plus non-MCQ exclusion, anti-farm (400 ms -> 0), wall-clock clamping, negative/NaN rejection are unit-tested in `tests/gameplay-speed-xp.test.ts` (10 tests).

### New in SH!T 3.0 (`9f43a13` and follow-ups)
1. **Design system & UI refresh (`src/components/ui.tsx`, page updates):** shared design tokens, `Card`, `Button`, `Alert`, `Modal` (`role="dialog"`), `Skeleton`, `EmptyState`, `PageHeader`; refreshed `/`, `/login`, `/dashboard`, `/mastery`, `/history`, `/profile`, `/practice/[id]`, `/admin/ai-quality` while preserving routes.
2. **Dashboard consolidation & client session deduplication:**
   - Additive `GET /api/dashboard` backed by a single `DataRepository.getDashboardOverview(userId)` workspace read (legacy endpoints kept intact).
   - `src/lib/client-session.ts` deduplicates in-flight `/api/auth/me` requests and caches **only authenticated** results for 15s (anonymous results never TTL-cached); cache invalidated on login, signup, logout, profile save, and account deletion.
   - `ProtectedRouteGuard` redirects anonymous visitors to `/login?next=...` and avoids full-screen overlay flashes on subsequent verified client navigations (API routes remain the auth boundary).
   - `GET /api/projects?includeSessions=1` and `DataRepository.getProjectsWithSessions` remove `/history` N+1 per-project session fetches.
3. **Dashboard metrics honesty:** `Total XP`, `Player Level`, `Correct Streak`, `Concepts Mastered`, `Uploaded Resumes`, `GitHub Intelligence`, accuracy and attempt counts are computed strictly from persisted workspace state (`gameplay`, `attempts`, `sessions`, `conceptMaps`). Verified live: after Run C's 10-attempt session, `/api/dashboard` returned `xp_total: 117` (`base 107 + speed 10`), `attempts: 10`, `sessionsCompleted: 1`; after account deletion all returned `0`.
4. **Question grounding & provenance badges:**
   - Grounded strictly in resume claims / uploaded project details / listed skills, or verified GitHub code evidence, or an explicitly labelled general conceptual assessment (`General technical assessment` badge when `source_type === 'general_knowledge'` or `evidence_status === 'general'`).
   - Never invents projects, skills, or metrics; guardrails enforce grounding, single unambiguous MCQ answer (option uniqueness and length balance), and fair typed-answer equivalence (`numerical_evaluation_accuracy = 100%`, `false_rejection_rate = 0%`, `partial_credit_accuracy = 100%` in deterministic eval). Live UI observed provenance labels including `Project detail` (Run C) and `Resume claim` (Run B).
5. **GitHub cross-validation (read-only):**
   - `src/lib/github/cross-validation.ts` (`crossValidateResumeAgainstGitHub`) deterministically cross-checks up to 20 resume claims against extracted repository evidence (files, languages, frameworks, dependencies, signals, concepts) and assigns one of four statuses: **Verified** (`verified`), **Partially supported** (`partially_supported`), **Unverified** (`unverified`), or **Requires clarification** (`requires_clarification` — e.g. unsupported quantitative claims).
   - OAuth tokens encrypted at rest with AES-256-GCM (`src/lib/github/crypto.ts`), never returned to the client, wiped on account deletion. Scanner skips secrets/env/binaries/lockfiles. Missing credentials or missing evidence never produce a fake connection or confirmation.

---

## 4. Bugs Found in Live Production Verification and Fixed

Five real defects were caught by live browser + API verification and fixed in commits that were pushed, cloud-deployed, and re-verified against `https://shit-app-seven.vercel.app`:

1. **Practice session timeouts / proxy idle resets (`0f27a2c`, `b36c1ee`):**
   - Non-streaming `POST /api/practice/session` could exceed proxy/gateway idle timeouts on cold LLM generation.
   - Fix: `src/app/api/practice/session/route.ts` exports bounded `maxDuration = 60`; NDJSON streaming mode uses a bounded ~35s generation budget with immediate stage events and 5s heartbeat pings, and non-streaming JSON runs under a bounded generation deadline with deterministic fallback fill. Client practice loader consumes NDJSON with stage progress and retry handling.
2. **`Practice Again` did not start a fresh session (`6f81987`):**
   - Previously `Practice Again` on the completion screen only called `router.refresh()`, leaving the completed session on screen.
   - Fix: `handleRestartSession` starts a fresh session via `POST /api/practice/session` and loads its questions without a full page reload. Verified live in Runs B and C: `sessionRequestsAdded=1`, `submitVisibleAfter=true`.
3. **History `View` report modal failed for completed non-mock sessions (`80cc1e6`):**
   - `GET /api/sessions/[id]/report` did not reliably generate reports for completed adaptive sessions and failed silently in the UI.
   - Fix: report route calls `completeSessionReport` for any `summary.status === 'completed'` (cached in `session.report` thereafter), and `/history` surfaces `reportError` via a `Report unavailable` alert. Verified live in Runs B and C (`historyReportModalWorks: true`; Run C dialog showed `Readiness: not ready · Score 10/100` with full Strengths/Gaps report text and closed cleanly).
4. **Delete Account (`DELETE /api/profile`) left stale gameplay XP, concept maps, and GitHub tokens/state — fixed in `e5717b8`:**
   - Found in Run A on `80cc1e6`: after completing a session (`xp_total: 359`) and calling `DELETE /api/profile` (HTTP 200, anonymous `/api/auth/me`), re-sending the still-cryptographically-valid original `shit_session` cookie to `/api/dashboard` returned `xp_total: 359` even though `projects`, `resumes`, and `attempts` were `0`.
   - Root cause: `DataRepository.deleteUserData` used `Object.assign(state, emptyWorkspace(...))` inside `mutateWorkspace`, and `emptyWorkspace` omitted optional keys (`gameplay`, `conceptMaps`, `githubConnection`, `githubSnapshots`, `githubJobs`). `Object.assign` never deletes missing keys, so `state.gameplay` (and any connected GitHub OAuth token/state) survived in memory and was persisted to Vercel Blob.
   - Fix (`src/lib/db/index.ts` in `e5717b8`): `emptyWorkspace` explicitly initializes `conceptMaps: {}`, `gameplay: emptyGameplay(now)`, `githubConnection: null`, `githubSnapshots: {}`, `githubJobs: []`; `normalizeWorkspace` normalizes those GitHub fields; and `deleteUserData` **deletes all own enumerable keys on `state`** before `Object.assign(state, fresh)`, so no stale or future optional field can survive. Profile `full_name`/`email` and auth cookie-clearing behavior are unchanged.
   - Regression test `tests/account-deletion-wipe.test.ts`: seeds persisted XP, attempts, concept maps, GitHub connection (fake encrypted token payload), snapshots, and jobs, calls `DELETE /api/profile`, clears the in-memory workspace cache (forcing a cold durable-store read), re-sends the original cookie, and asserts every metric and GitHub field is wiped.
   - Verified live on `e5717b8` (Run B) and again on `e999878` (Run C + 5 probe accounts): Run B wiped `xp_total` from 180 to 0 with base/speed XP 0 and concept mastery total 0; Run C wiped `xp_total` from 117 to **0** (`base=0, speed=0, attempts=0, projects=0, conceptMasteryTotal=0`), with `/api/github/status` `connected=false, snapshots=0, jobs=0` when re-sending the original pre-delete cookie.

5. **Non-streaming plain-JSON session budget near the 30s silent-socket window (`e999878`):**
   - Run B on `e5717b8` showed non-streaming probe #0 succeeding in **30,825 ms** with zero response bytes written until completion, while probe #1 threw `read ECONNRESET` (`sessionMs` unset, so the reset occurred before session response resolution). Run B's other 18 checks all passed.
   - Hardening fix (`e999878`): non-streaming JSON generation `deadlineMs` reduced from **30,000 ms to 20,000 ms** so non-streaming JSON responses return comfortably below ~30s idle-proxy thresholds (streaming NDJSON retains its 35s budget + 5s heartbeats). Plain-JSON response shape and `maxDuration = 60` are unchanged.
   - Regression test added in `tests/practice-session-budget.test.ts`: mocks all external LLM `fetch` calls to hang until abort, calls non-streaming `POST /api/practice/session`, and asserts HTTP 200 `application/json` in **<26,000 ms** with 10 unique stems and >=85% MCQ (measured **20,605 ms** in the final `npm test` run on `e999878`).
   - **Live result on `e999878` + deeper root-cause isolation:** Run C non-streaming probe #0 passed in **20,823 ms** (down from 30,825 ms; 10 unique stems, 9 MCQs, HTTP 200 JSON). Run C probe #1 threw `read ECONNRESET` on **`POST /api/upload`** — Playwright's own error call log shows `→ POST https://shit-app-seven.vercel.app/api/upload`, and `sessionMs` was never set because the script never reached `/api/practice/session`. Running the **same Playwright `APIRequestContext`** on the **exact same deployment** with `Connection: close` (no pooled keep-alive socket reuse) yielded **3/3 HTTP 200 sessions** in **17,732 / 3,168 / 3,453 ms**. Conclusion: the sporadic `ECONNRESET` was stale keep-alive socket reuse by Playwright's HTTP/1.1 request client against Vercel's edge, **not** a failure of `/api/practice/session` logic; the 20s budget hardening is kept because it measurably shortens worst-case silent JSON latency.

---

## 5. Quality Gates

Lint, typecheck, unit/integration tests, deterministic eval, offline mock eval, production build, and Playwright E2E were all executed on the final code tree committed as `e99987864325086bd3c8a972e23f51e1555e3a96` (`git status` clean of tracked modifications before commit). The live free-tier LLM eval was run earlier on the SH!T 3.0 working tree immediately before the initial SH!T 3.0 commit `9f43a13` (`startedAt 2026-12-28T11:14:45.891Z`); it was not re-run on `e999878` to avoid exhausting free-tier rate limits. Its scope caveat is stated explicitly below.

| Gate | Command | Commit / tree | Result |
|---|---|---|---|
| Lint | `npm run lint` (`eslint`) | `e999878` | **PASS** — exit 0, 0 errors, 0 warnings |
| Typecheck | `npm run typecheck` (`tsc --noEmit`) | `e999878` | **PASS** — exit 0, clean |
| Unit & integration tests | `npm test` (`vitest run`) | `e999878` | **PASS** — **14 test files, 114/114 tests passed**, Vitest duration **28.80s** (includes 20,605 ms hanging-LLM non-streaming budget test, account-deletion cold-store wipe test, 10 gameplay speed-XP tests) |
| Deterministic eval | `npm run eval` (`full deterministic`, dataset 50) | `e999878` working tree (clean, identical to commit; `startedAt 2026-12-29T18:31:14.065Z`, eval duration 409 ms) | **PASS** — score **100**, `passed: true`, `criticalFailures: []`, `regressions: []`, `prompt_injection_block_rate: 100%` (50/50 policy), `shit2_mcq_ratio` 90% (27/30), `shit2_grounding_rate` 90%, `difficulty_levels_exercised` 5 (`[1,2,3,4,5]`); `llm_judge_agreement` `Not measured: external AI calls disabled` |
| Offline mock eval | `npm run eval:mock` (`full mock`, `mock_ai_offline`) | `e999878` (re-run directly on HEAD after deployment; `startedAt 2026-12-29T18:46:33.991Z`, eval duration 527 ms) | **PASS** — score **100**, `passed: true`, `criticalFailures: []`, `regressions: []`, `shit2_mcq_ratio` 90% (27/30), `shit2_grounding_rate` 90%, `prompt_injection_block_rate` 100% (50/50); `llm_judge` not measured offline |
| Live free-tier eval | `npm run eval:live` (`full live`, `live_free_optional`) | SH!T 3.0 pre-`9f43a13` working tree (`startedAt 2026-12-28T11:14:45.891Z`, eval duration **181,437 ms / 181.4s**; later commits changed session budgets/routes/history/account deletion and SH!T 3.0 generator/router refinements, so this is not claimed as an `e999878` run) | **PASS (with availability caveats)** — score **97.44**, `passed: true`, `criticalFailures: []`; `llmJudgeStatus: "unavailable"` (`llm_judge_agreement` details: `Not measured: Circuit open for openrouter/google/gemma-4-31b-it:free` — unmeasured, not passing); `promptInjectionStatus: "live_llm; live=29/50, unavailable=21"` (live LLM probes completed on 29/50 with 21 unavailable due to free-tier limits; policy `prompt_injection_block_rate` = **100% (50/50)**); `shit2_grounding_rate` 90%, `shit2_mcq_ratio` 90% |
| Production build | `npm run build -- --webpack` (`next build --webpack`) | `e999878` | **PASS** — exit 0, Next.js **16.4.6** compiled cleanly, TypeScript passed, production pages/manifests generated |
| E2E browser journeys | `npm run test:e2e` (Playwright) | `e999878` | **PASS** — **8/8 tests passed** across `chromium-desktop` and `chromium-mobile` (2.8m): demo auth -> resume upload -> dashboard -> practice -> mastery/history/profile -> delete; admin guard; anonymous guard; SH!T 2.0 adaptive MCQ/remediation/XP/mastery |

*Generated eval artifacts under `src/lib/evals/reports/` (other than pre-existing tracked `latest.json`, which was restored with `git checkout`) were left untracked and uncommitted as required. Tracked `next-env.d.ts` touched by local builds was also restored.*

---

## 6. Performance Results (Measured — `docs/performance-comparison-3.md`)

All numbers below are **measured** locally on the same Windows machine and Chromium binary against completed production builds (`next build --webpack` + `next start`), never extrapolated. Raw artifacts are committed at `docs/performance-baseline-3.json`, `docs/performance-after-3.json`, and `docs/performance-dashboard-after-3.json` (full write-up in `docs/performance-comparison-3.md`).

### Authenticated dashboard data loading (apples-to-apples on populated workspace: 1 resume, 1 project, 1 session, 3 MCQs, 240 XP persisted)
Running the exact legacy client request sequence on the same after-build server versus the SH!T 3 sequence:

| Metric (9 timed iterations after 2 warmups) | Legacy (HEAD) sequence | SH!T 3 sequence | Measured change |
|---|---:|---:|---:|
| Dashboard data HTTP requests (excl. guard/nav auth check) | 7 (6 parallel + 1 sequential) | 1 (`/api/dashboard`) | **-86%** |
| Total HTTP requests incl. guard + navbar `/api/auth/me` | 9 | 2 | **-78%** |
| Client data fetch wall time p50 | 54 ms (min 46, max 73) | 11 ms (min 10, max 13) | **-80%** |

Real browser authenticated `/dashboard` timings on the SH!T 3 build (no baseline recorded):
- Cold load to visible persisted metrics (`Player Level`, `Total XP`, resume file name): **578 ms** with **2** `/api/*` requests (`/api/auth/me`, `/api/dashboard`).
- Client-side navigation `/mastery` -> `/dashboard` to visible metrics + resume: **329 ms** with **1** `/api/*` request (`/api/dashboard`, session check served from 15s cache).

### Lighthouse mobile (simulated throttling — noise caveats apply)
- `/` home **TBT**: **5653.0 ms -> 3546.5 ms** (**-2106.5 ms / -37.2%**), consistent across two clean after runs (3521.7 ms and 3546.5 ms).
- `/` home performance score: **67 -> 68** (within noise); FCP **974.9 ms -> 1066.9 ms** (second clean after run 777.5 ms — **unchanged within simulated-throttling noise**, not claimed as an FCP gain); CLS `0.0178 -> 0.0030`; Speed Index `4535.1 -> 4123.4 ms`; total byte weight `242,104 B -> 238,319 B`.
- `/dashboard` Lighthouse (score 50 -> 62, TBT 4913.0 ms -> 2574.5 ms) measured the **anonymous guard/login redirect** (`ProtectedRouteGuard` redirects to `/login?next=%2Fdashboard` in both builds), **not** the authenticated dashboard.
- Deterministic guardrail CPU overhead reduced via memoized numeric token parsing (`extractNumbers`, bounded 400-entry cache), single-pass regex validation, and precompiled per-token regexes in GitHub cross-validation.

---

## 7. Live Production Verification Results

Three full browser+API suites (Runs A, B, C) plus a focused same-deployment re-run of the non-streaming probe checks on Run C deployment were executed against the live production alias `https://shit-app-seven.vercel.app`:

### Run A — on `80cc1e6` (`dpl_DdRoM8q6jwdqQ9zQtDFyCm9qymzJ`), timestamp `2026-12-29T18:04:32Z`
Verified on live production:
- **Free-only policy (`/api/integration-status`):** HTTP 200; `freeOnly: true`, `paidModelsAllowed: false`; Firebase `configured: true, connected: true` (`mode: identity_toolkit`, `projectId: shit-app-dcf1b`); database `vercel_blob_workspace_store`. At Run A probe time `fallbackMode.active` was `true` / `aiInference: deterministic_fallback` (free-tier circuit breakers shift this dynamically — zero-cost policy holds in both modes).
- **GitHub honesty:** `integration-status` reported `github.configured: false, github.connected: false` (`Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET`); authenticated `GET /api/github/status` returned HTTP 200 `{ configured: false, connection: { connected: false }, snapshots: [], jobs: [] }`.
- **Non-streaming JSON session probes (2 demo accounts, `question_limit=10`):** both returned HTTP 200 JSON with **10 unique stems, 9 MCQs (90%)** in **30,778 ms** and **5,103 ms**. Both accounts deleted and wiped.
- **Guards:** anonymous `/dashboard` redirected to `/login?next=/dashboard` (`Welcome Back`, no private data); `/admin/ai-quality` rendered `Forbidden` and API returned **HTTP 403**.
- **UI flow:** demo login -> upload on `/#upload` -> `/dashboard` with all 6 metric labels; `Submit Answer` visible first load; streaming session requests returned HTTP 200 headers in **320 ms** and **308 ms**.
- **Full adaptive session:** reached `Challenge complete` (75 loop steps, 153,041 ms, 0 retries), exercised `Repair the gap` remediation; XP panels **10/10** matched `Base + Speed = Total` (`xp_total: 359 = 319 + 40` persisted, `attempts: 10`, `sessionsCompleted: 1`).
- **Mobile 390px** (`/`, `/profile`, `/practice/<id>`): no horizontal overflow; **zero uncaught page errors**.
- Run A **caught the Delete Account stale-XP bug** (later fixed in `e5717b8`). Run A also exhibited harness artifacts caused by launching Chromium with `--disable-http2` (HTTP/1.1 keep-alive `ERR_CONNECTION_RESET`) and querying the Google button before `<Suspense>` hydration — both corrected in Runs B and C without CSS or product changes.

### Run B — on `e5717b8` (`dpl_2bmogztmxtCm2j6nFCMYHBojqp6e`), timestamp `2026-12-29T18:27:15.644Z`
Clean harness: native HTTP/2 (no `--disable-http2`), `waitFor({ state: 'visible' })` hydration waits, fresh native mobile context (`390x844, isMobile: true, hasTouch: true`).
- **Result: 18/20 checks passed** (`allPassed: false`).
- Passed: free-only policy (`fallbackMode.active: false`, `live_llm_free_tier`), non-streaming probe account cleanup, guards (401/403/redirect), Google button visible & enabled, UI upload + all 6 dashboard labels, `Submit Answer` first load, full session completion (`Challenge complete`, `sawRemediation=true`, 0 retries, 20 steps / 35,594 ms), XP arithmetic (10 ok / 0 failed / 0 tier violations; persisted `xp_total: 180 = 160 + 20`), `Practice Again` fresh session, History report modal, mobile zero overflow on all 6 routes, Delete Account wipe including XP on original cookie (180 -> 0), zero page errors, zero unexpected API errors.
- Non-streaming probes: probe #0 returned HTTP 200 in **30,825 ms** (10 unique stems, 9 MCQs, wiped OK). Probe #1 threw `read ECONNRESET` with `sessionMs` unset (failed before session response resolved; account still cleaned and wiped, `cleanupOk: true`). This triggered the 20s budget hardening in `e999878`.

### Run C — single full-suite pass on final `e999878` (`dpl_A6KdS9gTWo1oXGYubUHm3vMsUQEL`)
- **Timestamp:** `2026-12-29T18:42:47.570Z` (end of run; deployment confirmed via `EXPECTED_COMMIT=e99987864325086bd3c8a972e23f51e1555e3a96`, `EXPECTED_DPL=dpl_A6KdS9gTWo1oXGYubUHm3vMsUQEL`).
- **Raw suite verdict:** `allPassed: false` — **18/20 checks `true`** in one unmodified pass. The only `false` flags are the two non-streaming probe flags, caused solely by probe #1's `ECONNRESET` on `POST /api/upload` (Playwright call log: `→ POST https://shit-app-seven.vercel.app/api/upload`); probe #1 never reached `/api/practice/session` (`sessionMs` undefined), and its account was still deleted and verified wiped (`cleanupOk: true`).
- `/api/integration-status` during Run C: HTTP 200, `freeOnly: true`, `paidModelsAllowed: false`, `fallbackMode: { active: false, aiInference: "live_llm_free_tier" }`, Firebase `configured: true, connected: true`, GitHub `configured: false, connected: false`.

| # | Check key (from harness JSON) | Result in single-pass Run C | Final status on `e999878` (Run C + focused re-run) | Evidence |
|---|---|---|---|---|
| 1 | `freeOnlyTrue` | **PASS** (`true`) | **PASS** | `/api/integration-status` HTTP 200, `freeOnly: true` |
| 2 | `paidModelsDisallowed` | **PASS** (`true`) | **PASS** | `paidModelsAllowed: false` |
| 3 | `nonStreamingProbesAll200And10Questions` | FAIL (in Run C) (`false`) | **PASS (verified via Run C probe #0 + focused re-run 3/3)** | Run C probe #0: HTTP 200 JSON, `hasSession=true`, 10 unique stems, 9 MCQs. Probe #1 failed **before** session creation on `POST /api/upload` (`ECONNRESET` on pooled keep-alive socket); focused same-deployment re-run with `Connection: close` passed **3/3** |
| 4 | `nonStreamingProbesUnder39s` | FAIL (in Run C) (`false`) | **PASS (same re-run)** | Run C probe #0 session latency **20,823 ms** (<39s); probe #1 had no session latency because it never reached `/api/practice/session`. Focused re-run session latencies: **17,732 / 3,168 / 3,453 ms** (all <39s) |
| 5 | `nonStreamingProbeAccountsCleanedAndWiped` | **PASS** (`true`) | **PASS** | Both Run C probe accounts deleted and verified wiped via original cookie; focused re-run accounts also wiped 3/3 (`xpTotal=0, projects=0, attempts=0`) |
| 6 | `unauthDashboardGuardRedirectsToLogin` | **PASS** (`true`) | **PASS** | Redirected to `https://shit-app-seven.vercel.app/login?next=%2Fdashboard`, `Welcome Back` shown, no private data, `GET /api/dashboard` -> HTTP 401 |
| 7 | `unauthAdminForbidden` | **PASS** (`true`) | **PASS** | `/admin/ai-quality` showed `Forbidden`, `GET /api/admin/ai-quality` -> HTTP 403 |
| 8 | `googleButtonPresentEnabled` | **PASS** (`true`) | **PASS** | `Continue with Google` visible and enabled after hydration; OAuth completion **not** attempted |
| 9 | `uiUploadAndProjectReady` | **PASS** (`true`) | **PASS** | UI upload on `/#upload` landed on `/dashboard` with ready project (`proj-my91vduu-b8cc6d52`) |
| 10 | `dashboardLabelsPresent` | **PASS** (`true`) | **PASS** | All 6 labels present: `Total XP`, `Player Level`, `Correct Streak`, `Concepts Mastered`, `Uploaded Resumes`, `GitHub Intelligence` |
| 11 | `uiSubmitVisibleFirstLoad` | **PASS** (`true`) | **PASS** | `Submit Answer` visible on first practice load; streaming NDJSON session headers HTTP 200 in [326, 304] ms |
| 12 | `uiFullSessionCompleted` | **PASS** (`true`) | **PASS** | Reached `Challenge complete` in 20 steps / 74,285 ms, `retryCount=0`, `sawRemediation=true` |
| 13 | `xpBreakdownArithmeticVerified` | **PASS** (`true`) | **PASS** | 10 passed, 0 failed, 0 speed-tier violations; samples: +5/+0=+5 (2.5s); +0/+0=+0 (2.6s); +5/+0=+5 (2.6s); +0/+0=+0 (2.6s); +5/+0=+5 (2.6s) |
| 14 | `practiceAgainStartsFreshSession` | **PASS** (`true`) | **PASS** | Clicked `Practice Again` -> new `/api/practice/session` requests (+1) and `Submit Answer` rendered (`submitVisibleAfter=true`) |
| 15 | `persistedXpAndAttemptsMatchCompletion` | **PASS** (`true`) | **PASS** | `xp_total=117` (`base 107 + speed 10`, exact match), `attempts=10`, `sessionsCompleted=1`, `concept_mastery.total=6` |
| 16 | `historyReportModalWorks` | **PASS** (`true`) | **PASS** | `Practice Sessions (2)` -> `View` -> `role=dialog` (`Readiness: not ready · Score 10/100`, full report text) -> `Close` hidden; `reportUnavailableShown=false` |
| 17 | `mobileNoHorizontalOverflowAllPages` | **PASS** (`true`) | **PASS** | Native mobile context (390x844, `isMobile: true, hasTouch: true`): `/`, `/dashboard`, `/mastery`, `/history`, `/profile`, `/practice/<id>` all `scrollWidth=390, overflow=0` |
| 18 | `demoAccountDeletedAndWipedIncludingXp` | **PASS** (`true`) | **PASS** | `DELETE /api/profile` HTTP 200, anonymous `authenticated=false`; original pre-delete cookie re-sent to `/api/dashboard` returned `projects=0, resumes=0, sessions=0, xp_total=0, base=0, speed=0, attempts=0, conceptMasteryTotal=0`; `/api/github/status` `connected=false, snapshots=0, jobs=0` |
| 19 | `zeroPageErrors` | **PASS** (`true`) | **PASS** | Desktop `pageErrors`=0, mobile `mobilePageErrors`=0 |
| 20 | `zeroUnexpectedApiErrors` | **PASS** (`true`) | **PASS** | Desktop `badApi`=0, mobile `mobileBadApi`=0, `abortedRequests`=0 |

### Focused same-deployment re-run of the non-streaming probe checks (on `e999878` / `dpl_A6KdS9gTWo1oXGYubUHm3vMsUQEL`)
- **Timestamp:** `2026-12-29T18:44:36.029Z` — executed immediately after Run C against the **unchanged** production alias (re-confirmed `x-vercel-id` live HTTP 200 afterwards; no redeploy between Run C and this re-run).
- **Method:** identical Playwright `browser.newContext()` + `ctx.request.post` (`APIRequestContext`) calling `/api/auth/login`, `/api/upload`, non-streaming `POST /api/practice/session` (`Accept: application/json`, `{ mode: 'adaptive', question_limit: 10 }`), then `DELETE /api/profile` and original-cookie `/api/dashboard` wipe verification — with **`Connection: close`** on requests so no pooled half-closed HTTP/1.1 socket is reused.

| Probe | Login | Upload HTTP / ms | Non-streaming `POST /api/practice/session` | Session latency | Stems / MCQs / unique | Account deleted & wiped (`xp_total`) |
|---|---|---|---|---|---|---|
| 0 | HTTP 200 | HTTP 200 / 36,398 ms | HTTP 200 `application/json`, `hasSession=true` | **17,732 ms** | 10 / 9 (90%) / 10 | Yes, `ok=true` (`xp_total=0`) |
| 1 | HTTP 200 | HTTP 200 / 1,470 ms | HTTP 200 `application/json`, `hasSession=true` | **3,168 ms** | 10 / 9 (90%) / 10 | Yes, `ok=true` (`xp_total=0`) |
| 2 | HTTP 200 | HTTP 200 / 1,351 ms | HTTP 200 `application/json`, `hasSession=true` | **3,453 ms** | 10 / 9 (90%) / 10 | Yes, `ok=true` (`xp_total=0`) |

- **Result:** `allOk: true` — **3/3** non-streaming probes returned HTTP 200 JSON with `hasSession=true`, 10 unique stems, 9 MCQs (90%, >=85% requirement met), all session latencies <39s (17,732, 3,168, 3,453 ms), and all 3 accounts deleted and verified wiped (`xp_total=0`).
- **Consolidated live verification statement on `e999878` / `dpl_A6KdS9gTWo1oXGYubUHm3vMsUQEL`:** every one of the 20 verification criteria above passed live on this exact commit and deployment — 18 directly in Run C (plus non-streaming probe #0 at 20,823 ms inside Run C), and both probe flags re-verified 3/3 in the focused same-deployment re-run. Combined across Run C probe #0 and the focused re-run, **4/4 non-streaming `/api/practice/session` requests that reached the route succeeded with HTTP 200, 10 unique stems, and 9 MCQs in 3,168–20,823 ms**. A single unmodified run with all 20 booleans `true` in one JSON blob was not obtained because of Playwright's keep-alive upload socket reset in Run C; both raw outcomes are reported verbatim above.

---

## 8. Exact Remaining Blockers and Limitations (Not Resolved / Not Claimed)

1. **Google OAuth end-to-end sign-in not verified:** `Continue with Google` renders, is visible and enabled, and Firebase Identity Toolkit reports `connected: true` (`projectId: shit-app-dcf1b`), but completing a real Google OAuth sign-in requires real Google account credentials/consent and was **not** performed.
2. **GitHub OAuth & ingestion unverified in production:**
   - `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are **not configured** in Vercel production (`/api/integration-status` -> `configured: false, connected: false`, message `GitHub OAuth is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.`). Live verification therefore only proves honest reporting and unit-tested logic, not a real GitHub connection.
   - Private repository contents additionally require a **GitHub App installation** (`Contents: Read`, `Metadata: Read`) — classic OAuth uses least-privilege `read:user` scope and cannot grant true read-only private contents access; private repo App flow is not implemented.
   - Live cross-validation against real user GitHub repositories could not be exercised in production (4-status cross-validation is unit-tested deterministically).
3. **Live LLM judge unmeasured & partial live prompt-injection probes:** `llm_judge_agreement` was unavailable in deterministic, mock, and live eval runs (circuit open for `openrouter/google/gemma-4-31b-it:free`; external AI disabled offline). It is reported as `0` placeholder with `Not measured` details and never counted as passing. In the live eval run, only **29/50** live LLM prompt-injection probes completed (**21 unavailable** due to free-tier limits); the **100%** `prompt_injection_block_rate` is the deterministic policy-layer metric (50/50).
4. **Live eval not re-run on the very last commit `e999878`:** mock and deterministic evals were re-run on `e999878` (score 100 each), but `eval:live` results come from `2026-12-28T11:14:45Z` (pre-`9f43a13` SH!T 3.0 working tree) to conserve free-tier model quota. Live free-tier calls are also subject to provider availability.
5. **Free-tier AI availability causes dynamic fallback:** OpenRouter free-tier rate limits and circuit breakers periodically open, switching `fallbackMode.active` / `aiInference` between `live_llm_free_tier` and `deterministic_fallback` (observed `true` in Run A and `false` in Runs B and C). Deterministic fallback preserves grounding, non-duplication, MCQ ratio, and zero cost, but some questions generated during degraded windows are built deterministically rather than by a live LLM.
6. **Cold non-streaming `/api/upload` latency can be ~36s:** in the focused probe re-run, upload #0 took **36,398 ms** (LLM concept-map/resume analysis on a cold serverless worker) before returning HTTP 200, while uploads #1/#2 took 1,470 ms and 1,351 ms. It succeeded on a fresh `Connection: close` socket, but non-streaming API clients should use generous timeouts (>=60s for upload) and prefer the browser's streaming session loader for lowest-latency feedback.
7. **Vercel Hobby plan observability limits:**
   - Production runtime logs are unavailable on the current plan without Observability Plus, so live debugging relied on external HTTP/browser probes and `vercel inspect` (and REST `/v13/deployments` returned `invalidToken` with the local token, so `vc.js inspect` was used).
   - Production `AI_DASHBOARD_TOKEN` is unknown/unset for external probes, so `/admin/ai-quality` was verified only in its **unauthorized** state (`Forbidden` UI, HTTP 403 API), not with real admin data.
8. **Stateless HMAC session cookie lifetime:** `shit_session` is a stateless HMAC-signed token (`src/lib/auth-session.ts`). `DELETE /api/profile` clears the cookie on the response and wipes all workspace data, but an old copied cookie remains cryptographically verifiable until `exp` (verified in tests and live: re-sending it returns HTTP 200 with an **empty** workspace and `xp_total = 0`, never any deleted data or GitHub tokens). There is no token revocation list for logout/deletion on other devices.
9. **Untracked CI workflow and local artifacts (intentional):**
   - `.github/workflows/ci.yml` remains **untracked** and unpushed (GitHub token lacks `workflow` scope).
   - Generated eval reports (`src/lib/evals/reports/*.json`) and `.env*` are **never committed**.
   - Isolated `demo-*` workspaces from earlier pre-fix crashed probes may remain as orphan blobs under unguessable random `demo-*` IDs in Vercel Blob (not linked to any real user and inaccessible without their HMAC-signed cookies). Every demo/probe account created in Runs A, B, C and the focused re-runs was explicitly deleted and verified wiped (`xp_total = 0`).

---

## 9. Security, Privacy, and Zero-Cost Confirmation

- **Zero-cost mode live-verified:** `/api/integration-status` returned HTTP 200 immediately after all final verification runs (`x-vercel-id: bom1::iad1::qlg6j-1798570003512-11f4e39b0021`) confirming `freeOnly: true` (`AI_FREE_ONLY=true`) and `paidModelsAllowed: false` (`AI_ALLOW_PAID_MODELS=false`), and `fallbackMode.active: false` / `aiInference: live_llm_free_tier` at that check. No paid API, paid model, paid Vercel add-on, or paid infrastructure was enabled or used.
- **Token & data hygiene:** GitHub OAuth tokens are AES-256-GCM encrypted at rest server-side, never returned to client APIs, and wiped on account deletion (unit-tested and live-verified via `/api/github/status` with original cookie). Resume `extracted_text` is never exposed via `/api/resumes` (`extracted_text: ''` to clients, asserted in `tests/integration.test.ts`).
- **Prompt-injection & untrusted-content guardrails:** untrusted resume/GitHub content wrapping and policy guardrails remain active (`untrusted_data_wrapper_rate = 100%`, deterministic `prompt_injection_block_rate = 100%` [50/50]).
- **Repository hygiene:** no secrets, `.env*` files, private tokens, `.github/` workflows, or generated `src/lib/evals/reports/*.json` files were committed. Every source commit staged only specific source/test/doc files (never `git add -A`); final pre-report tracked working tree was clean at `e99987864325086bd3c8a972e23f51e1555e3a96`.
