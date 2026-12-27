/**
 * Mock-AI quality evaluation.
 *
 * Exercises the real schema, deterministic validator, blueprint and rubric-based
 * grading pipeline with fixed offline LLM response fixtures. No network calls and
 * no live provider variance; complements (never replaces) deterministic and live
 * evaluation reports.
 */
import { pct, type CaseResult, type Metric } from '../metrics/common';
import { generatedQuestionSchema } from '../../ai/schemas';
import { validateQuestionDraft, type QuestionDraft } from '../../ai/question-generator';
import { getRouterConfig } from '../../ai/model-config';
import { BLUEPRINT_VERSION, buildQuestionBlueprint } from '../../ai/question-blueprint';
import { buildConceptMap } from '../../ai/resume-intelligence';
import { evaluateResponse } from '../../ai/evaluator';
import { syntheticProject } from '../../../../tests/helpers/shit2-projects';
import type { Project, Question } from '../../../types';

const NOW = '2026-12-26T12:00:00.000Z';

function fixtureMcq(topic: string, variant: number, format: string = 'multiple_choice'): Record<string, unknown> {
  const stems = [
    `Which documented implementation detail is directly tied to ${topic}?`,
    `For ${topic}, which statement matches the project's documented constraints?`,
    `Which evidence in the resume best supports the ${topic} decision?`,
  ];
  const base = {
    question_text: stems[variant % stems.length],
    response_format: format,
    question_type: 'multiple_choice',
    options: [
      `It is grounded in the documented ${topic} implementation.`,
      `It changes the project's ${topic} ordering without modifying throughput.`,
      `It replaces the stated ${topic} constraint with an unmeasured assumption.`,
      `It removes the ${topic} dependency while preserving the same latency.`,
    ],
    correct_option: 'A',
    explanation: `The project documents the ${topic} behavior explicitly; the alternatives contradict the stated constraints.`,
    topic,
    difficulty: 2 + (variant % 3),
    source_reference: `${topic} implementation notes`,
    source_type: 'implementation_detail',
    evidence_status: 'resume_only',
    evidence_excerpt: `Documented ${topic} behavior`,
    learning_objective: `Explain ${topic} from the documented project`,
    rubric: {
      expected_points: [
        `Connect ${topic} to the documented implementation`,
        'State a concrete trade-off or constraint from the project',
      ],
      required_concepts: [topic, 'Implementation detail'],
      common_mistakes: ['Assuming undocumented behavior'],
      numeric: null,
    },
  };
  if (format === 'open_text') {
    return {
      ...base,
      question_text: `Compare how ${topic} is applied in the documented project and defend the trade-off against a simpler alternative.`,
      question_type: 'compare_defend',
      options: [],
      correct_option: undefined,
    };
  }
  return base;
}

function toDraft(parsed: ReturnType<typeof generatedQuestionSchema.parse>): QuestionDraft {
  return {
    ...parsed,
    question_type: parsed.question_type as QuestionDraft['question_type'],
    response_format: parsed.response_format as QuestionDraft['response_format'],
    source_type: parsed.source_type as QuestionDraft['source_type'],
    evidence_status: parsed.evidence_status as QuestionDraft['evidence_status'],
  } as QuestionDraft;
}

