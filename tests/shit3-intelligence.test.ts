import { describe, expect, it, vi } from 'vitest';
import {
  canonicalizeForAnswerMatch,
  evaluateOpenTextFallback,
  evaluateResponse,
  parseNumericAnswer,
} from '@/lib/ai/evaluator';
import {
  detectUnsupportedSpecifics,
  hasAmbiguousNegation,
  isDuplicateQuestion,
} from '@/lib/ai/guardrails';
import { validateQuestionDraft, type QuestionDraft } from '@/lib/ai/question-generator';
import { detectByRegex, scanGitHubRepo } from '@/lib/github/scanner';
import { crossValidateResumeAgainstGitHub } from '@/lib/github/cross-validation';
import type { GitHubRepoRef, GitHubRepoSnapshot, Project, Question } from '@/types';

vi.mock('@/lib/github/api', () => ({
  fetchRepoTree: vi.fn(),
  fetchRepoFileText: vi.fn(),
}));

import { fetchRepoFileText, fetchRepoTree } from '@/lib/github/api';

const NOW = '2026-12-28T00:00:00.000Z';

function makeProject(over: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    user_id: 'u1',
    title: 'Payments Ledger',
    category: 'Backend',
    description: 'Idempotent payment processing service.',
    technologies: ['TypeScript', 'PostgreSQL', 'Redis'],
    extracted_content: {
      technical_stack: ['TypeScript', 'PostgreSQL', 'Redis'],
      implementation_details: ['Stored SKU-level idempotency keys in PostgreSQL for payment retries.'],
      quantitative_claims: ['Processed 420 requests per second at p95 latency of 85 ms'],
      numerical_values: ['420', '85 ms'],
      important_concepts: ['Idempotency', 'Rate limiting', 'Transactions'],
      interview_topics: ['Idempotency', 'Databases'],
    },
    project_metadata: { raw_bullet_points: [], document_excerpts: [], claim_assessments: [] },
    current_difficulty: 2,
    created_at: NOW,
    updated_at: NOW,
    ...over,
  };
}

function makeQuestion(over: Partial<Question> = {}): Question {
  return {
    id: 'q1',
    user_id: 'u1',
    project_id: 'p1',
    session_id: 's1',
    question_text: 'What is the expected value?',
    options: [],
    response_format: 'numerical',
    explanation: 'Computed from the documented metrics.',
    topic: 'Performance',
    difficulty: 2,
    question_type: 'numerical',
    order_index: 1,
    created_at: NOW,
    ...over,
  };
}

function makeDraft(over: Partial<QuestionDraft> = {}): QuestionDraft {
  return {
    question_text: 'Why are SKU-level idempotency keys stored in PostgreSQL for payment retries?',
    options: [
      'To deduplicate retried requests safely',
      'To encrypt every database column',
      'To replace transactional commits',
      'To bypass connection pooling',
    ],
    correct_option: 'A',
    response_format: 'multiple_choice',
    explanation: 'Idempotency keys let retries be recognized and deduplicated transactionally.',
    topic: 'Idempotency',
    difficulty: 2,
    question_type: 'multiple_choice',
    source_type: 'implementation_detail',
    evidence_status: 'verified',
    ...over,
  } as QuestionDraft;
}

