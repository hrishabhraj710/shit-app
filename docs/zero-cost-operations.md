# Zero-Cost Operations (Default)

This project is configured to avoid unexpected API or infrastructure charges by default.

## Policy (enforced in code)

- **Centralized multi-provider router** (`src/lib/ai/router.ts`, `src/lib/ai/model-config.ts`, `src/lib/ai/providers/`).
- **Verified $0 providers enabled when their key is configured**: Google Gemini Free tier (`GEMINI_API_KEY`), Groq Free Plan (`GROQ_API_KEY`), OpenRouter `:free` (`OPENROUTER_API_KEY`). Default order: `gemini → groq → openrouter` (auto-skips providers without a key).
- **Free-only default**: `AI_FREE_ONLY=true`, `AI_ALLOW_PAID_MODELS=false`. Only allowlisted Gemini/Groq free model IDs and OpenRouter `:free` models are allowed.
- **Disabled by default (no durable $0 tier)**: Cerebras (expiring $5 trial requiring payment method) and Mistral La Plateforme (pay-as-you-go). Adapters exist for completeness but are never selected unless `CEREBRAS_ENABLED`/`MISTRAL_ENABLED=true`, `AI_ALLOW_PAID_MODELS=true`, and `AI_FREE_ONLY=false`.
- **No silent paid fallback**: paid/unknown-cost models and env overrides pointing to them are blocked by `isModelAllowed()`; the router never upgrades to a paid provider.
- **No automatic credit purchase / no paid API enablement**: the code contains no billing/credit-purchase calls; it only makes inference requests to configured endpoints.
- **Graceful unavailable behavior**: if no allowed free model is available, AI features fall back to deterministic/local logic (question generation/evaluation/resume extraction/report/explanation) and router errors are explicit. Deterministic fallback usage is logged separately.
- **External AI calls can be fully disabled**: `AI_DISABLE_EXTERNAL_CALLS=true` or `AI_FORCE_DETERMINISTIC=true` forces deterministic-only behavior (zero external AI API calls).

## Provider/model defaults (verified 2026-12-25)

| Provider | Key env | Model env | Fast | Balanced | Reasoning | Docs |
|---|---|---|---|---|---|---|
| Google Gemini | `GEMINI_API_KEY` | `GEMINI_MODEL` | `gemini-3.5-flash-lite` | `gemini-3.6-flash` | `gemini-3.8-flash` | https://ai.google.dev/gemini-api/docs/pricing |
| GroqCloud | `GROQ_API_KEY` | `GROQ_MODEL` | `openai/gpt-oss-20b` | `qwen/qwen3.8-27b` | `qwen/qwen3.8-27b` | https://console.groq.com/docs/rate-limits?plan=free |
| OpenRouter | `OPENROUTER_API_KEY` | `OPENROUTER_MODEL` | `liquid/lfm-3-1.7b:free` | `google/gemma-4-31b-it:free` | `z-ai/glm-5.3:free` | https://openrouter.ai/models?max_price=0 |

Per-tier overrides: `<PROVIDER>_MODEL_FAST`, `<PROVIDER>_MODEL_BALANCED`, `<PROVIDER>_MODEL_REASONING`; provider priority: `AI_PROVIDER_ORDER`; per-task: `AI_MODEL_<TASK>=provider::model`; fallbacks: `AI_MODEL_<TASK>_FALLBACKS` / `AI_MODEL_FALLBACKS`.

Task quality tiers:
- Fast: resume extraction, MCQ generation, difficulty classification, explanation enrichment.
- Balanced: general/open-ended question generation, follow-up generation, weakness detection, generic.
- Reasoning: numerical/analytical generation, answer evaluation, mock report evaluation, AI quality judging.

## Resilience

- Bounded exponential backoff for transient 500/timeout/network/malformed responses (`AI_BACKOFF_BASE_MS`).
- 429 quota exhaustion moves directly to the next candidate (no repeated hammering of exhausted quotas).
- 401/403 auth/forbidden moves directly to the next provider.
- Per-provider/model circuit breaker (`AI_CIRCUIT_FAILURE_THRESHOLD`, `AI_CIRCUIT_COOLDOWN_MS`) and health tracking (`src/lib/ai/health.ts`).

