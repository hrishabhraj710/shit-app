# Zero-Cost Operations (Default)

This project is configured to avoid unexpected API or infrastructure charges by default.

## Policy (enforced in code)

- **OpenRouter is the primary AI gateway** (`src/lib/ai/router.ts`, `src/lib/ai/model-config.ts`).
- **One API key** is used for all OpenRouter models: `OPENROUTER_API_KEY`.
- **Free-only default**: `AI_FREE_ONLY=true` by default. Only OpenRouter model IDs ending with `:free` are allowed.
- **No silent paid fallback**: non-`:free` OpenRouter models and non-OpenRouter providers are blocked unless explicitly authorized.
- **Paid models disabled unless explicitly authorized**: requires BOTH `AI_ALLOW_PAID_MODELS=true` and `AI_FREE_ONLY=false`.
- **No automatic credit purchase / no paid API enablement**: the code contains no billing/credit-purchase calls; it only makes inference requests to configured endpoints.
- **Graceful unavailable behavior**: if no allowed free model is configured/available, AI features fall back to deterministic/local logic (question generation/evaluation/resume extraction/report/explanation) and router errors are explicit.
- **External AI calls can be fully disabled**: `AI_DISABLE_EXTERNAL_CALLS=true` forces deterministic-only behavior (zero external AI API calls).

## Task-specific routing (defaults)

All defaults are OpenRouter `:free` models (verify current availability in OpenRouter before production use):

| Task | Env override | Default |
|---|---|---|
| Resume extraction | `AI_MODEL_RESUME_EXTRACTION` | `liquid/lfm-3-1.7b:free` |
| Question generation (general) | `AI_MODEL_QUESTION_GENERATION` | `google/gemma-4-31b-it:free` |
| Question generation (MCQ) | `AI_MODEL_QUESTION_GENERATION_MCQ` | `liquid/lfm-3-1.7b:free` |
| Question generation (open-ended) | `AI_MODEL_QUESTION_GENERATION_OPEN_ENDED` | `google/gemma-4-31b-it:free` |
| Question generation (numerical) | `AI_MODEL_QUESTION_GENERATION_NUMERICAL` | `z-ai/glm-5.3:free` |
| Question generation (analytical) | `AI_MODEL_QUESTION_GENERATION_ANALYTICAL` | `z-ai/glm-5.3:free` |
| Answer evaluation | `AI_MODEL_ANSWER_EVALUATION` | `z-ai/glm-5.3:free` |
| Follow-up generation | `AI_MODEL_FOLLOW_UP_GENERATION` | `google/gemma-4-31b-it:free` |
| Difficulty classification | `AI_MODEL_DIFFICULTY_CLASSIFICATION` | `liquid/lfm-3-1.7b:free` |
| Weakness detection | `AI_MODEL_WEAKNESS_DETECTION` | `google/gemma-4-31b-it:free` |
| Mock interview evaluation/report | `AI_MODEL_MOCK_INTERVIEW_EVALUATION` | `z-ai/glm-5.3:free` |
| AI quality judging | `AI_MODEL_AI_QUALITY_JUDGING` | `z-ai/glm-5.3:free` |
| Explanation enrichment | `AI_MODEL_EXPLANATION_ENRICHMENT` | `liquid/lfm-3-1.7b:free` |

Fallback chains:
- `AI_MODEL_FALLBACK` (default `google/gemma-4-26b-a4b-it:free`)
- `AI_MODEL_FALLBACK_REASONING` (default `google/gemma-4-31b-it:free`)
- Per-task: `AI_MODEL_<TASK>_FALLBACKS=provider/model,provider/model`

## Cost / usage tracking

- Per-request logs (`src/lib/ai/observability.ts`): task, provider/model, request ID, latency, success, retry/fallback, validation, token usage (when provider returns it), estimated cost USD, pricing tier.
- `pricingTier` is `free` for OpenRouter `:free` models; paid/unknown otherwise.
- Estimated cost is **$0** for OpenRouter `:free` models. Non-zero estimates are only computed when `AI_COST_INPUT_PER_1K_USD` / `AI_COST_OUTPUT_PER_1K_USD` are explicitly set.
- Admin dashboard: `/admin/ai-quality` (protected by `ADMIN_EMAILS` session or `AI_DASHBOARD_TOKEN`).

## External dependencies and pricing (must review before enabling)

| Dependency | Used for | Default in this app | Pricing notes / action |
|---|---|---|---|
| OpenRouter API | LLM inference (question generation/evaluation/report/extraction) | Enabled only when `OPENROUTER_API_KEY` is set; free-only model policy enforced | Use only models with `:free` suffix for $0 inference. Verify model is still free in OpenRouter before use. Do not buy credits / enable auto top-up. |
| Vercel Blob | Durable workspace JSON + AI observability logs | Used only when `BLOB_READ_WRITE_TOKEN`/Vercel Blob is configured | Free/Hobby quotas apply (storage/bandwidth/ops). Keep data small (workspace JSON + capped logs). Monitor Vercel dashboard usage. |
| Firebase Auth (Identity Toolkit) | User auth (email/password/Google token verification) | Used when Firebase web config is present | Firebase Spark plan free-tier quotas apply. No Firebase paid products enabled by code. |
| Firestore (optional/admin) | Legacy/admin Firestore access/import path | Only if service account configured | Spark free-tier quotas apply; avoid large reads/writes. Not required for local file mode. |
| Vercel Hosting | App hosting/serverless runtime | Deployment target | Hobby/free limits apply (bandwidth/function/runtime). Monitor usage; avoid background jobs that exceed limits. |

## Free-tier verification checklist

- OpenRouter: confirm selected models show $0/free pricing; confirm no credits auto-purchase; confirm key has no paid spend limit surprises.
- Vercel: confirm Hobby plan; check Blob storage/operations/bandwidth; check function invocations/duration.
- Firebase: confirm Spark plan; check Auth MAU/usage and Firestore reads/writes/storage if enabled.
- Repo: keep `AI_FREE_ONLY=true`, `AI_ALLOW_PAID_MODELS=false`; do not set paid cost envs unless approved.

## Evals without paid APIs

- Deterministic/local evaluation paths exist for MCQ/numeric/structured scoring and deterministic question/report fallbacks.
- To avoid external AI calls during evals, run with `AI_DISABLE_EXTERNAL_CALLS=true` (or `AI_FORCE_DETERMINISTIC=true`).
- Model benchmark script (`npm run eval:models`) makes live model calls by design; run it only against allowed free OpenRouter models.
