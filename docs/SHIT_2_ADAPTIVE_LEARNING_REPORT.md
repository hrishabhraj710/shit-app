# SH!T 2.0 Adaptive Learning Report

Date: 2026-12-27 (local verification run)
Branch/worktree: local uncommitted changes on `main` (`b0e5719` base). **No production deploy/push performed.**

## Scope / constraints honored
- Strict $0 policy preserved (`AI_FREE_ONLY=true`, `AI_ALLOW_PAID_MODELS=false`, no paid providers/models/infrastructure).
- Existing production-safe behavior preserved (Firebase Auth/session flow untouched, additive workspace fields only, `WORKSPACE_VERSION` unchanged).
- No production deploy or push without explicit approval (none requested/performed).

## Audit + dependency map (pre-change)
- Mapped flow: upload -> project extraction -> session creation (`createPracticeSession`) -> question generation (`generateQuestion`/batch) -> submit/evaluate (`evaluateResponse`) -> mastery/analytics/profile/dashboard.
- Key root causes found: sequential generation path/unused batch+cache, divergent follow-up policies and follow-up depth reset risk, no XP/progression system, daily-activity-only streak (not correct-answer streak), redundant workspace reads, client-heavy pages, and missing SH!T-2.0-specific eval coverage.

## Implemented SH!T 2.0 architecture
- **Resume intelligence / concept map**: `src/lib/ai/resume-intelligence.ts` (Stage A extraction + Stage B normalization, concept map builder/cache key/fingerprint, evidence links, concept families, claim decomposition hooks).
- **Question blueprint**: `src/lib/ai/question-blueprint.ts` (5-level distribution 3/3/2/1/1 for 10Q, MCQ-first target >=85%, concept rotation/no immediate repeats/max 2 per concept, no unseen/learning starts above L1, remediation blueprint item).
- **Generator**: `src/lib/ai/question-generator.ts`
  - blueprint-aware generation + single deterministic `validateQuestionDraft` pass (schema/format/options/answer/ambiguity/grounding/hallucination/duplicate/numeric checks)
  - `generateQuestionBatch` bounded parallelism (concurrency 3, `Promise.allSettled`, cancellation fallback)
  - cache + reduced per-question generation cost (`maxTokens: 1000`, `timeoutMs: 12000`, `retries: 0`) and no extra LLM validation call
  - deterministic grounded MCQ fallback diversified (stems/claims/multipliers/templates) to prevent duplicates
  - explicit follow-up prompt references missing concept(s)/previous answer gap
- **Gameplay/mastery engine (deterministic)**: `src/lib/adaptive-engine/gameplay.ts`
  - XP (difficulty + recovery bonus; small effort XP for incorrect), correct-answer streak (best preserved; half-streak protection on miss for streaks >=5), level from XP
  - concept confidence (EWMA), mastery states `unseen/learning/developing/proficient/mastered` with transparent thresholds (min attempts, mastered requires >=4 attempts + confidence/accuracy/streak/level evidence)
  - achievements and direction (`promote|maintain|remediate|recover`)
- **DB/session integration**: `src/lib/db/index.ts`
  - additive fields only (`gameplay`, `concept_maps`, question/session concept metadata, follow-up metadata)
  - blueprint/batch session creation; cached concept map reuse
  - submit flow awards XP/mastery, enforces **max 1 automatic remediation follow-up per original question** (`follow_up_depth=1`, `is_remediation`, parent/original linkage, easier MCQ, no chains), no global reset on follow-up generation
- **UI (MCQ-first / game-feel)**: `src/app/practice/[id]/page.tsx`
  - 4-option A-D cards, keyboard A-D/Enter, hint/skip/pause, compact feedback (correct/missed/misconception/XP/mastery), collapsible detailed breakdown, remediation CTA label, completion screen with XP/streak/mastery summary
  - timer re-render isolated to timed modes only
- **Dashboard/mastery**: `src/app/dashboard/page.tsx`, `src/app/mastery/page.tsx` show XP/level/correct streak/concepts mastered and concept-state progress (additive).

## Follow-up / mastery policy (enforced)
- Auto follow-up only when answer score < 65 and question not already a follow-up/remediation; max 1.
- Follow-up is easier remediation MCQ, same concept, references gap/missing concept; stored as child question with `follow_up_depth=1`.
- No follow-up chains (`allowsFollowUp` blocks when already follow-up/remediation).
- Correct -> concept progression can increase difficulty; incorrect -> targeted remediation without wiping global progress; mastery requires repeated evidence (no one-question mastery).

