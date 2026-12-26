# Production Release Report — SH!T

## 1. Final production URL
- https://shit-app-seven.vercel.app/ (production alias, verified responding 200)

## 2. GitHub repository and deployed commit
- Repository: https://github.com/hrishabhraj710/shit-app.git (`origin`, `main`)
- Deployed commits pushed to `main`:
  - `1f23e22` — `Production release: multi-provider AI, adaptive learning and reliability`
  - `a16149d` — `Fix MCQ option label normalization for AI-generated questions` (production fix found during E2E verification)
  - `36857dd` — `Add production release report`
  - `f0d5279` — `Fix Firebase auth error handling and redact diagnostics`
  - `fce512b` — `Preserve localized Firebase auth errors in login UI`
- Latest local/remote HEAD at report time: `fce512b`

## 3. Vercel deployment identifier
- Vercel project: `hrishabh7/shit-app` (existing linked project `prj_G7nFadGELxxJLnwciNHJAQOCBfL6`)
- Latest production deployment (Ready, Current): `shit-mzj67xmij-hrishabh7.vercel.app`
  - Deployment ID (inspect): `dpl_rcFiX8PpxrJEwprQ31oZiZ746Wpn`
  - URL: https://shit-mzj67xmij-hrishabh7.vercel.app
- Previous production deployment during this release: `shit-7ajmoo8sv-hrishabh7.vercel.app` (Ready)

## 4. Deployment timestamp
- Release verification/deploy window: 2026-12-26 (UTC). Latest production deployment completed ~2026-12-26T03:41:09Z (Vercel build logs). Report generated: 2026-12-26T09:33:56+05:30.

## 5. AI providers verified through real inference
| Provider | Real inference evidence | Status |
|---|---|---|
| Google Gemini | **Production verified**: `/api/integration-status` showed `configured=true`, `connected=true`, `model=gemini-3.5-flash-lite`, real latency response. Production practice session returned AI-generated MCQs (`generation_source:"ai"`) after MCQ fix. **Locally verified (real API)**: Gemini JSON probe succeeded; question generation and answer evaluation succeeded via `gemini/gemini-3.5-flash-lite`. | Verified (free tier, working model) |
| Groq | **Locally verified (real API)**: Groq JSON probe succeeded with `qwen/qwen3.8-27b`. Real router task calls succeeded. Production env has Groq key/model configured (names confirmed). | Verified real inference locally; configured in production |
| OpenRouter | **Locally verified (catalog/check)**: `npm run verify:free-models` passed for configured $0 models. **Live inference**: earlier benchmark/evals were `quota_blocked` (429) on existing key/day; not claimed as passing live inference. | Configured; live free inference quota-blocked (429) |
| Cerebras | Adapter implemented, disabled by default. Official docs indicate no durable $0 API tier (trial/payment-method constraints). | Not enabled / not production-verified |
| Mistral | Adapter implemented, disabled by default. Official docs indicate La Plateforme free mode has no API access for generalist use / pay-as-you-go. | Not enabled / not production-verified |

## 6. Active model configuration
- Strict zero-cost policy (kept): `AI_FREE_ONLY=true`, `AI_ALLOW_PAID_MODELS=false`, `AI_DISABLE_EXTERNAL_CALLS=false`, `AI_FORCE_DETERMINISTIC=false`.
- Provider order: `gemini,groq,openrouter`.
- Active default provider/model (production integration status): `gemini / gemini-3.5-flash-lite`.
- Gemini configured model: `gemini-3.5-flash-lite` (lowest-latency free Gemini model verified by real inference in this workspace). Other allowlisted free Gemini IDs remain configurable (`gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-3.1-flash-lite`, `gemini-4-hydrogen`, `gemini-helium`) but were not all live-verified in this run (timeouts/503 observed for some).
- Groq configured model: `qwen/qwen3.8-27b` (free plan). Fast option available: `openai/gpt-oss-20b`.
- OpenRouter configured (free): `liquid/lfm-3-1.7b:free` default/fallbacks as configured; catalog-verified $0.
- Cerebras/Mistral remain disabled by default.

## 7. Fallback verification
- **Locally verified (real router, safe controlled failure):** with Gemini forced unavailable (invalid key in test process only), router fell back to `groq/qwen/qwen3.8-27b` with `fallbackUsed:true` and successful JSON response.
- **Mocked/automated tests:** `tests/multi-provider-router.test.ts` covers Gemini/Groq/OpenRouter adapter success, 429/401/403/500/timeout/malformed handling, fallback chains, backoff retry, circuit breaker, no indefinite 429 retry on same candidate, JSON validation, paid rejection, missing keys, deterministic zero-external-call mode.
- **Production:** Gemini real inference observed. Forced Gemini failure was NOT executed in production (unsafe). Groq fallback path is configured and locally verified.