describe('SH!T 3.0 numeric unit equivalence', () => {
  it('converts equivalent time units in free text (5s, 0.25 s -> ms)', async () => {
    const q = makeQuestion({ rubric: { expected_points: [], numeric: { expected: 5000, tolerance: 1, unit: 'ms' } } });
    const r1 = await evaluateResponse({ project: makeProject(), question: q, response: { text: '5s' } });
    expect(r1.is_correct).toBe(true);
    expect(r1.score).toBe(100);

    const q2 = makeQuestion({ rubric: { expected_points: [], numeric: { expected: 250, unit: 'ms' } } });
    const r2 = await evaluateResponse({ project: makeProject(), question: q2, response: { text: 'about 0.25 s' } });
    expect(r2.is_correct).toBe(true);
  });

  it('converts byte units (2GB <-> 2048MB) and respects 1024 base', () => {
    expect(parseNumericAnswer({ text: '2GB' }, 'MB').value).toBe(2048);
    expect(parseNumericAnswer({ text: '2048 MB' }, 'GB').value).toBe(2);
  });

  it('converts ratio percent vs fraction consistently', () => {
    expect(parseNumericAnswer({ text: '5%' }, 'ratio').value).toBeCloseTo(0.05, 6);
    expect(parseNumericAnswer({ text: '5 percent' }, '%').value).toBeCloseTo(5, 6);
    expect(parseNumericAnswer({ text: '0.05' }, 'ratio').value).toBeCloseTo(0.05, 6);
  });

  it('parses thousands separators and K multipliers', async () => {
    const q = makeQuestion({ rubric: { expected_points: [], numeric: { expected: 1050, unit: '' } } });
    const r = await evaluateResponse({ project: makeProject(), question: q, response: { text: '1,050' } });
    expect(r.is_correct).toBe(true);
    expect(parseNumericAnswer({ text: '2k' }, 'qps').value).toBe(2000);
  });

  it('rejects incompatible explicit units with clear feedback instead of false credit', async () => {
    const q = makeQuestion({ rubric: { expected_points: [], numeric: { expected: 5000, unit: 'ms' } } });
    const r = await evaluateResponse({ project: makeProject(), question: q, response: { text: '5%' } });
    expect(r.is_correct).toBe(false);
    expect(r.score).toBe(0);
    expect(r.incorrect_points.join(' ')).toMatch(/incompatible unit/i);

    const viaValue = await evaluateResponse({
      project: makeProject(),
      question: q,
      response: { numeric_value: 5, unit: '%' },
    });
    expect(viaValue.is_correct).toBe(false);
  });

  it('converts numeric_value accompanied by an explicit compatible unit', () => {
    expect(parseNumericAnswer({ numeric_value: 5, unit: 's' }, 'ms').value).toBe(5000);
  });
});

describe('SH!T 3.0 typed-answer fairness', () => {
  const project = makeProject();

  it('canonicalizes compatible units so 250ms matches 0.25 s rubric points', () => {
    expect(canonicalizeForAnswerMatch('Latency is 0.25 s')).toContain('250ms');
    const q = makeQuestion({
      response_format: 'open_text',
      question_type: 'open_ended',
      rubric: { expected_points: ['p95 latency is 0.25 s'], required_concepts: [] },
    });
    const res = evaluateOpenTextFallback({ project, question: q, response: { text: 'Our p95 latency was 250ms.' } });
    expect(res.correct_points.length).toBe(1);
    expect(res.missing_concepts).not.toContain('p95 latency is 0.25 s');
  });

  it('normalizes fair synonym equivalents (rate limiting/throttling, reduce/decrease)', () => {
    const q = makeQuestion({
      response_format: 'open_text',
      question_type: 'open_ended',
      rubric: { expected_points: ['Use throttling to prevent overload', 'Decrease database reads'], required_concepts: [] },
    });
    const res = evaluateOpenTextFallback({
      project,
      question: q,
      response: { text: 'We applied rate limiting to prevent overload and reduced database reads.' },
    });
    expect(res.correct_points).toHaveLength(2);
    expect(res.score).toBeGreaterThanOrEqual(65);
  });

  it('does not award concept credit when a concept is mentioned only under negation', () => {
    const q = makeQuestion({
      response_format: 'open_text',
      question_type: 'open_ended',
      rubric: { expected_points: [], required_concepts: ['throttling'] },
    });
    const res = evaluateOpenTextFallback({
      project,
      question: q,
      response: { text: 'We do not apply throttling in our gateway.' },
    });
    expect(res.missing_concepts).toContain('throttling');
  });
});