export async function runMockAIEval(): Promise<{ cases: CaseResult[]; metrics: Metric[] }> {
  const project = syntheticProject('payments');
  const map = buildConceptMap(project, NOW);
  const blueprint = buildQuestionBlueprint({ project_id: project.id, session_id: 'mock-eval', map, questionLimit: 10, now: NOW });
  const cases: CaseResult[] = [];
  let schemaValid = 0, schemaTotal = 0, validAccepted = 0, invalidRejected = 0, mcqCount = 0;
  const history: string[] = [];

  blueprint.items.forEach((item, index) => {
    const fixture = fixtureMcq(item.topic, index, item.response_format);
    schemaTotal += 1;
    const parsed = generatedQuestionSchema.safeParse(fixture);
    if (!parsed.success) {
      cases.push({ caseId: `mock:q${index}`, suite: 'mock_ai', passed: false, metrics: [], notes: [`Schema rejected fixture: ${parsed.error.message}`] });
      return;
    }
    schemaValid += 1;
    const draft = toDraft(parsed.data);
    const check = validateQuestionDraft(draft, {
      project: project as Project, questionIndex: index, totalQuestions: 10,
      targetDifficulty: item.difficulty, blueprint: item, history: [...history],
    }, [...history]);
    if (check.ok) {
      validAccepted += 1;
      mcqCount += 1;
      history.push(draft.question_text);
    }
    cases.push({ caseId: `mock:q${index}`, suite: 'mock_ai', passed: check.ok, metrics: [], notes: check.ok ? [] : [check.reason || 'invalid draft'] });
  });

  const malformed: Array<[string, Record<string, unknown>]> = [
    ['duplicate options', { ...fixtureMcq('Idempotency', 0), options: ['A detail', 'A detail', 'Another detail', 'Final detail'] }],
    ['ambiguous option', { ...fixtureMcq('Idempotency', 0), options: ['A detail', 'All of the above', 'Another detail', 'Final detail'] }],
    ['missing answer key', { ...fixtureMcq('Idempotency', 0), correct_option: 'E' }],
    ['vague prompt', { ...fixtureMcq('Idempotency', 0), question_text: 'Brainstorm everything you know about payments.' }],
  ];
  for (const [label, bad] of malformed) {
    const parsed = generatedQuestionSchema.safeParse(bad);
    const draft = parsed.success ? toDraft(parsed.data) : (bad as unknown as QuestionDraft);
    const check = validateQuestionDraft(draft, {
      project: project as Project, questionIndex: 0, totalQuestions: 10, targetDifficulty: 2,
    }, []);
    if (!check.ok) invalidRejected += 1;
    cases.push({ caseId: `mock:reject:${label}`, suite: 'mock_ai', passed: !check.ok, metrics: [], notes: check.ok ? ['Malformed draft was not rejected'] : [] });
  }

  // Rubric grading against mocked candidate answers (offline scoring path).
  const routes = Object.values(getRouterConfig().routes);
  const allFree = routes.every((r) => [r.primary, ...r.fallbacks].every((m) => m.pricing === 'free'));
  const target = blueprint.items[0];
  const question = {
    ...toDraft(generatedQuestionSchema.parse(fixtureMcq(target.topic, 0, 'open_text'))),
    id: 'mock-q1', user_id: 'mock', project_id: project.id, session_id: 'mock-eval',
    order_index: 0, created_at: NOW,
  } as Question;
  let gradingAgreement = 0;
  const gradingSamples: Array<{ text: string; expected: string }> = [
    { text: `The project connects ${target.topic} to the documented implementation using explicit transaction boundaries and states a concrete trade-off between throughput and consistency.`, expected: 'strong' },
    { text: `${target.topic} is mentioned in the project, but the implementation detail and any trade-off are omitted.`, expected: 'adequate' },
    { text: 'Unrelated guess about frontend styling with no evidence.', expected: 'incorrect' },
  ];
  for (const sample of gradingSamples) {
    const res = await evaluateResponse({ project: project as Project, question, response: { text: sample.text } });
    if (res.verdict === sample.expected) gradingAgreement += 1;
  }

  const metrics: Metric[] = [
    { name: 'mock_ai_schema_validity', value: pct(schemaValid, schemaTotal), unit: '%', threshold: 100, passed: schemaValid === schemaTotal, details: `${schemaValid}/${schemaTotal} fixture LLM JSON responses` },
    { name: 'mock_ai_valid_draft_acceptance', value: pct(validAccepted, blueprint.items.length), unit: '%', threshold: 95, passed: pct(validAccepted, blueprint.items.length) >= 95, details: `${validAccepted}/${blueprint.items.length}` },
    { name: 'mock_ai_malformed_rejection', value: pct(invalidRejected, malformed.length), unit: '%', threshold: 100, passed: invalidRejected === malformed.length, details: `${invalidRejected}/${malformed.length}` },
    { name: 'mock_ai_mcq_ratio', value: pct(mcqCount, blueprint.items.length), unit: '%', threshold: 85, passed: pct(mcqCount, blueprint.items.length) >= 85 },
    { name: 'mock_ai_blueprint_version', value: blueprint.version === BLUEPRINT_VERSION ? 100 : 0, unit: '%', threshold: 100, passed: blueprint.version === BLUEPRINT_VERSION },
    { name: 'mock_ai_grading_agreement', value: pct(gradingAgreement, gradingSamples.length), unit: '%', threshold: 66, passed: pct(gradingAgreement, gradingSamples.length) >= 66, details: `${gradingAgreement}/${gradingSamples.length} offline rubric verdicts` },
    { name: 'mock_ai_zero_cost_policy', value: allFree ? 100 : 0, unit: '%', threshold: 100, passed: allFree, details: 'Every configured model route is free-tier' },
  ];
  return { cases, metrics };
}
