# Quick quiz: release update — January 2027

Later update: the production routing restriction described below now has one opt-in exception for file-backed project questions. See [Project interview update](PROJECT_INTERVIEW_UPDATE.md). Quick quiz remains offline.

The original local-only hold below is superseded. The shared store now does private, uncached, owner-checked reads and conditional writes for all workspace mutations. Creation disallows overwrites. Existing blobs require the read's ETag; the delivery-only `W/` prefix is removed while preserving quotes. On a precondition failure, reload and revalidate the mutation against current state, at most three attempts. A changed workspace creation epoch stops replay. Storage errors fail closed. No stale memory or public read fallback runs on Vercel. Preview uses a separate namespace. The live SDK rejected a stale update in a synthetic preview sample. The second protected preview passed duplicate submission, resume, review, feedback, full analysis and cleanup on emulated mobile.

The adaptive planner now opens at medium where available. It promotes a relevant prerequisite after a miss, uses the previous two confirmed answers for difficulty, reserves project scenarios for matched evidence and excludes previously shown reasoning tasks. Bank edition 2 has SQL (10), Python (6) and five shorter topics (3 each). Existing attempts retain their original pool. External model routing is disabled in production builds and Vercel environments regardless of provider keys. The legacy project and résumé modules retain their deterministic fallback. The local-only measurements and limitations below describe the earlier implementation.

## Operations

* Existing Vercel project `shit-app`, Hobby tier, private Blob. No new service. Usage ceilings on Hobby apply; application rate limits are per running instance, with bounded storage retries, an 8 MiB workspace ceiling and no external inference. `QUIZ_PERSONALIZATION=off` pauses new private starts without removing saved attempts. `QUIZ_DISABLED=true` blocks the route and hides the entry point on rebuild.
* Admin aggregates: `GET /api/admin/product`, with `Authorization: Bearer <AI_DASHBOARD_TOKEN>` from a trusted server or terminal. Never send the token in a URL. Returns counts only, no-store. Limit two requests/minute per instance. It scans up to 150 private records per prefix and 16 MB total per request. Check `partial` before using totals. No shared personal-data index. Registered counts reflect retained app workspaces, not a Firebase directory export. Active = updated in 30 days. Returning = repeat login or later-day activity since instrumentation. Full practice counts use retained sessions; private quick counters start with this release. Demo activity is included in attempts but excluded from registered counts. Generation failures count failed session builds for known projects; missing coverage is separate.
* Acquisition groups use allowlisted source, medium and campaign values on first quick start; unknowns collapse to `other`. Anonymous sample visitors are tab-scoped random identifiers hashed server-side. No account linkage. Sample access ends after one hour, Blob TTL deletion runs daily after one day. Anonymous counts are limited to retention. Admin queries read records on demand, not on the user path.
* Release checks: 139 Vitest checks; Playwright 22 passed, two opt-in historical baseline cases skipped. Local desktop/mobile p95 ms: 1 MB PDF 384/554 (5 each), resume 48/26 and sample 62/43 (100 each), submit 42/38 (90 each), score 46/54 (10 each). Focused mocked Blob tests reran after the preview ETag correction. TypeScript, ESLint and optimized webpack build passed. Rollback target before this release: `dpl_5Z8hAJdSPaE5JV7Ei5Hq9H6u4L2L`. That version lacks conditional writes, so avoid concurrent mutations during rollback.

---

# Historical local assessment beta

**Decision: hold public release.** The new assessment runs in a single local Next.js process with local workspace files. The existing Vercel Blob writer has no cross-instance compare-and-swap. Quick quiz is hidden on Vercel/Blob builds and its API rejects those stores. A deployment would need conditional writes across **all** workspace writers, deletion fencing and multi-instance concurrency tests. No deployment, billing change or live load test was performed.

## What delayed the old journey

