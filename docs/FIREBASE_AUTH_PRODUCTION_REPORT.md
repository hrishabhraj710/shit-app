# Firebase Authentication — Production Repair Report

**Application:** SH!T
**Production URL:** https://shit-app-seven.vercel.app/
**Firebase project:** `shit-app-dcf1b`
**Vercel project:** `shit-app` (`prj_G7nFadGELxxJLnwciNHJAQOCBfL6`)
**Date:** 2026-12-26

## 1. Exact root cause
Firebase Authentication (Identity Toolkit) had **never been provisioned** for the existing Firebase project `shit-app-dcf1b`. The Identity Toolkit API was enabled and the Vercel/public Firebase config was correct, but `GET /admin/v2/projects/shit-app-dcf1b/config` returned `404` and every public Identity Toolkit call (`accounts:signUp`, `accounts:signInWithPassword`, `accounts:lookup`) returned `400 CONFIGURATION_NOT_FOUND`, surfaced by the Firebase JS SDK as `auth/configuration-not-found`. There were no authorized domains beyond the Firebase defaults and no sign-in providers enabled. This was an external Firebase project configuration gap, not an environment-variable mismatch or a code bug.

Two real application bugs were also found and fixed during verification:
1. `src/app/login/page.tsx` posted an extra `name` field with the Google OAuth `idToken` to `/api/auth/login`, whose strict Zod schema rejected it with `400 Invalid request body` — Google's popup succeeded and created a Firebase user, but no app session was created.
2. Protected pages (`/dashboard`, `/practice`, `/mastery`, `/history`, `/profile`, `/projects`) rendered an empty shell for logged-out visitors instead of redirecting to `/login` (all underlying API routes were already correctly returning `401`).

## 2. Firebase configuration changes performed
Authenticated the Firebase CLI interactively as the authorized project owner (`hrishabhraj710@gmail.com`) via standard browser OAuth (no deprecated CI token requested).

- Ran `firebase deploy --only auth --project shit-app-dcf1b` with a temporary auth-only config (no config file added to the repository):
  - enabled **Email/Password** (`signIn.email.enabled: true`, `passwordRequired: true`);
  - enabled **Google sign-in** with `oAuthBrandDisplayName: "SH!T"` and `supportEmail: hrishabhraj710@gmail.com`.
- Added `shit-app-seven.vercel.app` and `localhost` to `authorizedDomains` using `PATCH /admin/v2/projects/shit-app-dcf1b/config?updateMask=authorizedDomains`, preserving the existing `shit-app-dcf1b.firebaseapp.com` and `shit-app-dcf1b.web.app`.
- Verified configuration via the actual Identity Toolkit Admin API response; `subtype` is `IDENTITY_PLATFORM` (provisioned through the supported Firebase CLI provisioning API).

No new Firebase project was created; no unrelated Firebase services were modified.

## 3. Authentication provider status (verified via API and live flows)
| Item | Status |
|---|---|
| Firebase Authentication initialized | Verified (Admin config 200; was 404) |
| Identity Toolkit API enabled | Verified (`identitytoolkit.googleapis.com` in enabled services) |
| Email/Password provider | Verified enabled; real `accounts:signUp` and `accounts:signInWithPassword` returned 200 with real ID tokens |
| Google sign-in provider | Verified enabled; real Google OAuth popup completed, consent accepted, Firebase user `hrishabhraj710@gmail.com` (provider `google.com`) created in Identity Toolkit |
| Authorized domains | `shit-app-dcf1b.firebaseapp.com`, `shit-app-dcf1b.web.app`, `shit-app-seven.vercel.app`, `localhost` |
| OAuth branding / support email | Configured via supported CLI provisioning API (`SH!T`, `hrishabhraj710@gmail.com`); Google consent screen displayed and completed |
| Firebase billing plan | Spark (billing disabled before and after all operations) |

## 4. Vercel environment verification
All required and secret variables exist on the existing Vercel production project (verified via `vercel env ls --environment production` and `vercel env pull` without printing values): `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`, `NEXT_PUBLIC_APP_URL`, `AUTH_SECRET`, plus the existing Gemini/Groq/OpenRouter/Blob/Admin variables. No Vercel env values were overwritten or deleted. Firebase public config matched the local config; no env correction was needed. Private credentials remain server-side; no keys or tokens were printed or committed.

## 5. Application changes
- `src/app/login/page.tsx`: fixed Google OAuth payload (`{ mode: 'google', idToken }`), added safe `next` redirect handling.
- `src/components/ProtectedRouteGuard.tsx` (new): client-side guard checking `/api/auth/me` on protected routes and redirecting logged-out users to `/login?next=...`.
- `src/app/layout.tsx`: mounted `ProtectedRouteGuard`.
- `tests/auth-error-handling.test.ts`: added Google OAuth login session regression test.
- Earlier safe-error commits already deployed: `f0d5279`, `fce512b` (redacted diagnostics, friendly messages for `auth/configuration-not-found`, `auth/invalid-credential`, `auth/email-already-in-use`, etc.).