## Cost / usage tracking

- Per-request logs (`src/lib/ai/observability.ts`): task, provider/model, request ID, latency, success, retry/fallback, validation, status category, circuit state, token usage (when provider returns it), estimated cost USD, pricing tier, blocked-paid flag, deterministic-fallback flag.
- `pricingTier` is `free` for verified $0 models; paid/unknown otherwise.
- Estimated cost is **$0** for verified `$0` models. Non-zero estimates are only computed when `AI_COST_INPUT_PER_1K_USD` / `AI_COST_OUTPUT_PER_1K_USD` are explicitly set.
- Admin dashboard: `/admin/ai-quality` (protected by `ADMIN_EMAILS` session or `AI_DASHBOARD_TOKEN`) shows provider availability, active provider/model, per-provider requests/successes/failures/429s/timeouts/fallbacks/avg latency/tokens/cost, circuit state, blocked paid requests, and deterministic fallback uses. No API keys or resume content are exposed.

## External dependencies and pricing (must review before enabling)

| Dependency | Used for | Default in this app | Pricing notes / action |
|---|---|---|---|
| Gemini API | LLM inference | Enabled only when `GEMINI_API_KEY` set; allowlisted Free-tier models | Verify current Free tier in official pricing docs; no paid model IDs in allowlist. |
| GroqCloud | LLM inference | Enabled only when `GROQ_API_KEY` set; Free Plan models | Free Plan limits (10 RPM/100 RPD); Developer Plan requires payment method and is not used. |
| OpenRouter API | LLM inference | Enabled only when `OPENROUTER_API_KEY` set; `:free` model policy | Use only catalog-verified `$0` `:free` models. Do not buy credits / enable auto top-up. |
| Cerebras / Mistral | Adapters only | Disabled by default | No durable $0 API tier; never enabled under default policy. |
| Vercel Blob | Durable workspace JSON + AI observability logs | Used only when `BLOB_READ_WRITE_TOKEN`/Vercel Blob is configured | Free/Hobby quotas apply (storage/bandwidth/ops). Keep data small (workspace JSON + capped logs). |
| Firebase Auth (Identity Toolkit) | User auth (email/password/Google token verification) | Used when Firebase web config is present | Firebase Spark plan free-tier quotas apply. No Firebase paid products enabled by code. |
| Firestore (optional/admin) | Legacy/admin Firestore access/import path | Only if service account configured | Spark free-tier quotas apply; not required for local file mode. |
| Vercel Hosting | App hosting/serverless runtime | Deployment target | Hobby/free limits apply; monitor usage. |

## Free-tier verification checklist

- Verify every configured provider key belongs to a $0 Free tier/plan and that configured model IDs are still listed as free in official docs/catalogs.
- Vercel: confirm Hobby plan; check Blob storage/operations/bandwidth; check function invocations/duration.
- Firebase: confirm Spark plan; check Auth MAU/usage and Firestore usage if enabled.
- Repo: keep `AI_FREE_ONLY=true`, `AI_ALLOW_PAID_MODELS=false`, `AI_DISABLE_EXTERNAL_CALLS=false`, `AI_FORCE_DETERMINISTIC=false`; do not set paid cost envs unless approved.

## Evals without paid APIs

- Deterministic/local evaluation paths exist for MCQ/numeric/structured scoring and deterministic question/report fallbacks.
- To avoid external AI calls during evals, run with `AI_DISABLE_EXTERNAL_CALLS=true` (or `AI_FORCE_DETERMINISTIC=true`).
- `npm run eval:providers` benchmarks identical golden-dataset cases per configured provider, keeps deterministic vs live LLM results separate, and marks quota-blocked providers `quota_blocked` with no score (never reported as benchmarked).
- `npm run eval:models` is a lightweight live smoke benchmark; run it only against allowed free models.