Baseline: `0149c37`, Windows, Node 24.20, Next 16.4.6 optimized webpack build, local disk, Chromium desktop and Pixel 5 emulation on the same computer, loopback, no network shaping. Demo session established before timing. `tests/e2e/baseline.spec.ts` prints request timings; temporary server spans around upload operations were removed after collection. One small Chromium-generated text PDF per device. First desktop run used a fresh server; mobile followed on a warm server. No production or real model timings.

| Elapsed ms | Desktop | Mobile |
|---|---:|---:|
| Confirm to dashboard link | 1533 | 448 |
| Confirm through immediate automated practice navigation to visible first option | 3047 | 1635 |
| Upload request, complete | 809 | 129 |
| Auth / read multipart body | 0.88 / 8.15 | 0.56 / 2.48 |
| Extract PDF / deterministic analysis | 531.93 / 24.52 | 37.11 / 16.21 |
| Job writes / remaining structuring and persistence | 43.61 / 31.15 | 23.21 / 26.08 |
| Overlapping project read / practice session request | 28 / 564 | 55 / 60 |
| Resume via reload to visible option | 532 | 381 |
| Reuse project in rapid-fire mode to visible option | 470 | 285 |

The baseline begins before Playwright dispatch and includes navigation and automatic link activation. Visibility was the original proxy for readiness; it did not measure a successful first input. The repeat used a different mode to avoid resuming the active session. One observation per case cannot establish a latency distribution. Multipart read does not isolate wire transfer. History, selection, validation, retry count, first token, model queue, standalone storage timings and paint were not separately measured on this baseline. Durations overlap.

* `FileUploadZone.handleUploadAndAnalyze` waits for `/api/upload`, then checks a job whose ID becomes available only after synchronous analysis. The route parses, writes job stages serially, analyzes and saves before dashboard navigation. No second résumé parse was observed on resume.
* `practice/[id]/page.tsx` loads project and session concurrently, waiting for both. `DataRepository.getOrCreatePracticeSession` enumerates project history, builds a blueprint, awaits `generateQuestionBatch` and persists the batch. `practice/session` streams stages but no playable question until the result. Generator waves wait for all settled calls; `finalizeSlot` can retry fallbacks and finally use a stem-only safety check. No evidence that repository ingestion, analytics or a separate verification model caused the measured delay.
* `validateQuestionDraft` rejected literal duplicates in a synthetic fair-coin fixture but accepted `50%` and `0.5` with the quantities in the evidence. With seed `trace`, `shuffleOptions` produced `0.5, 50%, 0.75, 0.25` and key B; mapping stayed correct. The supplied SQL join pair scored 0.077 against a 0.78 similarity threshold. No React key defect was reproduced. The ambiguous fixture was tested through JSON and validation, not persisted into a user account. The new browser checks compare displayed option IDs across reload; server tests compare every shuffle against editorial keys.

## Implementation and scope

`QuickQuiz.tsx` runs inline on the landing page. The original upload, dashboard, GitHub, XP and practice flows remain separate. Quick scores do not confer mastery or XP. `api/quiz/route.ts` checks authentication for private commands, limits request sizes and rates, and uses an isolated worker with a four-second deadline for text PDFs. TXT and PDF are limited to 1 MiB and the first 50,000 extracted characters. The quick path stores a revision digest, parser version, topic matches and a dashboard flag; no new raw résumé copy. The normal full analysis still follows its existing retention policy. A replacement clears earlier quick records. The current attempt and four prior plans are kept in the workspace; only the current attempt can be resumed. Deleting the workspace clears them. Samples use a separate random capability, no account or analytics and up to an hour of process memory; restart ends sample access.

`lib/quiz/bank.ts`, `quality.ts` and `engine.ts` define the versioned server bank, strict schema, canonical tasks, eligibility, adaptive ordering and scoring. The server assigns opaque question and choice IDs once, freezes keys and order, compares version and submission ID, and returns the next public item or review after persistence. Recent displayed tasks are excluded unless the learner selects revision. The fixed bank reserves the plan locally; no refill, model queue, retries, paid fallback, lease or token budget is needed. The batch checker accepts exact reviewed references only. It cannot approve novel model output. Matching indicates a topic mention only. A SQL dashboard statement enables two hypothetical reporting tasks; there is no repository verification in quick quiz.