describe('SH!T 3.0 grounding guardrails and question validation', () => {
  it('allows domain acronyms (SKUs, CRUD) and generic capitalized adjectives while blocking invented products/metrics', () => {
    expect(detectUnsupportedSpecifics('SKUs CRUD Never Short Long', 'postgres')).toEqual([]);
    const bad = detectUnsupportedSpecifics('Built on ZapierFlow with 99.99% uptime', 'PostgreSQL Redis');
    expect(bad).toContain('ZapierFlow');
    expect(bad.some((b) => b.includes('99.99'))).toBe(true);
  });

  it('flags ambiguous negation and near-duplicate questions', () => {
    expect(hasAmbiguousNegation('Which option is NOT correct except when a cache is never used?')).toBe(true);
    expect(hasAmbiguousNegation('Why does PostgreSQL avoid full table scans with an index?')).toBe(false);
    expect(isDuplicateQuestion(
      'Why are SKU-level idempotency keys stored in PostgreSQL for payment retries?',
      ['Why are SKU level idempotency keys stored in PostgreSQL for payment retries?']
    )).toBe(true);
  });

  it('validates MCQs: blocks unsupported specifics, all-of-the-above, near-duplicate options, and ambiguous negation', () => {
    const project = makeProject();
    const ctx = { project, questionIndex: 0, totalQuestions: 10 };

    expect(validateQuestionDraft(makeDraft(), ctx).ok).toBe(true);

    const invented = validateQuestionDraft(
      makeDraft({
        question_text: 'Why did we deploy Snowflake to process payments?',
        options: [
          'Snowflake handles transactions natively',
          'PostgreSQL uses row locks for concurrency',
          'Redis stores ephemeral session tokens',
          'Batch jobs run on a fixed schedule',
        ],
        correct_option: 'A',
      }),
      ctx
    );
    expect(invented.ok).toBe(false);
    expect(invented.reason).toMatch(/unsupported specific/i);

    expect(validateQuestionDraft(makeDraft({ options: ['All of the above', 'B option text', 'C option text', 'D option text'] }), ctx).ok).toBe(false);
    expect(validateQuestionDraft(
      makeDraft({
        question_text: 'Which statement is NOT true except when keys are never reused?',
      }),
      ctx
    ).ok).toBe(false);

    const nearDup = validateQuestionDraft(
      makeDraft({
        options: [
          'Use database transactions to deduplicate',
          'Use database transactions to deduplicate retries',
          'Encrypt tokens before storage',
          'Schedule nightly batch exports',
        ],
      }),
      ctx
    );
    expect(nearDup.ok).toBe(false);
  });

  it('exempts clearly labelled general conceptual questions from resume-only specifics block and enforces open_text rubric criteria', () => {
    const ctx = { project: makeProject(), questionIndex: 0, totalQuestions: 10 };
    const general = makeDraft({
      source_type: 'general_knowledge',
      evidence_status: 'general',
      question_text: 'In distributed systems, how does a 5-second timeout help bound retry latency?',
      options: [
        'It caps how long a caller waits before retrying',
        'It guarantees exactly-once delivery',
        'It eliminates all network partitions',
        'It increases the database buffer pool',
      ],
    });
    expect(validateQuestionDraft(general, ctx).ok).toBe(true);

    const open = makeDraft({
      response_format: 'open_text',
      options: [],
      correct_option: undefined,
      rubric: { expected_points: ['only one point'] },
    });
    expect(validateQuestionDraft(open, ctx).reason).toBe('missing grading criteria');
  });

  it('accepts derived numerical scaling MCQs (computed answers/distractors) while still blocking invented entities and metrics', () => {
    const ctx = { project: makeProject(), questionIndex: 6, totalQuestions: 10 };
    const scalingDraft = makeDraft({
      question_text: 'For PostgreSQL: Your resume states "Processed 420 requests per second at p95 latency of 85 ms". If the underlying capacity scales by 3x under the same design, what is the new value (select the correct value in requests)?',
      options: [
        '630 requests',
        '1575 requests',
        '1260 requests',
        '2520 requests',
      ],
      correct_option: 'C',
      explanation: 'Multiply the stated value 420 by 3. Expected ≈ 1260 requests.',
    });
    expect(validateQuestionDraft(scalingDraft, ctx).ok).toBe(true);

    // Invented non-derivable metric claim (99.99% cannot be derived from 420, 85, or 3x) is still rejected.
    const hallucinatedMetric = makeDraft({
      question_text: 'Given the 3x capacity target, does our service guarantee 99.99% uptime?',
      options: ['Yes, guaranteed at 99.99%', 'No, availability is lower', 'Only on weekdays', 'Only during backups'],
    });
    expect(validateQuestionDraft(hallucinatedMetric, ctx).reason).toMatch(/99\.99/);

    // Invented proper noun (Snowflake) inside a scaling question is still rejected.
    const inventedNoun = validateQuestionDraft({
      ...scalingDraft,
      question_text: scalingDraft.question_text + ' Assume Snowflake handles the cache.',
    }, ctx);
    expect(inventedNoun.ok).toBe(false);
  });
});

