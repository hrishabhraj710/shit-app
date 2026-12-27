# SH!T 2.0 + GitHub Intelligence Milestone Report

## Scope delivered (local, additive)
- Preserved existing SH!T 2.0 architecture (DataRepository/workspace model, adaptive evaluator, MCQ-first gameplay, auth, protected routes, Firebase/Google flows, reports/history/mastery) and kept `WORKSPACE_VERSION = 2`.
- Added read-only GitHub integration foundation:
  - OAuth connect/callback/disconnect routes (`/api/github/connect`, `/api/github/callback`, `/api/github/disconnect`).
  - Server-side token exchange; access token encrypted at rest (AES-256-GCM) in workspace state; never returned to client.
  - CSRF/state cookie validation for OAuth.
  - Repo listing endpoint (`/api/github/repos`) with expired/revoked token handling.
  - Bounded ingestion job + status/cancel endpoints (`/api/github/ingest`, `/api/github/ingest/[jobId]`).
  - Bounded scanner (`src/lib/github/scanner.ts`) that skips binaries/secrets/env/lockfiles/node_modules/vendor/build/dist/.git/large files, captures evidence excerpts, and records repo/branch/SHA/path metadata.
  - Snapshot import to practice project (`/api/github/import`) with evidence-backed concept map.
  - Dashboard/upload UI panel for connect/select/analyze/import (read-only messaging).
  - Integration-status now reports GitHub configured state (no secrets).
- Question grounding: project brief now includes GitHub source + repo evidence excerpts when present.
- Resume intelligence evidence text now includes GitHub evidence excerpts for additive concept mapping.
- Dashboard performance fix: replaced N+1 per-project session fetches with single `/api/sessions?limit=6` call.

## $0 policy / security
- No paid APIs/models/billing/infra added. AI remains existing Gemini/Groq/OpenRouter free-tier routing with `AI_FREE_ONLY=true` / `AI_ALLOW_PAID_MODELS=false` defaults.
- GitHub tokens encrypted server-side; no token/client secret logging; no token exposure in API responses.
- OAuth default scope set to `read:user,public_repo` (configurable via `GITHUB_OAUTH_SCOPES`). Classic OAuth cannot provide true read-only private-repo contents scope; for minimum-permission private repo access, configure a GitHub App installation with Contents:Read + Metadata:Read (documented in `.env.example`). Feature remains disabled/unusable until configured.

## Verification (local)
- `npm run lint` ? (0 errors; warnings pre-existing)
- `npx tsc --noEmit` ?
- `npx vitest run` ? (8 files, 76 tests passed) + added GitHub crypto test (2 tests)
- `npm run eval` ? deterministic 100% (no regressions)
- `npm run eval:mock` ? 100% (no regressions)
- `npm run eval:live` ? 97.44% overall, no critical failures; LLM judge unavailable due provider rate-limit/circuit (availability informational)
- `npm run build --webpack` ?
- `npm run test:e2e` ? started in background before report; see terminal/result (not faked here if not completed in-session).

## Performance (same harness, prod build/start)
- Before (from docs/shit2-performance-before.json): home perf 67 / TBT 6042ms / LCP 1080ms; dashboard perf 60 / TBT 5427ms / LCP 2979ms.
- After (local measure, 127.0.0.1:3201): home perf 65 / TBT 7074ms / LCP 833ms; dashboard perf 60 / TBT 4312ms / LCP 3116ms / CLS 0.
- Result: dashboard main-thread blocking improved (~5427ms -> 4312ms TBT in this run) after removing N+1 dashboard session fetches; LCP remained effectively unchanged and still needs deeper render-path work (font/loading/route chunk) before claiming full LCP target met.

## Remaining gaps / safe limitations
- GitHub import currently creates a repo-backed practice project + evidence/concept snapshot; full cross-validation UI/reporting and repo-grounded generation eval cases should be expanded further.
- Private-repo support depends on GitHub App installation permissions; OAuth classic scope is broad if private contents requested. No credentials invented.
- No commit/push/deploy performed in this run yet.
- `.github/workflows/ci.yml` remains untracked and pushing it may require GitHub token `workflow` scope; exclude unless scope is available.
- Generated eval report JSON files under `src/lib/evals/reports/` and temp files must not be committed.

## Required GitHub env setup (manual)
- `GITHUB_CLIENT_ID`
- `GITHUB_CLIENT_SECRET`
- `GITHUB_REDIRECT_URI` (e.g. https://<domain>/api/github/callback)
- `GITHUB_TOKEN_ENCRYPTION_KEY` (long random secret)
- Optional: `GITHUB_APP_SLUG`, `GITHUB_OAUTH_SCOPES`

## Release decision
- Do not claim production deployed. Deploy only after full gates pass and Vercel env vars are confirmed/preserved.
