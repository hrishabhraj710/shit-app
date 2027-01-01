import type { Project, Question } from '@/types';
import type { QuestionDraft } from './question-generator';
import { normalizeDocumentExcerpts, shuffleOptions, similarity } from './guardrails';
import { redactRepoText } from '../redact';
import { choiceKey } from '../quiz/quality';

const CODE_CHECKS: Array<[RegExp, string, string, string, string, string, string]> = [
  [
    /express\.json\(/,
    'Request parsing',
    'What does the JSON middleware do for a matching request?',
    'parse the body before downstream handlers run',
    'verify the identity of the current caller',
    'validate required fields against a schema',
    'serialize the response from the route handler',
  ],
  [
    /\b(?:app|router)\.post\(/,
    'Routing',
    'Which request would exercise the registered handler?',
    'a POST to the matching route path',
    'a GET with the same query parameters',
    'a PUT to an unrelated resource path',
    'a HEAD with a matching content type',
  ],
  [
    /\.safeParse\(/,
    'Input validation',
    'How should a caller distinguish invalid input from a parsed value?',
    'check the success flag before using parsed data',
    'treat the returned object as a boolean result',
    'read the original payload after a truthy result',
    'catch a rejected promise for each invalid field',
  ],
  [
    /\.int\(\)\.positive\(\)/,
    'Boundary testing',
    'Which pair of values tests both the lower bound and integer constraint?',
    'zero and a positive fraction',
    'one and a larger whole number',
    'two distinct negative integers',
    'an empty array and an object',
  ],
  [
    /\.status\(400\)/,
    'Error handling',
    'When this branch executes, how should a client handle the request?',
    'inspect the input and correct it before retrying',
    'retry the identical payload after a short delay',
    'treat the response as a successful creation',
    'refresh credentials and repeat the same body',
  ],
  [
    /\.status\(201\)/,
    'API contracts',
    'What does the success code communicate to a client?',
    'the request resulted in resource creation',
    'the operation is queued for later execution',
    'the cached representation remains current',
    'the client should follow a permanent redirect',
  ],
  [
    /\b(?:db|prisma)\.\$?transaction\(/i,
    'Transactions',
    'How should a failed write inside this transaction affect earlier writes in the same transaction if it aborts?',
    'roll back all changes in the transaction',
    'commit earlier statements in arrival order',
    'retry only the last statement outside the transaction',
    'expose intermediate results to other clients',
  ],
  [
    /requireAuth\(|verifyToken\(/,
    'Authorization',
    'After verifying identity, what additional check protects a private record?',
    'verify permission for the requested resource',
    'accept the owner identifier supplied in the body',
    'check that the response contains valid JSON',
    'log the request before returning the record',
  ],
  [
    /\b(?:describe|it|test)\(/,
    'Regression testing',
    'How would you verify that this test catches the defect it targets?',
    'reproduce the failure and rerun after the fix',
    'increase the timeout until the suite passes',
    'replace assertions with a snapshot of the logs',
    'run a successful build without exercising the case',
  ],
  [
    /^FROM\s+\S+/m,
    'Container deployment',
    'Which change would reduce the chance that identical builds use different base images?',
    'pin the base image to an immutable digest',
    'rebuild against the latest tag on every run',
    'increase the build cache retention period',
    'move runtime settings to the entry point',
  ],
  [
    /["']dependencies["']\s*:/,
    'Dependency management',
    'Which check helps diagnose a package version mismatch between local and deployed builds?',
    'compare resolved versions and lockfile inputs',
    'compare the names of the deployment branches',
    'rebuild only the static assets on the client',
    'increase memory allocated to the build process',
  ],
  [
    /\bawait\s+fetch\(/,
    'Network failures',
    'How should the caller detect an HTTP error response that resolves normally?',
    'inspect the response status before using the body',
    'rely on promise rejection for each server error',
    'check whether the response object is defined',
    'assume valid JSON means the request succeeded',
  ],
];

CODE_CHECKS.push(
  [
    /Promise\.all\(/,
    'Concurrency',
    'One input rejects while another is still running. What does the caller observe?',
    'The aggregate promise rejects',
    'All operations are cancelled',
    'The failed value becomes null',
    'The successes are returned alone',
  ],
  [
    /\.filter\(/,
    'Filtering',
    'A predicate rejects every element of a standard JS array. What comes back?',
    'An empty array',
    'The original array',
    'A null reference',
    'A thrown exception',
  ],
  [
    /\.map\(/,
    'Transformation',
    'A callback on a dense JavaScript array returns undefined for one item. What happens to that position?',
    'It holds undefined',
    'It gets removed',
    'It holds the input',
    'It becomes null',
  ],
  [
    /\?\?/,
    'Default values',
    'If the left operand is zero, which value survives nullish coalescing?',
    'The numeric zero',
    'The fallback value',
    'A null reference',
    'A false boolean',
  ],
  [
    /\.reduce\(/,
    'Aggregation',
    'Suppose the array is empty and the initial accumulator is omitted. What does JavaScript do?',
    'Throws a TypeError',
    'Returns undefined',
    'Returns numeric zero',
    'Creates an empty array',
  ],
  [
    /useEffect\(/,
    'Effect lifecycle',
    'A subscription is created in this effect. What prevents old listeners accumulating when dependencies change?',
    'Return an unsubscribe callback',
    'Clear component state on render',
    'Memoize the subscription result',
    'Initialize another listener on mount',
  ],
  [
    /\bLEFT\s+(OUTER\s+)?JOIN\b/i,
    'Join cardinality',
    'One left row matches three right rows. Before grouping or filtering, how many rows does it produce?',
    'Three rows',
    'One row',
    'Four rows',
    'Zero rows',
  ],
  [
    /\.safeParse\(/,
    'Validation test',
    'A developer accidentally accepts raw input after a failed parse. Which test best exposes the regression?',
    'Send an invalid field and assert no write',
    'Submit valid data and check the result',
    'Measure response time for valid requests',
    'Repeat a successful request with a new ID',
  ],
  [
    /express\.json\(/,
    'Parser ordering',
    'If the JSON middleware moves below the first route that reads the body, what should the regression test inspect?',
    'The body seen by that route',
    'The response content length',
    'The number of registered routes',
    'The port used by the server',
  ],
  [
    /\b(?:app|router)\.post\(/,
    'Retry safety',
    'Suppose this route creates an order. A client loses the response and retries. Which design prevents duplicate creation?',
    'Atomically persist a unique request key',
    'Generate a fresh ID for every retry',
    'Increase the request timeout interval',
    'Return the same HTTP status each time',
  ],
  [
    /requireAuth\(|verifyToken\(/,
    'Access test',
    'A signed-in user requests a different owner’s private record. Which test isolates the permission boundary?',
    'Valid identity with a foreign record ID',
    'Missing token with a valid record ID',
    'Expired identity with an owned record',
    'Valid identity with an owned record',
  ],
  [
    /\b(?:db|prisma)\.\$?transaction\(/i,
    'Partial failure',
    'A proposed change moves a second write outside this transaction. Which test detects a loss of atomicity?',
    'Force write two to fail and inspect write one',
    'Verify both writes succeed on valid inputs',
    'Measure elapsed time for both operations',
    'Run the first write twice in isolation',
  ],
);
const levels: Record<string, number> = {
  Routing: 1,
  'Request parsing': 1,
  'API contracts': 1,
  'Input validation': 2,
  'Error handling': 2,
  'Default values': 1,
  Filtering: 1,
  Authorization: 2,
  Transactions: 3,
  'Access test': 3,
  'Parser ordering': 3,
  'Partial failure': 4,
  'Retry safety': 4,
  'Validation test': 3,
  Concurrency: 3,
  'Effect lifecycle': 3,
};
export function usesFiles(p: Project, mode?: Question['mode']) {
  const m = p.project_metadata;
  const hasNamedExcerpts = Array.isArray(m?.document_excerpts) &&
    m.document_excerpts.some((d) => d && typeof d === 'object' && typeof d.file_name === 'string' && d.file_name.trim() && typeof d.excerpt === 'string' && d.excerpt.trim());
  return (
    mode === 'project_technical' ||
    (mode === 'adaptive' &&
      Boolean(
        m?.github_repo ||
        m?.github_evidence?.length ||
        hasNamedExcerpts,
      ))
  );
}
function sources(p: Project) {
  const m = p.project_metadata,
    repo = m?.github_repo;
  if (repo || m?.github_evidence?.length)
    return (m?.github_evidence || []).flatMap((e) => {
      const sha = e.commit_sha || repo?.commit_sha,
        name = e.repo_full_name || repo?.full_name;
      if (
        !sha ||
        !name ||
        !e.path ||
        !e.excerpt ||
        /^(readme|doc)$/.test(e.kind) ||
        /\.(mdx?|rst|txt)$/i.test(e.path)
      )
        return [];
      const range = e.start_line
        ? ':' + e.start_line + (e.end_line && e.end_line !== e.start_line ? '-' + e.end_line : '')
        : '';
      return [
        {
          path: e.path,
          text: redactRepoText(e.excerpt),
          ref: name + '@' + sha + ':' + e.path + range,
          meta: {
            repo_commit_sha: sha,
            repo_full_name: name,
            repo_branch: e.branch || repo?.branch,
            evidence_ids: e.id ? [e.id] : [],
          },
        },
      ];
    });
  return normalizeDocumentExcerpts(m?.document_excerpts)
    .map((e) => ({ path: e.file_name, text: redactRepoText(e.excerpt), ref: e.file_name, meta: {} }));
}

export function interviewEvidence(p: Project, slot: number) {
  const available = sources(p);
  if (!available.length) return '';
  const s = available[slot % available.length];
  return `File path: ${s.path}\nSource reference: ${s.ref}\nExcerpt:\n${s.text.slice(0, 1200)}`;
}

export function evidenceDeck(p: Project, seed: string, mode: Question['mode']): QuestionDraft[] {
  const deck: QuestionDraft[] = [];
  const seen = new Set<string>();
  const prompts = [
    'Trace one input through this excerpt. Where would you inspect the first observable result?',
    'Design a regression test for this excerpt. Give a concrete input and the observable assertion.',
    'Suppose the input contract changes. Name a consumer to inspect and a check that would expose a mismatch.',
    'A change here passes unit tests but fails in production. Propose a discriminating integration test and a safe recovery plan.',
    'Review this excerpt for a release. Identify a plausible failure, a way to detect it and a rollback criterion.',
  ];
  const openFiles = new Set<string>();
  for (const s of sources(p)) {
    const lines = s.text
      .split(/\n/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 6 && !/^(\/\/|#|\*)|REDACTED|ignore previous/i.test(l));
    const base: Partial<QuestionDraft> = {
      ...s.meta,
      mode,
      source_reference: s.ref,
      source_type: 'repo_commit_sha' in s.meta ? 'implementation_detail' : 'project_document',
      evidence_status: 'verified',
      generation_source: 'deterministic_fallback',
    };
    for (const [pattern, topic, prompt, ...answers] of CODE_CHECKS) {
      if (seen.has(topic)) continue;
      const line = lines.find((l) => l.length <= 220 && pattern.test(l));
      if (!line) continue;
      seen.add(topic);
      deck.push({
        ...base,
        topic,
        question_text: `In ${s.path}, consider \`${line}\`. ${prompt}`,
        evidence_excerpt: line,
        ...shuffleOptions(answers, 'A', seed + topic),
        difficulty: levels[topic] || 2,
        learning_objective: prompt,
        concept_id: 'topic:' + topic.toLowerCase(),
        response_format: 'multiple_choice',
        question_type: 'multiple_choice',
        explanation: `${topic.toLowerCase()}: ${answers[0]}. Trace this step in ${s.path}: ${line}`,
        rubric: {
          expected_points: [answers[0], line],
          required_concepts: [topic],
          common_mistakes: answers.slice(1),
        },
      } as QuestionDraft);
    }
    const line = lines.find((l) => l.length >= 18 && /[a-z]{3}/i.test(l))?.slice(0, 170);
    if (!line || openFiles.size >= 12 || openFiles.has(s.path)) continue;
    openFiles.add(s.path);
    for (const [i, prompt] of prompts.entries()) {
      const topic = s.path.split('/').pop() || 'Project behavior';
      deck.push({
        ...base,
        topic,
        question_text: `${prompt} In ${s.path}: \`${line}\``,
        evidence_excerpt: line,
        difficulty: [1, 2, 3, 5, 5][i],
        learning_objective: prompt,
        concept_id: 'trace:' + s.path,
        response_format: 'open_text',
        question_type: 'open_ended',
        options: [],
        explanation: `Start from "${line}". State your assumptions and verify a concrete outcome against ${s.path}.`,
        rubric: { expected_points: [line, prompt], required_concepts: [topic], common_mistakes: [] },
      } as QuestionDraft);
    }
  }
  return deck;
}

const clean = (s: string) =>
  choiceKey(s)
    .toLowerCase()
    .replace(/\b(?:utilize|employ)\b/g, 'use')
    .replace(/\b(?:ensure|confirm|verify)\b/g, 'check')
    .replace(/\b(?:save|persist)\b/g, 'store')
    .replace(/\b(?:discard|delete)\b/g, 'remove');
const stem = (q: QuestionDraft) =>
  clean(q.question_text.replace(/In [^\n]+?, consider `[^`]+`\. /, '').replace(/`[^`]*`/g, ''));
export function evaluateCandidate(q: QuestionDraft, p: Project, prior: QuestionDraft[]) {
  const quote = q.evidence_excerpt?.trim();
  const repo = p.project_metadata?.github_repo;
  if (
    !quote ||
    quote.length < 6 ||
    q.evidence_status !== 'verified' ||
    (repo && (q.repo_commit_sha !== repo.commit_sha || q.repo_full_name !== repo.full_name))
  )
    return 'source';
  if (
    !sources(p).some(
      (s) =>
        s.ref === q.source_reference &&
        s.text.includes(quote) &&
        (q.question_text.includes(s.path) || Boolean(q.parent_question_id)),
    )
  )
    return 'source';
  if (q.generation_source === 'ai') {
    const tokens = (v: string) => new Set(v.toLowerCase().match(/[a-z_][a-z_0-9]{3,}/g) || []);
    const body = tokens(q.question_text.replace(q.source_reference?.split(':')[1] || '', ''));
    if (
      ![...tokens(quote)].some(
        (t) =>
          body.has(t) &&
          !['return', 'function', 'const', 'from', 'import', 'export', 'this', 'true', 'false'].includes(t),
      )
    )
      return 'relevance';
  }
  if (/^why\b|which statement|repository evidence|which topic from/i.test(q.question_text)) return 'recall';
  const keys = q.options.map(clean);
  if (!q.explanation?.trim() || !q.learning_objective?.trim()) return 'quality';
  if (q.response_format === 'multiple_choice' && keys.length !== 4) return 'options';
  if (
    keys.length &&
    (keys.length !== 4 || new Set(keys).size !== 4 || !q.correct_option || !'ABCD'.includes(q.correct_option))
  )
    return 'options';
  for (const other of prior) {
    if (
      (q.generation_source === 'ai' || other.generation_source === 'ai') &&
      !q.parent_question_id &&
      other.source_reference === q.source_reference &&
      (other.evidence_excerpt === quote || clean(other.topic) === clean(q.topic))
    )
      return 'intent';
    if (
      stem(other) === stem(q) ||
      similarity(stem(other), stem(q)) >= 0.72 ||
      (q.learning_objective && other.learning_objective === q.learning_objective)
    )
      return 'intent';
    const prev = other.options.map(clean);
    if (keys.length && keys.filter((k) => prev.some((o) => o === k || similarity(o, k) > 0.79)).length >= 3)
      return 'choices';
    if (
      q.correct_option &&
      other.correct_option &&
      keys['ABCD'.indexOf(q.correct_option)] === prev['ABCD'.indexOf(other.correct_option)]
    )
      return 'answer';
  }
  return 'pass';
}

// Each row tests a prerequisite, then an even smaller step, then a new application.
// The choice texts never double as the parent's distractor set.
type Card = [string, string, string, string, string, string];
const ladders: Array<[RegExp, Card, Card, Card]> = [
  [
    /express\.json|\.safeParse|\.status\(400/,
    [
      'A request contains valid JSON but lacks a required field. Which layer can flag that omission?',
      'schema validation',
      'JSON decoding alone',
      'route matching',
      'response serialization',
      'Parsing checks syntax. A schema defines required fields.',
    ],
    [
      'Work through one field. A schema requires a name. Which input omits that key?',
      'an empty object',
      'a name set to null',
      'a name set to a number',
      'a name set to empty text',
      'An absent key differs from a present key with an invalid value.',
    ],
    [
      'A valid request passes but malformed JSON fails before field rules run. Where would you put the first breakpoint?',
      'the body decoder',
      'the database write',
      'the response formatter',
      'the schema success branch',
      'Decoding comes before checking the fields of an object.',
    ],
  ],
  [
    /\.post\(|\.status\(201/,
    [
      'A client reaches the right path but the route handler never runs. What should you compare first to check the route match?',
      'request method and registered method',
      'response body and response schema',
      'cache age and request latency',
      'response length and buffer size',
      'A route matches a method and path before the handler runs.',
    ],
    [
      'Read this example request line: POST /items HTTP/1.1. Which part identifies the method?',
      'POST',
      '/items',
      'HTTP',
      '1.1',
      'The first token is the HTTP method.',
    ],
    [
      'A retry sends the same request twice. What would prove the handler actually ran twice?',
      'two distinct handler entry events',
      'one retry scheduled on the client',
      'two browser button clicks',
      'one slow response from the server',
      'Observe execution inside the handler to distinguish retries from delivery.',
    ],
  ],
  [
    /transaction/i,
    [
      'Two writes must succeed or fail as a unit. Which property matters?',
      'atomicity',
      'durability',
      'isolation',
      'availability',
      'Atomicity links the outcome of all writes in a unit.',
    ],
    [
      'A transfer has a debit and a credit. Which result is a partial write?',
      'only the debit persists',
      'both changes persist',
      'both changes roll back',
      'neither write starts',
      'A partial write leaves just one side of the transfer.',
    ],
    [
      'A payment also sends an email. Which effect would a database rollback alone leave behind?',
      'an email already delivered',
      'an uncommitted ledger insert',
      'an uncommitted row update',
      'a rolled back account debit',
      'External messages are outside the database transaction.',
    ],
  ],
  [
    /requireAuth|verifyToken/,
    [
      'Which fact establishes identity before checking access to a record?',
      'the verified caller ID',
      'the requested record ID',
      'the requested operation',
      'the record creation time',
      'Identity answers who is calling. Access depends on the resource too.',
    ],
    [
      'An account requests a file. Which entity is the actor?',
      'the signed-in account',
      'the requested file',
      'the stored file path',
      'the access rule',
      'The actor makes the request. The resource is its target.',
    ],
    [
      'Two users have valid sessions. How would you test isolation between their accounts?',
      'swap the target record while keeping the session',
      'repeat the same request with a new timestamp',
      'use the same account in a different browser',
      'change the response format for the same record',
      'Keep the caller fixed and vary ownership to isolate authorization.',
    ],
  ],
  [
    /await\s+fetch/,
    [
      'A request returns an HTTP error response. Which step has already succeeded?',
      'receiving a response',
      'validating the payload',
      'saving the result',
      'parsing the body',
      'An HTTP error still carries a response.',
    ],
    [
      'Which field of a standard fetch response contains the numeric HTTP code?',
      'status',
      'headers',
      'body',
      'url',
      'Read status before deciding whether to use the body.',
    ],
    [
      'Which test isolates a network failure from an HTTP rejection?',
      'reject the request before a response exists',
      'return an empty success response',
      'return an error with valid JSON',
      'return an unexpected content type',
      'A network failure can reject the promise without returning a response.',
    ],
  ],
];
export function coaching(
  parent: Question,
  correct: boolean,
  selected: string | undefined,
  seed: string,
): QuestionDraft | undefined {
  const depth = parent.follow_up_depth || 0;
  if ((correct && !depth) || depth >= 3 || (!correct && depth >= 2)) return;
  const line = parent.evidence_excerpt || '';
  const ladder = ladders.find(([pattern]) => pattern.test(line));
  const index = correct ? 3 : depth + 1;
  let card = ladder?.[index] as Card | undefined;
  const wrong = selected && parent.options['ABCD'.indexOf(selected)];
  if (!correct && !depth && wrong) {
    if (/express\.json|safeParse/.test(line) && /identity|caller|auth/.test(wrong)) {
      card = [
        'A signed-in user sends malformed JSON. Which check can still pass?',
        'identity verification',
        'decoding that body',
        'validating the decoded fields',
        'reading a parsed body property',
        'Authentication verifies the sender independently of JSON syntax.',
      ];
    } else if (/transaction/i.test(line) && /retry/i.test(wrong)) {
      card = [
        'The transaction aborts. Before attempting any retry, what should a fresh reader see?',
        'the original committed state',
        'the first write alone',
        'the last write alone',
        'all pending changes',
        'An abort discards uncommitted writes. A retry is a separate decision.',
      ];
    } else if (/await\s+fetch/.test(line) && /json/i.test(wrong)) {
      card = [
        'A server sends an error as valid JSON. What does successful JSON decoding establish?',
        'the body is parseable',
        'the request succeeded',
        'the operation was authorized',
        'the server saved the data',
        'JSON decoding only checks the body format. Check HTTP status separately.',
      ];
    }
  }
  if (!card) {
    if (!line || line.length > 400) return;
    const prompt = correct
      ? 'Apply this to a different input. Predict the outcome and give one check that could disprove your prediction.'
      : depth
        ? 'Focus on one operation. Name its input and the first thing it reads or changes.'
        : 'Break this down. Identify one input to this step and describe what happens immediately afterward.';
    return {
      ...coachingBase(parent, correct, prompt),
      question_text: prompt + ' Trace: ' + line,
      question_type: 'open_ended',
      response_format: 'open_text',
      options: [],
      rubric: {
        expected_points: [line, parent.topic],
        required_concepts: [parent.topic],
        common_mistakes: [],
      },
      explanation: parent.explanation,
    };
  }
  const [prompt, key, b, c, d, reason] = card;
  return {
    ...coachingBase(parent, correct, prompt),
    question_text: prompt + ' Context: ' + line,
    ...shuffleOptions([key, b, c, d], 'A', seed),
    question_type: 'multiple_choice',
    response_format: 'multiple_choice',
    explanation: reason,
    rubric: { expected_points: [key, reason], required_concepts: [parent.topic], common_mistakes: [b, c, d] },
  };
}
function coachingBase(parent: Question, correct: boolean, prompt: string): QuestionDraft {
  return {
    topic: parent.topic,
    concept_id: parent.concept_id,
    mode: parent.mode,
    question_text: prompt,
    question_type: 'multiple_choice',
    options: [],
    explanation: parent.explanation,
    learning_objective: prompt,
    source_type: parent.source_type,
    evidence_status: parent.evidence_status,
    evidence_ids: parent.evidence_ids,
    evidence_excerpt: parent.evidence_excerpt,
    source_reference: parent.source_reference,
    repo_full_name: parent.repo_full_name,
    repo_commit_sha: parent.repo_commit_sha,
    repo_branch: parent.repo_branch,
    generation_source: 'deterministic_fallback',
    parent_question_id: parent.id,
    follow_up_depth: correct ? 3 : (parent.follow_up_depth || 0) + 1,
    is_remediation: !correct,
    difficulty: Math.max(1, Math.min(5, parent.difficulty + (correct ? 1 : -1))),
  };
}
