# Free-Tier & Zero-Cost Audit

Audit date: 2026-12-25 (multi-provider extension of the 2026-12-24 audit). No credits were purchased and no paid APIs were enabled at any point.

## Verified $0 providers (default routing order: Gemini → Groq → OpenRouter)

### Google Gemini Developer API — VERIFIED $0 Free tier
- Official pricing docs: https://ai.google.dev/gemini-api/docs/pricing ("Free of charge" for input and output on listed models).
- Rate limits (RPM/TPM/RPD per project): https://ai.google.dev/gemini-api/docs/rate-limits
- Interactions API + structured output: https://ai.google.dev/api/interactions , https://ai.google.dev/gemini-api/docs/structured-output
- Verified $0 text model IDs in allowlist: `gemini-3.5-flash-lite`, `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-3.1-flash-lite`, `gemini-4-hydrogen`, `gemini-helium`. `gemini-4-carbon` and `gemini-4-neon` are "Not available" on Free tier and are blocked.
- Key: `GEMINI_API_KEY` (https://aistudio.google.com/apikey), model: `GEMINI_MODEL`.

### GroqCloud — VERIFIED $0 Free Plan
- Official Free-plan limits: https://console.groq.com/docs/rate-limits?plan=free ; billing/plans: https://console.groq.com/settings/billing/plans
- Verified Free Plan models (10 RPM / 100 RPD; 8K TPM / 200K TPD except safeguard 3 RPM / 2K TPM): `qwen/qwen3.8-27b`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `openai/gpt-oss-safeguard-20b`.
- Key: `GROQ_API_KEY` (https://console.groq.com/keys), model: `GROQ_MODEL`. Developer Plan requires a payment method and is not used.

### OpenRouter — VERIFIED $0 `:free` models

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
- Observability (`src/lib/ai/observability.ts`) records cost/tokens/latency/fallback/attempts without PII; estimated cost for verified `$0` models is `$0`.

## Adapters present but DISABLED by default (no durable $0 API tier)

- **Cerebras** (`src/lib/ai/providers/cerebras.ts`): official docs https://inference-docs.cerebras.ai/support/rate-limits.md specify only a `$5` Free Trial expiring after 30 days and requiring a verified payment method — not a durable $0 tier. Disabled unless `CEREBRAS_ENABLED=true`, `AI_ALLOW_PAID_MODELS=true`, `AI_FREE_ONLY=false`.
- **Mistral La Plateforme** (`src/lib/ai/providers/mistral.ts`): official docs https://docs.mistral.ai/admin/billing-usage/usage-limits.md and https://docs.mistral.ai/inference/pricing/ state Free mode has no API access (HTTP 402 code 2314 without billing activation) and generalist models are pay-as-you-go. The "free API tier" at https://docs.mistral.ai/deployment/ai-studio/tier applies to AI Studio deployment, not La Plateforme general API. Disabled unless `MISTRAL_ENABLED=true`, `AI_ALLOW_PAID_MODELS=true`, `AI_FREE_ONLY=false`.
- Both adapters are mocked in `tests/multi-provider-router.test.ts` for correctness, but are never selected under the default strict $0 policy.

## Router resilience (verified with mocked tests)

- Per-task tier routing (fast/balanced/reasoning), configurable provider order and per-provider model env vars.
- Automatic cross-provider and cross-model fallback chains; bounded exponential backoff for transient 500/timeout/network/malformed responses; 429 quota exhaustion moves directly to the next candidate without repeated retries.
- Per-provider/model circuit breaker (`src/lib/ai/health.ts`) + health/usage metrics exposed on `/api/admin/ai-quality`.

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