describe('SH!T 3.0 GitHub scanner and cross-validation', () => {
  it('detectByRegex ignores README prose for pathRx signals and honors pathOnly', () => {
    const texts = [
      { path: 'README.md', text: 'Example config: "typescript": "5.0" and runs-on: ubuntu' },
      { path: 'src/index.ts', text: 'export const x = 1;' },
      { path: 'Dockerfile', text: 'FROM node:20-alpine' },
    ];
    expect(detectByRegex([texts[0]], [{ label: 'TypeScript', rx: /"typescript"\s*:/, pathRx: /\.tsx?$|package\.json$/i }])).toEqual([]);
    expect(detectByRegex(texts, [{ label: 'TypeScript', rx: /"typescript"\s*:/, pathRx: /\.tsx?$|package\.json$/i }])).toEqual(['TypeScript']);
    expect(detectByRegex(texts, [{ label: 'Docker', rx: /FROM\s+\w+/, pathOnly: true }])).toEqual([]);
    expect(detectByRegex(texts, [{ label: 'Dockerfile', rx: /Dockerfile/i, pathOnly: true }])).toEqual(['Dockerfile']);
  });

  it('scanGitHubRepo records tree_truncated, line spans, and redacts secrets', async () => {
    const repo: GitHubRepoRef = { id: 1, owner: 'acme', name: 'ledger', full_name: 'acme/ledger', private: false };
    vi.mocked(fetchRepoTree).mockResolvedValueOnce({
      truncated: true,
      tree: [
        { path: 'package.json', type: 'blob', size: 80 },
        { path: 'src/index.ts', type: 'blob', size: 120 },
        { path: '.env', type: 'blob', size: 40 },
      ],
    } as Awaited<ReturnType<typeof fetchRepoTree>>);
    vi.mocked(fetchRepoFileText).mockImplementation(async (_t, _o, _r, path) => {
      if (path === 'package.json') return JSON.stringify({ scripts: { build: 'tsc' }, dependencies: { next: '15.0.0', zod: '3.0.0' } });
      return 'const token = "ghp_abcdefghijklmnopqrstuvwxyz123456";\nexport function run() { return token; }\n';
    });

    const snap = await scanGitHubRepo({ token: 'x', repo, branch: 'main', commitSha: 'abc123' });
    expect(snap.tree_truncated).toBe(true);
    expect(snap.file_count_scanned).toBe(2);
    expect(snap.summary.languages).toContain('TypeScript');
    expect(snap.summary.infra_signals).not.toContain('CI workflow');
    for (const ev of snap.evidence) {
      expect(ev.start_line).toBe(1);
      expect(ev.end_line).toBeGreaterThanOrEqual(1);
      expect(ev.excerpt).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz123456');
    }
  });

  function snapshotFixture(): GitHubRepoSnapshot {
    return {
      id: 's1', user_id: 'u1',
      repo: { id: 1, owner: 'acme', name: 'ledger', full_name: 'acme/ledger', private: false },
      branch: 'main', commit_sha: 'abc123', analyzed_at: NOW, scanner_version: 'test',
      file_count_scanned: 2, files_skipped: 0,
      evidence: [
        {
          id: 'e1', repo_full_name: 'acme/ledger', branch: 'main', commit_sha: 'abc123',
          path: 'src/ledger.ts',
          excerpt: 'export function recordPayment() { return db.transaction("INSERT INTO payments ledger postgres"); }',
          kind: 'source', captured_at: NOW,
        },
      ],
      concepts: [],
      summary: {
        languages: ['TypeScript'], frameworks: [], dependencies: ['postgresql', 'redis'], scripts: [],
        architecture_signals: [], api_signals: [], data_signals: ['postgresql'], auth_signals: [],
        testing_signals: [], infra_signals: [], risky_claim_signals: [],
      },
    };
  }

  it('crossValidateResumeAgainstGitHub produces all four evidence-backed statuses honestly', () => {
    const snap = snapshotFixture();
    const out = crossValidateResumeAgainstGitHub([
      'Built payments ledger with postgres transactions',
      'Built payments ledger processing 420 requests per second',
      'PostgreSQL Redis quantum Kubernetes Istio',
      'Led Kubernetes Istio service mesh',
      'Made the ledger fast and scalable',
    ], snap);

    const byClaim = Object.fromEntries(out.map((r) => [r.claim, r]));
    expect(byClaim['Built payments ledger with postgres transactions'].status).toBe('verified');
    expect(byClaim['Built payments ledger with postgres transactions'].evidence_paths).toContain('src/ledger.ts');
    expect(byClaim['Built payments ledger processing 420 requests per second'].status).toBe('requires_clarification');
    expect(byClaim['PostgreSQL Redis quantum Kubernetes Istio'].status).toBe('partially_supported');
    expect(byClaim['Led Kubernetes Istio service mesh'].status).toBe('unverified');
    expect(byClaim['Made the ledger fast and scalable'].status).toBe('requires_clarification');
    expect(crossValidateResumeAgainstGitHub([], snap)).toEqual([]);
  });
});