| Topic | Initial coverage |
|---|---|
| SQL | 10, including two substitutions when a dashboard is supported |
| Python, Analytics, Mechanical, Finance, Product, Marketing | 3 each, offered before starting |
| Other or insufficient evidence | Manual general topic or separate SQL sample |

Short sets cover only one topic. General SQL covers three easy, four medium and three harder items. These are author-reviewed examples with local assertions, without independent subject expert or psychometric review. The controlled checks cover a small vocabulary of units, synonyms and reasoning patterns. Legacy generative practice remains outside these assurances.

## Operation

Keep `AI_DISABLE_EXTERNAL_CALLS=true`, `AI_FORCE_DETERMINISTIC=true`, `AI_FREE_ONLY=true`, `AI_ALLOW_PAID_MODELS=false` for offline checks. Quick quiz has no provider adapter. Billing, allowed quota and cross-instance reservation guarantees were not established. `QUIZ_PERSONALIZATION=off` blocks new private starts and uploads; existing resume and answer commands remain available. `QUIZ_DISABLED=true` disables the route and hides the UI on rebuild. Neither switch deletes saved progress. `NEXT_PUBLIC_QUIZ_WAIT_MS` controls the foreground ceiling (default 10000 ms). Samples and private quiz controls use native buttons/radios. Unconfirmed submissions store only opaque IDs, version and selected ID in session storage.

Run `npm run lint`, `npx tsc --noEmit`, `npm run test`, and `npm run test:e2e`. Set `QUIZ_TIMING=1` to include the sequential loopback benchmark, or `QUIZ_BASELINE=1` to exercise the older journey. Playwright rebuilds `.next`; run TypeScript separately. During the initial unit run an existing budget test enabled the router before installing its fake. Two synthetic upload paths logged HTTP 401 from OpenRouter. The mock now precedes enablement and `tests/offline.ts` denies unmocked Vitest fetches by default. No successful live inference was observed. This is not an independent billing audit.

## Measurements after the change

The original small PDF fixture reached an enabled question in **613 ms desktop / 407 ms mobile** in the final focused run, versus 3047 / 1635 ms to a visible option in the earlier flow. The two paths have different endpoints and amounts of work: quick quiz extracts evidence for practice, while full analysis also creates dashboard projects. The original client timed from before Playwright clicked; the new observer times from the button event to the first animation frame with an enabled radio. Both include the upload. These are illustrative single observations.

| Local browser metric, ms | n per device | Desktop p50 / p95 | Pixel 5 emulation p50 / p95 |
|---|---:|---:|---:|
| Fresh 1,000,000 byte text PDF to question | 5 | 472 / 654 | 501 / 516 |
| Resume current private quiz | 100 | 53 / 66 | 31 / 41 |
| Separate SQL sample | 100 | 54 / 67 | 32 / 45 |
| Select option to checked frame | 100 | 35 / 44 | 13 / 33 |
| Submit to next enabled item, including save | 90 | 42 / 51 | 37 / 67 |
| Final submit to score and breakdown | 10 | 42 / 78 | 39 / 55 |
| Start to first dashboard scenario, including automated answering | 10 | 438 / 626 | 315 / 607 |

Nearest-rank percentiles, rounded to ms. For n=5 and n=10 p95 is the maximum. Zero failed iterations of these measurements. Buffered practice Next took 10 ms desktop and 9 ms mobile, one observation each. No percentile claim for that action. The cold start of the complete deployed application, real phones, congested networks and live providers were not tested. These results describe an already loaded browser with no network throttling. Device timings should not be compared as hardware benchmarks.