## 8. Free-only policy verification
- Production `/api/integration-status` reports zero-cost mode: `freeOnly=true`, `paidModelsAllowed=false`, `defaultProvider=gemini`.
- Vercel Production/Preview envs contain `AI_FREE_ONLY`, `AI_ALLOW_PAID_MODELS`, `AI_DISABLE_EXTERNAL_CALLS`, `AI_FORCE_DETERMINISTIC`, `AI_PROVIDER_ORDER` (values set; secrets not printed).
- Router/model-config blocks unknown/paid models and keeps Cerebras/Mistral disabled by default.
- No paid model/provider was invoked during verification; OpenRouter live quota block was not bypassed with paid fallback.

## 9. Test results
Local checks (passed):
- `npm run lint` — PASS (0 errors, 33 warnings; pre-existing warnings)
- `npx tsc --noEmit` — PASS
- `npm run test` — PASS (4 files, 31 tests)
- `npm run eval` (`AI_DISABLE_EXTERNAL_CALLS=true AI_FORCE_DETERMINISTIC=true`) — PASS (score 100, critical failures 0; LLM judge marked not measured/not passing when external AI disabled)
- `npm run build --webpack` — PASS
- `npm run test:e2e` — PASS (6/6 Playwright: desktop+mobile smoke)

## 10. E2E results
### Local automated E2E
- Playwright: 6/6 passed (desktop + mobile smoke).

### Production API E2E (https://shit-app-seven.vercel.app/)
- Homepage/login/dashboard routes: HTTP 200.
- Demo signup: PASS (`/api/auth/signup` mode=demo).
- Real email/password signup and login: **BLOCKED by external Firebase project configuration**. Firebase Authentication (Identity Toolkit) is not enabled for project `shit-app-dcf1b`: all Identity Toolkit endpoints (`accounts:signUp`, `accounts:signInWithPassword`, `accounts:lookup`) return `CONFIGURATION_NOT_FOUND`, and the Firebase JS SDK returns `auth/configuration-not-found`. Vercel Firebase public env matches local exactly (not an env mismatch). After commits `f0d5279` / `fce512b`, production returns a safe 503 with an actionable message instead of the generic error. Google OAuth shows the same `auth/configuration-not-found` error until Firebase Console enables Authentication and providers.
- Resume upload (PDF): PASS (`/api/upload`, `analysis_source:"ai"`, project extracted).
- Practice session creation: PASS (`/api/practice/session`, adaptive, questions generated).
- Question generation: PASS; production sample included AI-generated MCQs (`generation_source:"ai"`) and also deterministic fallbacks for some questions (expected under fallback policy).
- Answer evaluation: PASS (`/api/practice/submit` returned score/verdict/evaluation, next question, session stats).
- Mastery: PASS (`/api/mastery` returned profile with project/topic mastery after submissions).
- History: PASS endpoint response (`/api/history` 200) with `{items,next_cursor,total}` schema.
- Persistence: PASS (same cookie, fresh requests could read `/api/auth/me` and `/api/projects` after upload).
- Auth isolation: PASS (different demo user could not access first user’s project; session creation for other user’s project returned error "Project not found").

## 11. Security audit findings
- `.env.local` is gitignored and not tracked; no provided secrets committed. Secret scan for provided key patterns returned no matches.
- Server-only secrets (Gemini/Groq/OpenRouter/Firebase admin/Blob/Auth/admin tokens) are not exposed via `NEXT_PUBLIC_` naming.
- Admin endpoint protection: unauthenticated/invalid token requests to `/api/admin/ai-quality` returned 403.
- Authorized admin access: **not fully production-verified** because admin token value is stored only as Vercel secret and was not retrieved/printed.
- Provider errors sanitized/redacted in router/observability paths; structured error handling present.
- CORS/rate limiting/security headers/validation exist in codebase (pre-existing + preserved); no destructive security changes made.
- Dependency audit/fixes: not fully remediated in this run (no breaking upgrades attempted). Existing vulnerabilities, if any, remain a follow-up.

## 12. Performance measurements
- Production integration-status latency sample: Gemini connection latency ~578-689ms (single real check).
- Production AI question/evaluation observed via real API flow (functional latency acceptable for free tier; not benchmarked as load test).
- Next.js production build: PASS. Build completed on Vercel (latest deployment logs show Ready). No Lighthouse score claimed (not measured in this environment).

## 13. Persistence verification
- Production verified: uploaded project persisted and was readable in subsequent request (`/api/projects` returned uploaded project for same demo session).
- Mastery/history updated after answer submission and readable via API.
- Vercel Blob configured/connected per integration status.
- Cross-user isolation check passed (other demo user could not start session on first user’s project).

