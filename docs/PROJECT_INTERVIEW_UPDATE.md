# Project interview update

Use a fresh Project Technical Interview on a scanned GitHub snapshot or a project with attached file excerpts. Adaptive Practice uses the same source checks when files exist. The landing page sample and the short résumé skill quiz remain separate. An active session can still contain earlier questions. Complete it before starting the revised queue.

## What changed

On Vercel, project details offers optional AI generation for new technical interviews. `project_ai: true` sends redacted file excerpts and references to configured providers. Only share authorized files. Production requires `AI_PROJECT_GENERATION=true`, `AI_FREE_ONLY=true`, `AI_ALLOW_PAID_MODELS=false`, `AI_FORCE_DETERMINISTIC=false` and `AI_DISABLE_EXTERNAL_CALLS=false`. The general integration probe remains offline. `projectGenerationConfigured` indicates configuration only; verify actual accepted questions with `generation_source` and `generation_model`. Provider free plans and quotas must be maintained separately.

- Removed the fallback that asked the learner to spot a statement from a file using several equivalent stems. Code patterns now trigger concrete decisions, test design, failure prediction and comparisons. A short source-aware session is preferable to unrelated filler.
- Match candidates against the selected project's redacted evidence. Check source path, quoted text, repository and commit when present. Reject unsupported items, common lookup prompts, reused objectives, duplicate options and substantially overlapping answer sets. Prefer unseen exercises when possible. History is a preference across attempts, so a small source can run out of new tasks.
- After grading, reorder the pending queue and save that order for refresh and retry. Correct answers target one level up when supported by available candidates. Wrong answers lead to a prerequisite, a smaller step if needed, then a different application after recovery. Six additional steps per session at most. The count shown to the learner includes added steps.
- The most specific coaching covers request processing, HTTP routing, transactions, authorization and fetch failures. Other topics can use shorter open responses anchored to the source excerpt. The controller cannot infer every misconception from a selected choice.
- The client accepts an existing item moved forward by the server. No additional generation request is required on submit. Where local exercises exist, the session builder limits optional model calls to one wave with a short generation deadline.

## Reproduction

Use the lockfile and a supported Node runtime. Run npm ci, npm run build, npm test, npm run lint. For offline evaluation run the following commands.

    node --import tsx scripts/run-evals.ts full deterministic
    node --import tsx scripts/run-evals.ts full mock

The file tests cover synthetic repository scans, two consecutive misses, transfer, reloading the pending queue, shuffled keys, an uploaded document, stale evidence, irrelevant prompts and reordered choices. See tests/project-technical.test.ts and tests/project-evals.test.ts.

These tests do not measure live model quality or prove universal semantic equivalence. Grounding checks establish evidence membership and lexical relevance. They cannot prove every generated inference or verify every free-text answer. Test a staging interview on your own repository before publishing. Inspect the current deployment's source version, quota protections and persistence separately. No credentials, billing changes or deployment are included.