Authentication architecture preserved: Firebase Identity Toolkit REST verification + HMAC-signed `shit_session` cookie (`HttpOnly`, `Secure`, `SameSite=lax`), no auth bypass, no demo fallback for real credentials.

## 6. Production authentication test results (https://shit-app-seven.vercel.app/)
All tests below were executed against the live production application with synthetic accounts unless noted.

| Test | Result |
|---|---|
| Email signup (`POST /api/auth/signup`) | **PASS** — 200, `is_demo: false`, real Firebase `localId` matched app user ID |
| Firebase user creation | **PASS** — verified via `accounts:signInWithPassword` and Identity Toolkit Admin `accounts:batchGet` |
| Duplicate email signup | **PASS** — 409 `auth/email-already-in-use`, friendly message |
| Wrong password login | **PASS** — 401 `auth/invalid-credential`, "Invalid email or password." |
| Email login (`POST /api/auth/login`) | **PASS** — 200 with session cookie |
| Session creation / `/api/auth/me` | **PASS** — authenticated user returned; cookie `Max-Age=2592000; Secure; HttpOnly; SameSite=lax` |
| Browser signup → dashboard → reload persistence | **PASS** — stayed authenticated after full reload |
| Browser logout → cookie cleared → `/api/auth/me` | **PASS** — `authenticated: false`, no session cookies |
| Protected route enforcement | **PASS** — logged-out `/dashboard` redirects to `/login?next=%2Fdashboard`; protected APIs return 401 |
| Unauthorized API access | **PASS** — `/api/projects` 401; `/api/admin/ai-quality` 403 |
| Cross-user isolation | **PASS** — user B could not load user A's project (`Project not found`, no data leaked) |
| Google OAuth | **PASS (live)** — Firebase popup completed with authorized Google account; Google user created in Firebase Auth; redirected to `/dashboard`, `/api/auth/me` returned real Google user, reload persisted, Sign Out cleared session (section 10) |
| Friendly error messages (UI) | **PASS** — safe localized messages shown; no API keys, tokens, or stack traces |

## 7. Free-tier policy
- Firebase plan remained **Spark** with billing disabled (`billingEnabled: false`) before, during, and after provisioning.
- No Blaze upgrade, billing account, payment method, paid Google Cloud service, or paid infrastructure introduced.
- **Actual costs incurred: $0.00.**

## 8. Deployment and Git
- Production deployment: https://shit-app-seven.vercel.app/ (existing Vercel project `shit-app`, no new project; current deployment `dpl_C1Qb4noibpVmyPLRGbRrw8LjStaG`).
- Git commits: `f0d5279`, `fce512b`, `ce1712e` (prior safe-error/report commits), `051baec` (Google OAuth + protected route fix and this report).
- No force-push, no destructive operations, no secrets staged.

## 9. Verified vs not tested / remaining blockers
- **Locally verified:** lint (0 errors, 33 existing warnings), TypeScript, 61/61 unit tests, 6/6 Playwright E2E, production webpack build.
- **Production verified:** email signup, email login, Firebase user creation, session persistence across reload, logout, protected route redirect, unauthorized API rejection, cross-user isolation, cookie security attributes, friendly error handling, Google OAuth popup and session creation.
- **Not tested:** authorized `/api/admin/ai-quality` positive access (secret token not exposed locally, unauthorized/bad-token 403 verified); forced Gemini→Groq fallback in production (unsafe to mutate production secrets); OpenRouter live inference (existing key quota-blocked 429); SMS/phone/anonymous providers (not enabled).
- **Cleanup:** all 7 synthetic `@example.com` test accounts created during verification were deleted by explicit `localId` via Identity Toolkit Admin API; the real Google user account (`hrishabhraj710@gmail.com`) and all existing data were never deleted or modified.

## 10. Final production deployment & Git reference
- Production deployment (Ready, Current): `https://shit-o21ui08ek-hrishabh7.vercel.app` (deployment ID `dpl_C1Qb4noibpVmyPLRGbRrw8LjStaG`), aliased to https://shit-app-seven.vercel.app/.
- Auth repair commit pushed to `origin/main`: `051baec` — `Fix Google OAuth session payload and enforce protected route redirects` (parent `ce1712e`; prior safe-error commits `f0d5279`, `fce512b`).
- Google OAuth post-fix live result: popup consent completed for `hrishabhraj710@gmail.com`, redirected to `/dashboard`, `/api/auth/me` returned Firebase UID `oYhOJFFwNgUWNarkhY0HAfyBTto2` with `is_demo: false`; reload persisted; Sign Out cleared session (`authenticated: false`) and `/dashboard` redirected to `/login?next=%2Fdashboard`.