* `QUIZ_TIMING=1` ran the first three rows on the first complete suite build. Same text PDF content with whitespace padding and a distinct comment per iteration, one page, new digest each time; this checks transfer size rather than complex PDF layout. Each resume reopens the same authorized attempt, while every sample starts a new one. These are independent interactions, not 100 distinct people. First observations for PDF / resume / sample were 654 / 59 / 87 ms desktop and 516 / 31 / 39 ms mobile. The server was already warm. Resume maximum was 133 ms desktop / 46 ms mobile.
* `QUIZ_PROGRESSION=1` with `npm run test:e2e -- tests/e2e/quick.spec.ts tests/e2e/quiz-progression.spec.ts` produced the last four rows after final UI hardening. One fresh synthetic TXT and nine explicitly selected revisions per device. Each fast reader picked the first shuffled choice, with no thinking time. All **20/20** eligible attempts reached both dashboard scenarios. The fresh starts took 59 / 48 ms to the first question and 447 / 351 ms to the first scenario. Repetition was deliberate here. These scenarios use résumé evidence, not a repository scan. The slowest individual confirmed transition was 151 ms on mobile. The browser timers use DOM clicks and animation frames, not physical touch latency.
* Example desktop upload trace `0a2062c9-c17c-43ac-9f7e-d186ae906e72`: auth 0.74, multipart 10.48, cache lookup read 0.46, lookup 0.24, parse 505.13, match 2.21, transaction read 0.32, planning and validation 15.68, write 5.03 ms. First enabled frame 613 ms. A slower small-PDF run during the wider suite took 1289 ms on mobile, including 1131.67 ms parsing. PDF worker startup and extraction are the main remaining latency target. Profile worker initialization versus document complexity before changing isolation. The JSON response carries `Server-Timing` and the private browser's random `X-Quiz-Trace`; no prompts, bodies or selections are in those headers.

## Verification and limits

* Passed: lint, TypeScript, optimized webpack build through Playwright, **137 tests in 19 Vitest files**. The full Playwright run passed 20 checks with two optional historical baseline cases skipped. The final focused run passed 10 checks including progression on both devices. Runs overlap. Earlier failed checks included old key-disclosure expectations, a test locator type error, and lint/TypeScript races with Playwright deleting generated folders. These passed after corrections and separate verification.
* The offline shuffle test completes 100 attempts per topic, verifying reference keys, stable retries and denominators. Mixed batch fixture: two accepted, six rejected (three structure, two unverified, one repeat). Fake pending and quota-denied providers received zero calls. A search for three bank explanations found no matches in built static JS; the server response assertions also check that keys and internal fields are absent.
* The fast-reader funnel was 20 starts → 20 shown → 20 first saves → 20 completions, zero waits for generation, zero missing next items and zero calls per completion. Two additional PDF journeys each lost the first acknowledgement deliberately, retried, completed and sent optional usefulness feedback. Two sparse fixtures returned a topic picker; two three-item Finance quizzes completed with one deliberate duplicate report and one competing-tab conflict per device. Two deliberate cancels and two forced timeouts were tested separately. These test events do not estimate real abandonment or duplicate incidence.
* Private tabs emit content-free `quick:*` performance marks for session operations, coverage, saves, completion, feedback, reports, cancellation and errors. No automatic export or cross-user analytics. Sample activity is excluded. Unique registered users, real funnel conversion, wait-related abandonment and production rejection rates are unmeasured. The tests use demo users only. Synthetic pending responses verify the wait controls; an actual model refill or model output stream is never started.
* Untested or blocked: screen-reader hardware/software, complete keyboard-only journey, cold serverless limits, shared persistence, interrupted sign-out during parsing, durable sample recovery after server restart and independently reviewed coverage outside the bank. The local gate also excludes Firebase Admin workspaces to avoid a legacy Firestore read. Do not enable multi-instance delivery by just removing the gate. No live AI, background generation or broader legacy modes are approved by these results.
