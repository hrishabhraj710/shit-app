# SH!T 2.0 Release Report

## Final status
- **Code status:** local implementation completed/passing gates; commit/push/deploy attempted only as documented below.
- **Production-safe posture:** GitHub ingestion is additive and **disabled unless server env vars are configured**. No secrets/tokens committed.

## Features completed (additive)
- SH!T 2.0 adaptive engine preserved (blueprint/MCQ-first/validator/one-remediation/XP-streaks-mastery/history/reporting).
- Read-only GitHub ingestion foundation:
  - OAuth connect/callback/disconnect with CSRF state cookie.
  - Server-side token exchange; access token encrypted at rest (AES-256-GCM); never exposed to client.
  - Repo list, ingestion job/status/cancel, snapshot import APIs.
  - Bounded scanner (skips binaries/env/secrets/lockfiles/node_modules/vendor/build/dist/.git/large files; size/file limits; evidence excerpts + repo/branch/SHA/path traceability).
  - Dashboard UI for connect/select/analyze/import (read-only messaging).
  - Snapshot import creates repo-backed practice project + evidence-backed concept map.
- Repo-grounded question context: project brief includes GitHub source + scanned evidence excerpts; generated questions carry additive repo/SHA/evidence-id metadata when matched.
- Resume intelligence includes GitHub evidence text for concept mapping.
- Dashboard performance: removed N+1 per-project session fetch by adding /api/sessions summary endpoint.

## GitHub security / permissions
- No GitHub tokens or API keys exposed to client/logs.
- Tokens encrypted at rest in workspace state.
- OAuth default scope is least-privilege `read:user` (no public_repo write scope). Public repo metadata/content ingestion is supported only when access is available; **private repo contents require GitHub App installation (Contents:Read, Metadata:Read)**. Classic OAuth cannot grant true read-only private contents scope.
- Missing credentials keep feature disabled safely (no fake connection/ingestion).

## Tests / gates (final local run)
- npm run lint: PASS (0 errors, 26 pre-existing warnings)
- npx tsc --noEmit: PASS
- npm run test: PASS (8 files, 76 tests)
- npm run eval (deterministic): PASS 100%, no regressions
- npm run eval:mock: PASS 100%, no regressions
- npm run eval:live: PASS 97.44% overall, no critical failures; LLM judge unavailable due provider rate-limit/circuit (availability informational)
- npm run test:e2e: PASS (8/8, desktop+mobile)
- npm run build --webpack: PASS
- Added tests: tests/github-ingestion.test.ts, tests/github-grounding.test.ts

## Performance (same harness, prod build/start)
- Before (docs/shit2-performance-before.json): Home perf 67 / TBT 6042ms / LCP 1080ms; Dashboard perf 60 / TBT 5427ms / LCP 2979ms.
- After: Home perf 65 / TBT 7074ms / LCP 833ms; Dashboard perf 60 / TBT 4312ms / LCP 3116ms / CLS 0.
- Result: Dashboard TBT improved materially; LCP not materially improved (further render/font/chunk work still needed).

## Database / schema
- Additive only; WORKSPACE_VERSION remains 2.
- Optional WorkspaceState fields: githubConnection, githubSnapshots, githubJobs.
- Optional UploadJob fields: source, github_snapshot_id.
- No destructive migrations/resets.

## Manual GitHub setup required (for real ingestion)
- GITHUB_CLIENT_ID
- GITHUB_CLIENT_SECRET
- GITHUB_REDIRECT_URI=https://shit-app-seven.vercel.app/api/github/callback (and local callback)
- GITHUB_TOKEN_ENCRYPTION_KEY (long random secret)
- Optional: GITHUB_APP_SLUG, GITHUB_OAUTH_SCOPES (only with explicit approval)
- Preferred private-repo path: GitHub App installation with Contents:Read + Metadata:Read.

## Blocked / limitations
- Real GitHub OAuth/ingestion not production-verified (no credentials provided; no fake creds).
- Full resume+GitHub cross-validation UI/classification workflow and full repo-grounded evaluator evidence payload need further productization.
- .github/workflows/ci.yml is untracked locally and was not pushed (current token may lack workflow scope).
- Generated eval report JSON files under src/lib/evals/reports/* were not committed.
- Dashboard LCP still above target.

## Confirmation
- No paid services/models/billing/infra activated.
- No .env secrets, tokens, or private repo contents committed.
