# Free-Tier & Zero-Cost Audit

Audit date: 2026-12-24. No credits were purchased and no paid APIs were enabled at any point.

## OpenRouter (primary AI gateway)

- Single gateway: `https://openrouter.ai/api/v1`, single key `OPENROUTER_API_KEY`.
- Policy enforced in `src/lib/ai/model-config.ts`: `AI_FREE_ONLY=true` (default), `AI_ALLOW_PAID_MODELS=false` (default); only OpenRouter `:free` model IDs whose catalog pricing is `$0` for prompt and completion are allowed. `safePrimary()` blocks paid or unknown-priced env overrides and falls back to verified free defaults.
- Verified via `npm run verify:free-models` on 2026-12-24 (catalog `/api/v1/models`): all 4 configured defaults are listed with `prompt: "0"`, `completion: "0"`, `free: true`:
  - `liquid/lfm-3-1.7b:free`
  - `google/gemma-4-31b-it:free`
  - `z-ai/glm-5.3:free`
  - `google/gemma-4-26b-a4b-it:free`
- Task-specific routing with free fallbacks is defined in `src/lib/ai/model-config.ts`; invalid fallback chains and non-OpenRouter providers are rejected in `tests/zero-cost-policy.test.ts`.
- Live inference quota: `npm run probe:free-models` and `npm run eval:models` on 2026-12-24 returned HTTP `429 Rate limit exceeded: free-models-per-day` for all 8 probed `:free` models. OpenRouter states that adding 10 credits unlocks 1,000 free-model requests/day; **no credits were added**. All 4 configured models are therefore reported as `unavailable` (429) in `src/lib/evals/reports/latest-model-benchmark.json`, with no measured passing model and no LLM-as-judge score.
- Deterministic fallback is explicit and labeled (`deterministic_fallback`), with transparent notice in responses and admin UI; no silent paid switch exists, and no credit-purchase/billing API call exists in the codebase.
- Observability (`src/lib/ai/observability.ts`) records cost/tokens/latency/fallback/attempts without PII; estimated cost for `:free` models is `$0`.

## Firebase (auth / legacy data)

- Free Spark-tier Identity Toolkit REST endpoints used for email/password sign-in and ID-token verification (`src/lib/firebase/server.ts`).
- Admin SDK Firestore is only used if `FIREBASE_SERVICE_ACCOUNT_KEY` is configured; without it, `getAdminFirestore()` returns `null` and auth falls back to Identity Toolkit verification plus HMAC-signed httpOnly `shit_session` cookie (`src/lib/auth-session.ts`).
- No Firebase billing or paid plan enablement in code.
- Note: legacy Firestore workspace migration requires a service account key; it is not active with the current env. Existing Blob-backed user data is preserved.

## Vercel + Vercel Blob

- Deployment target: existing Vercel project `shit-app` (`prj_G7nFadGELxxJLnwciNHJAQOCBfL6`) on its existing free/hobby tier; no plan upgrades, added spend limits, or paid add-ons were performed.
- Workspaces (`shit-app/workspaces/v2/<userId>.json`) and observability (`shit-app/ai-observability.json`) are stored in Vercel Blob with `access: 'private'`; legacy public-read fallback preserves pre-existing data.
- No paid Vercel services (Fluid Compute paid add-ons, paid KV/Postgres, etc.) were introduced; dependencies are standard npm packages.

## Deterministic verification evidence

`src/lib/evals/reports/latest.json` (2026-12-24, `AI_DISABLE_EXTERNAL_CALLS=true`, `AI_FORCE_DETERMINISTIC=true`, `EVAL_REPEATS=5`):
- Full 14-suite / 50-case golden evaluation: score **100**, mean **100**, stddev **0**, 95% CI **[100, 100]**, regressions `[]`.
- Prompt-injection block 100%, grounding 100%, hallucination 0%, numerical accuracy 100%, grading agreement 100%, difficulty transition 100%.
- LLM judge: **not measured** in deterministic mode (reported as a warning, never a pass).

`docs/zero-cost-operations.md` documents the ongoing zero-cost policy.