## 14. Outstanding issues
- **Production blocker (requires Firebase Console action):** Firebase Authentication is not enabled for project `shit-app-dcf1b` (`CONFIGURATION_NOT_FOUND` / `auth/configuration-not-found` on every Identity Toolkit call and on Google popup). Required actions in Firebase Console: (1) Build → Authentication → Get started; (2) Sign-in method → enable Email/Password and Google (with support email); (3) Settings → Authorized domains → add `shit-app-seven.vercel.app`; (4) Google Cloud console → verify Identity Toolkit API is enabled and Web API key restrictions allow `identitytoolkit.googleapis.com` and the production referrer. No app/Vercel env correction can substitute for this. Code-side safe error handling was deployed (`f0d5279`, `fce512b`), but real email/password and Google auth remain unverified until this is enabled.
- OpenRouter free-tier live inference is quota-blocked (429) on current key/day.
- Some Gemini free models (3.6/3.8/3.1-flash-lite/4-hydrogen/helium) timed out or were unavailable during live checks; default set to verified `gemini-3.5-flash-lite`.
- Authorized admin dashboard positive auth not production-verified (token secret not available locally; endpoint correctly denies unauthorized).
- Local untracked `.github/workflows/ci.yml` was not pushed/committed because prior GitHub OAuth lacked `workflow` scope; attempting to push workflow changes may fail without scope.

## 15. Known limitations
- Free-tier providers have rate/availability variability; router falls back and deterministic fallback may be used.
- Deterministic eval (100) does not prove live LLM quality.
- Production E2E was API-level (and page reachability checks), not full browser automation against production.
- Integration-status observability currently aggregates historical counters; historical OpenRouter paid/blocked counters may include pre-policy/legacy entries.

## 16. Environment variable checklist
### Required/expected in Vercel (Production; Preview also set for key AI/policy vars)
- `GEMINI_API_KEY` (secret) — set
- `GEMINI_MODEL=gemini-3.5-flash-lite` — set
- `GROQ_API_KEY` (secret) — set
- `GROQ_MODEL=qwen/qwen3.8-27b` — set
- `AI_FREE_ONLY=true` — set
- `AI_ALLOW_PAID_MODELS=false` — set
- `AI_DISABLE_EXTERNAL_CALLS=false` — set
- `AI_FORCE_DETERMINISTIC=false` — set
- `AI_PROVIDER_ORDER=gemini,groq,openrouter` — set
- `OPENROUTER_API_KEY` — existing/preserved
- `OPENROUTER_MODEL` — existing/preserved
- Firebase public config (`NEXT_PUBLIC_FIREBASE_*`) — existing/preserved
- Blob (`BLOB_*`) — existing/preserved
- `AUTH_SECRET` — existing/preserved
- `AI_DASHBOARD_TOKEN` — existing/preserved
- `NEXT_PUBLIC_APP_URL` — existing/preserved

### Optional
- `GROQ_MODEL_FAST=openai/gpt-oss-20b`
- `GROQ_MODEL_REASONING=qwen/qwen3.8-27b`
- `GEMINI_MODEL_FAST/BALANCED/REASONING` (only verified-free IDs)
- `AI_MODEL_<TASK>` / `AI_MODEL_<TASK>_FALLBACKS` (verified-free only)

### Must remain unset/disabled for $0 policy
- `CEREBRAS_ENABLED` / `MISTRAL_ENABLED` (unless explicitly approved paid mode)
- any paid model override

## 17. Final production readiness status
- **Status: Production deployed with safe auth error handling; real Firebase Authentication is blocked by external Firebase project configuration.**
- Production deployment is Ready on existing Vercel project (`shit-mzj67xmij-hrishabh7.vercel.app`, `dpl_rcFiX8PpxrJEwprQ31oZiZ746Wpn`) and aliased to https://shit-app-seven.vercel.app/.
- Verified working in production: app load, demo auth/session cookie attributes/logout, resume upload/analysis, AI question generation (Gemini), answer evaluation, session progression, mastery/history endpoints, persistence, user isolation, zero-cost policy flags, admin unauthorized blocking, safe localized Firebase auth error messages.
- Blocked externally: real Firebase email/password and Google authentication (Firebase Auth not enabled for `shit-app-dcf1b`, `CONFIGURATION_NOT_FOUND` / `auth/configuration-not-found`), authorized admin positive access (secret token not available locally), forced Gemini->Groq fallback in production (unsafe to force by mutating prod secrets), OpenRouter live inference (quota-blocked 429).
- No secrets were committed or printed. No force-push/destructive operations performed.
