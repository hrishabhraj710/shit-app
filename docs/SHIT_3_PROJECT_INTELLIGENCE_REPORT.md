# SH!T 3.1 — Project Intelligence

Production: https://shit-app-seven.vercel.app/ · Vercel project `shit-app`

Application commit: `9d4432c74e05b84dae18fc5accf99d8a2873e1f0` on `origin/main`.

## Architecture and evidence

`scanGitHubRepo` reads the selected public repository at a resolved commit. The scanner builds a versioned `ProjectIntelligenceProfile` on the existing snapshot. Import copies the profile, claim records and bounded evidence into the user's project and caches a concept map. No database migration or second adaptive engine is required.

Findings cover purpose and audience, stack, frontend and backend modules, routes and integrations, schema and state, authentication, workflows, validation, tests, failure paths, deployment, logging, trade-offs and limitations. Findings carry `verified`, `inferred` or `unknown` confidence. A source reference contains repository, branch, SHA, path, line range when available, and an excerpt or identifier. The project view links to immutable GitHub blobs. README statements describe intent; they cannot establish implementation. Static matches cannot establish runtime behavior or individual authorship.

## Resume cross-validation

Upload a resume before importing the snapshot. The importer compares up to 20 distinct claims from resume projects with the selected scan. A conservative lexical matcher checks technical terms together in source; numeric outcomes and subjective performance claims need clarification. Partial signals, including documentation, can yield partial support. Missing evidence leaves a claim unverified. Every saved clarification is separate from the original claim, assessment, status and explanation.

Five existing synthetic classification cases and three new cases matched their expected labels, including documentation-only and partly unsupported claims. This small fixture set does not measure real-world accuracy. Shared terminology can overstate support; synonyms, work in another branch and files beyond the scan can reduce it. Claims from unrelated resume projects may also appear. Re-importing the same commit reuses the existing project.

## Interview and report

`project_technical` uses the existing five-level blueprint, topic difficulty, scoring, streaks and XP. The default progression schedules nine MCQs and one advanced typed answer when Expert is reached. A mistake can insert one easier remediation question without replacing the final planned question. Grounding checks source excerpts against project evidence and retain the matched item's commit. Insufficient evidence uses a labelled conceptual question. The API withholds answer keys and rubrics from upcoming technical questions. Typed grading receives the source reference, excerpt, expected criteria and candidate response.

The final submission persists the report in the workspace. History can recover a missing report for a completed session. Deterministic calculations provide score, accuracy, highest attempted difficulty, average answer time, XP, recommendations and concept changes. The report replays retained project attempts through gameplay for before/after mastery. An isolated correct MCQ cannot confer mastery. Technical correctness, understanding, implementation reasoning, debugging, architecture, trade-offs and communication are estimates derived from evaluator dimensions; MCQs give limited evidence of reasoning and communication. AI can polish the narrative only.

## Security, cost and performance

OAuth retains `read:user` and public repository access. Workspace lookups use the authenticated user. Prompt boundaries redact common credentials, filter instruction patterns and delimit untrusted text. Secret detection, static extraction and lexical grounding are heuristic and cannot guarantee detection of arbitrary obfuscated input.

The static scan needs no model calls. Limits are 60 files, 120,000 bytes per file and a 900,000-byte scan budget. The generator bounds the project brief to 9,000 characters, runs up to four slots concurrently and uses a 20-second JSON or 35-second streaming generation budget. These are generation budgets, not end-to-end latency guarantees. Cache keys include user, project, commit and mode. Existing free-only routing and deterministic fallback remain enabled. Paid providers are unnecessary. A fallback notice explains free-tier availability and retrying on a new run.

## Release checks

| Check | Result |
| --- | --- |
| `npm run lint` and `npx tsc --noEmit` | Passed |
| `npm run test` | 129 passed across 16 files, 39.1 s |
| `npm run eval` and `npm run eval:mock` | Both scored 100, no regressions. Includes the project provenance, MCQ and unsupported-claim fixtures. External judge disabled. |
| `npm run eval:live` | Suite scored 100; 50/50 live injection probes available. Independent judge **unmeasured**: free provider circuit open. This run preceded the addition of the three offline project metrics. |
| `npm run test:e2e` | 8/8 Playwright checks in 4.3 minutes, desktop and Pixel 5 emulation. Covers existing journeys, before final question serialization and scanner refinements. |
| `npm run build --webpack` | Production webpack build passed. Compilation 35.6 s, TypeScript 18.2 s. npm warned about CLI flag forwarding; the build script already specifies webpack. |

The new integration suite uses simulated GitHub reads and real local workspace persistence. It checks evidence, injection filtering, redaction, unsupported implementation claims, item-specific commits, cross-user isolation, clarification integrity, all five levels, answer-key withholding, one remediation, grading, report retrieval and caching. The suite results describe these fixtures only.

## Production verification — December 31, 2026

Vercel deployment `dpl_7cKkt7EZoAiFJuah6A4NRL2BT7Cy` reached READY and was aliased to the production URL. It was deployed from a clean archive of the application commit. The subsequent documentation commit records this verification.

1. Created an isolated demo workspace and connected GitHub through the production OAuth screen. Verified the selected account and `read:user` scope. Connection occurred before the alias update; all upload, scan, interview and report checks used the new deployment.
2. Uploaded a synthetic text resume through the production API (one AI-extracted project, 4.27 s). Selected `hrishabhraj710/shit-synthetic-ingest-verify` from the public repository list, scanned six files in 4.34 s and imported the snapshot via API. The SHA matched the independently queried branch commit `f175c5599fbb4adfe243886cf2c9d1f60fa7ac28`.
3. The Project Intelligence page displayed 32 links pinned to that SHA, including evidence for `POST /api/orders`. Five claims produced one verified, two partially supported, one unverified and one requiring clarification. Saving clarification for the 70% latency claim in the UI preserved its original text, status, assessment and explanation on refetch.
4. Started the technical interview from the project page. The streaming UI was still preparing questions at 30 seconds. A session resume returned the same ten planned questions: nine with pinned evidence and one explicitly conceptual. Answer keys and grading rubrics were absent from the client batch. Built-in questions were visible during this run. One question quoted a truncated validation branch; bounded excerpts can end mid-statement. Some fallback questions test source recognition, and advanced prompts can target configuration files.
5. Deliberately missed the first MCQ. The UI inserted one easier follow-up, then progressed through the remaining questions to a typed Expert answer. The run finished with 11 responses, 90/100, 91% accuracy, 901 XP, seven dimension estimates and nine concept entries. The completion screen and History modal rendered the report. The API returned identical report JSON after navigating to History, including the AI-generated narrative and timestamp. The production checks used the in-app browser; mobile coverage came from the separate Playwright suite.
6. Called the production disconnect route, verified `connected: false` and empty scopes, deleted only the synthetic demo workspace and confirmed the profile endpoint returned 401. The existing revocation request is best-effort; the app does not expose independent confirmation from GitHub.