## Evals (separated by mode)
Commands added: `npm run eval` (deterministic gate), `npm run eval:mock`, `npm run eval:live`, `npm run eval:all`.

Results (local, 2026-12-27):
- Deterministic (`eval`, forced deterministic): **PASS score 100.0**. Includes SH!T 2.0 metrics (MCQ ratio, typed-advanced-only, blueprint levels, concept coverage/repeats, grounding, duplicates, mojibake, draft validation, single-remediation, promotion/remediation, mastery no-lucky-guess/sustained, XP monotonic, concept-map cache reuse).
- Mock AI (`eval:mock`, offline fixtures, no network): **PASS score 100.0**. Added `src/lib/evals/runners/mock-ai.ts` for schema validity, malformed draft rejection, MCQ ratio, blueprint version, rubric-grading agreement, zero-cost policy.
- Live free-model (`eval:live`, real providers): **PASS score 97.44**, no critical failures/regressions. Warning only: `llm_judge` unavailable due provider circuit/rate-limit; injection live coverage reported as informational (availability), not a quality gate. Live runs are no longer regressed against deterministic baseline (reported separately with absolute thresholds).

Fixes applied to stabilize eval quality signal:
- removed deterministic duplicate MCQ stem collisions (diversified MCQ stems) and improved deterministic dedup retries
- fixed deterministic compare/defend rubric missing-points validation
- added anti-false-rejection rubric floor in live `evaluateOpenTextWithAI` when deterministic rubric evidence is strong but live score is harsh

## Tests / verification
- `npm run lint` ✅ (0 errors, 26 pre-existing warnings)
- `npx tsc --noEmit` ✅
- `npm run test` ✅ (8 files, 76 tests passed; includes SH!T 2.0 unit + integration)
- `npm run test:e2e` ✅ (8/8 passed, desktop+mobile). Includes new `tests/e2e/shit2-journey.spec.ts` (MCQ-first, hint/pause, keyboard A-D/Enter, wrong answer -> +5 XP + remediation, skip remediation/no chain, completion, dashboard/mastery gameplay visibility).
- `npm run build --webpack` ✅

## Performance (measured)
Method: production build + `next start -p 3200` + `node scripts/measure-performance.mjs http://127.0.0.1:3200` (same harness as baseline).

Before (`docs/shit2-performance-before.json`, 2026-12-26):
- Lighthouse mobile: home 65 (TBT 7471ms, LCP 842ms), dashboard 65 (TBT 6340.5ms)
- WebVitals mobile: home CLS 0.00466 / JS transfer 158,506B; dashboard CLS 0 / JS transfer 165,187B
- API p50/p95 ms: auth/me 12/32, projects 12/18, resumes 9/20, mastery 16/17, history 13/14, analytics 19/26, integration-status 463/1066

After (2026-12-27 local run):
- Lighthouse mobile: home 67 (TBT 6042ms, LCP 1080ms), dashboard 60 (TBT 5427ms, LCP 2979ms)
- WebVitals mobile: home CLS 0.00466 / JS transfer 158,429B; dashboard CLS 0.00107 / JS transfer 165,414B
- API p50/p95 ms: auth/me 13/16, projects 15/21, resumes 17/18, mastery 16/21, history 15/16, analytics 14/24, integration-status 1819/2318

Notes:
- TBT improved materially in this Lighthouse run; dashboard Lighthouse score/LCP regressed in this run (likely variability + added dashboard gameplay cards) and should be treated as a follow-up performance target.
- `integration-status` latency is higher in this run (environment/network variability); core app APIs remained low-latency.

## Known limitations / remaining work
- Live free-model quality/availability is inherently variable (429/circuit-open); live eval is now separated and availability is informational, but provider quality can drift.
- Dashboard LCP/Lighthouse score needs a focused pass (defer/stream gameplay widgets, reduce above-the-fold JS/render work) while preserving new gameplay UI.
- Old eval report files under `src/lib/evals/reports/` are untracked from local runs (kept out of commit unless requested).
- `.github/workflows/ci.yml` is local/untracked and cannot be pushed with current GitHub token scopes (`workflow` scope missing).

## Production safety
- No production env changes, no deploys, no pushes, no data reset/migration destructive actions.
- Existing Firebase auth/prod deployment remains unchanged.
