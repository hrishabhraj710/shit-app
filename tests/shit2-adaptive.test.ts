import { describe, expect, it } from 'vitest';
import { syntheticProject } from './helpers/shit2-projects';
import { buildConceptMap, deriveResumeIntelligence, getOrBuildConceptMap, projectFingerprint } from '@/lib/ai/resume-intelligence';
import {
  BLUEPRINT_VERSION, TARGET_MCQ_RATIO, buildQuestionBlueprint, buildRemediationBlueprintItem,
  levelPlan, rotateConcepts,
} from '@/lib/ai/question-blueprint';
import {
  ACHIEVEMENTS, applyGameplayAnswer, classifyMisconception, emptyGameplay,
  masteryStateFromProgress, normalizeGameplay, recommendNextChallenge,
} from '@/lib/adaptive-engine/gameplay';
import {
  allowsFollowUp, buildFallbackQuestion, chooseQuestionType, chooseResponseFormat,
  generateQuestionBatch, validateQuestionDraft, type QuestionDraft,
} from '@/lib/ai/question-generator';
import type { AnswerEvaluation, Question, TopicMastery } from '@/types';

const NOW = '2026-12-26T12:00:00.000Z';

function evaluation(score: number, overrides: Partial<AnswerEvaluation> = {}): AnswerEvaluation {
  return {
    score,
    is_correct: score >= 65,
    verdict: score >= 80 ? 'strong' : score >= 65 ? 'adequate' : score >= 35 ? 'partial' : 'incorrect',
    dimension_scores: {
      technical_correctness: score, conceptual_understanding: score, depth: score,
      practical_applicability: score, quantitative_accuracy: score, reasoning_quality: score,
      completeness: score, clarity: score,
    },
    correct_points: score >= 65 ? ['Correct concept identified'] : [],
    missing_concepts: score < 65 ? ['Key mechanism'] : [],
    incorrect_points: score < 65 ? ['Confused mechanism'] : [],
    ideal_answer: 'Reference the documented implementation and explain the core mechanism.',
    concept_to_revise: score < 65 ? 'core mechanism' : '',
    next_recommended_question: 'Explain the core mechanism with a documented example.',
    rubric_version: 'shit2-test',
    evaluated_at: NOW,
    evaluation_source: 'deterministic_fallback',
    ...overrides,
  };
}

function fallbackQuestion(overrides: Partial<Question> = {}): Question {
  const project = syntheticProject('inventory');
  const draft = buildFallbackQuestion({
    project,
    mode: 'adaptive',
    questionIndex: 0,
    totalQuestions: 10,
    targetTopic: 'Safety stock',
    targetDifficulty: 2,
    history: [],
    seed: 'unit:q1',
  });
  return {
    ...draft,
    id: 'q-1',
    user_id: 'u-1',
    project_id: project.id,
    session_id: 's-1',
    order_index: 1,
    created_at: NOW,
    ...overrides,
  };
}

describe('SH!T 2.0 Stage A/B: structured resume intelligence and concept maps', () => {
  it('derives facts strictly from three distinct synthetic domain resumes', () => {
    for (const domain of ['inventory', 'payments', 'recommendations'] as const) {
      const project = syntheticProject(domain);
      const intel = deriveResumeIntelligence(project);
      expect(intel.concepts.length).toBeGreaterThanOrEqual(3);
      expect(intel.implementation_details.length).toBeGreaterThanOrEqual(3);
      expect(intel.quantitative_claims.length).toBeGreaterThanOrEqual(1);
    }
    expect(deriveResumeIntelligence(syntheticProject('payments')).concepts).toContain('Idempotency');
    expect(deriveResumeIntelligence(syntheticProject('inventory')).quantitative_claims[0]).toContain('32%');
  });

  it('builds deterministic linked concept graphs with prerequisites and roles', () => {
    const project = syntheticProject('payments');
    const map = buildConceptMap(project, NOW);
    expect(map.project_id).toBe(project.id);
    expect(map.fingerprint).toBe(projectFingerprint(project));
    expect(map.concepts.length).toBeGreaterThan(5);
    expect(map.concepts.every((c) => c.learning_objective.length > 10)).toBe(true);
    expect(map.concepts.some((c) => c.role === 'fundamental')).toBe(true);
    expect(map.concepts.some((c) => c.role === 'implementation' || c.role === 'optimization')).toBe(true);
    expect(map.concepts.some((c) => c.prerequisite_ids.length > 0)).toBe(true);
  });

  it('reuses cached concept maps when the project corpus is unchanged and overlays live mastery', () => {
    const project = syntheticProject('inventory');
    const cached = buildConceptMap(project, NOW);
    const masteries: TopicMastery[] = [{
      id: 'tm-safety', user_id: 'u-1', project_id: project.id, topic: 'Safety stock', attempts: 6,
      correct_count: 5, incorrect_count: 1, accuracy: 83, average_score: 86, current_difficulty: 4,
      mastery_score: 88, total_time_ms: 12000, average_time_ms: 2000, last_practiced_at: NOW,
      consecutive_correct: 3, consecutive_incorrect: 0, remediation: null,
      score_history: [], mistake_patterns: [], confidence_sum: 0, confidence_count: 0,
      updated_at: NOW,
    }];
    const first = getOrBuildConceptMap({ cached, project, masteries, now: NOW });
    expect(first.reused).toBe(true);
    expect(first.map.concepts.some((c) => c.mastery_state === 'proficient')).toBe(true);

    const edited = { ...project, description: `${project.description} Added new architecture constraint.` };
    const second = getOrBuildConceptMap({ cached, project: edited, now: NOW });
    expect(second.reused).toBe(false);
    expect(second.map.fingerprint).not.toBe(cached.fingerprint);
  });
});

describe('SH!T 2.0 Stage C: blueprint, five-level plan, MCQ ratio and concept rotation', () => {
  it('plans 3/3/2/1/1 levels for 10 questions and 85%+ MCQ overall', () => {
    const project = syntheticProject('payments');
    const map = buildConceptMap(project, NOW);
    const bp = buildQuestionBlueprint({
      project_id: project.id, session_id: 's-1', map, questionLimit: 10, now: NOW,
    });
    expect(bp.version).toBe(BLUEPRINT_VERSION);
    expect(levelPlan(10)).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 4, 5]);
    expect(bp.items).toHaveLength(10);
    expect(bp.items[0].difficulty).toBe(1);
    expect(bp.items[9].difficulty).toBe(5);
    const mcq = bp.items.filter((i) => i.response_format === 'multiple_choice').length;
    expect(mcq / bp.items.length).toBeGreaterThanOrEqual(TARGET_MCQ_RATIO);
    expect(bp.mcq_ratio_target).toBeGreaterThanOrEqual(TARGET_MCQ_RATIO);
    // Typed answers appear only at the final Expert slot.
    expect(bp.items.slice(0, 9).every((i) => i.response_format === 'multiple_choice')).toBe(true);
    // No consecutive concept repeat, max 2 uses per concept.
    const counts = new Map<string, number>();
    for (let i = 0; i < bp.items.length; i++) {
      counts.set(bp.items[i].concept_id, (counts.get(bp.items[i].concept_id) || 0) + 1);
      if (i > 0) expect(bp.items[i].concept_id).not.toBe(bp.items[i - 1].concept_id);
    }
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(2);
  });

  it('keeps Foundation approachable for unseen concepts and respects manual level', () => {
    const project = syntheticProject('recommendations');
    const map = buildConceptMap(project, NOW);
    const bp = buildQuestionBlueprint({
      project_id: project.id, session_id: 's-2', map, questionLimit: 8, now: NOW,
    });
    expect(bp.items[0].difficulty).toBe(1);
    expect(bp.items.filter((i) => i.response_format === 'multiple_choice').length / 8).toBeGreaterThanOrEqual(TARGET_MCQ_RATIO);
    const manual = buildQuestionBlueprint({
      project_id: project.id, session_id: 's-3', map, questionLimit: 5, manualLevel: 4, now: NOW,
    });
    expect(manual.items.every((i) => i.difficulty === 4)).toBe(true);
    expect(rotateConcepts(map, 6, 'Cold start')[0]).toBe(map.concepts.find((c) => c.concept === 'Cold start')?.id);
  });

  it('creates exactly one easier MCQ remediation on the same concept or prerequisite', () => {
    const project = syntheticProject('payments');
    const map = buildConceptMap(project, NOW);
    const node = map.concepts.find((c) => c.prerequisite_ids.length > 0)!;
    const rem = buildRemediationBlueprintItem({
      map, topic: node.topic, conceptId: node.id, currentDifficulty: 4,
      parentQuestionId: 'q-parent', misconception: 'transaction isolation',
    });
    expect(rem.difficulty).toBe(3);
    expect(rem.response_format).toBe('multiple_choice');
    expect(rem.remediation_for).toBe('q-parent');
    expect(rem.learning_objective).toContain('transaction isolation');
    expect(rem.concept_id).toBe(node.id);
  });
});

describe('SH!T 2.0 gameplay: XP, streaks, achievements, concept-specific mastery', () => {
  it('exposes transparent mastery thresholds and never marks a lucky guess mastered', () => {
    expect(masteryStateFromProgress(null)).toBe('unseen');
    expect(masteryStateFromProgress({ attempts: 1, correct: 1, confidence: 100, streak: 1, difficulty: 5 })).toBe('unseen');
    expect(masteryStateFromProgress({ attempts: 4, correct: 4, confidence: 90, streak: 4, difficulty: 4 })).toBe('mastered');
    expect(masteryStateFromProgress({ attempts: 4, correct: 3, confidence: 75, streak: 2, difficulty: 3 })).toBe('proficient');
    expect(masteryStateFromProgress({ attempts: 3, correct: 2, confidence: 60, streak: 0, difficulty: 2 })).toBe('developing');
    expect(masteryStateFromProgress({ attempts: 3, correct: 1, confidence: 20, streak: 0, difficulty: 1 })).toBe('learning');
  });

  it('awards difficulty-scaled XP, preserves best streak, and promotes only with consistent evidence', () => {
    const q = fallbackQuestion({ difficulty: 2, concept_id: 'c-idempotency' });
    let { game, award } = applyGameplayAnswer({
      game: emptyGameplay(NOW), projectId: 'proj-payments',
      conceptId: 'c-idempotency', topic: 'Idempotency', question: q,
      evaluation: evaluation(90), difficultyAfter: 2, now: NOW,
    });
    expect(award.xp_gained).toBeGreaterThan(40);
    expect(award.correct_answer_streak).toBe(1);
    expect(award.direction).toBe('maintain');

    ({ game, award } = applyGameplayAnswer({
      game, projectId: 'proj-payments', conceptId: 'c-idempotency', topic: 'Idempotency',
      question: q, evaluation: evaluation(92), difficultyAfter: 3, now: NOW,
    }));
    expect(award.direction).toBe('promote');
    expect(award.concept_difficulty).toBe(3);
    expect(game.concepts['c-idempotency'].state).toBe('developing');

    for (let i = 0; i < 3; i++) {
      ({ game, award } = applyGameplayAnswer({
        game, projectId: 'proj-payments', conceptId: 'c-idempotency', topic: 'Idempotency',
        question: fallbackQuestion({ difficulty: 3, concept_id: 'c-idempotency' }),
        evaluation: evaluation(95), difficultyAfter: 4, now: NOW,
      }));
    }
    expect(game.concepts['c-idempotency'].state).toBe('mastered');
    expect(game.achievements).toContain('concept_conqueror');
    expect(game.achievements).toContain('five_in_a_row');
    expect(recommendNextChallenge(game, 'Payments Ledger API')).toBeTruthy();

    // A single mistake halves long streaks, never erases best streak or global progress.
    const beforeBest = game.best_correct_answer_streak;
    ({ game, award } = applyGameplayAnswer({
      game, projectId: 'proj-payments', conceptId: 'c-idempotency', topic: 'Idempotency',
      question: fallbackQuestion({ difficulty: 4, concept_id: 'c-idempotency' }),
      evaluation: evaluation(20), difficultyAfter: 1, now: NOW,
    }));
    expect(game.best_correct_answer_streak).toBe(beforeBest);
    expect(award.correct_answer_streak).toBe(Math.floor(beforeBest / 2));
    expect(award.misconception).toBeTruthy();
  });

  it('reduces difficulty only on the missed concept and normalizes legacy gameplay safely', () => {
    const q = fallbackQuestion({ difficulty: 4, concept_id: 'c-a' });
    const { game, award } = applyGameplayAnswer({
      game: emptyGameplay(NOW), projectId: 'proj-payments',
      conceptId: 'c-a', topic: 'Idempotency', question: q,
      evaluation: evaluation(30, { concept_to_revise: 'calculation of throughput', missing_concepts: ['metric'] }),
      difficultyAfter: 1, now: NOW,
    });
    expect(award.direction).toBe('remediate');
    expect(award.misconception).toBe('quantitative_reasoning');
    expect(game.concepts['c-a'].difficulty).toBe(3);
    expect(game.concepts['c-b']).toBeUndefined();
    expect(classifyMisconception(evaluation(20), fallbackQuestion({ difficulty: 4 }))).toBe('tradeoff_judgment');
    expect(normalizeGameplay(null, NOW).xp_total).toBe(0);
    expect(Object.keys(ACHIEVEMENTS).length).toBeGreaterThanOrEqual(6);
  });
});

describe('SH!T 2.0 Stage D/E: MCQ-first generation, validation and bounded batch', () => {
  it('forces MCQ for blueprint slots and Foundation/Application levels', () => {
    const project = syntheticProject('inventory');
    const ctx = { project, questionIndex: 0, totalQuestions: 10, targetDifficulty: 1, history: [] };
    expect(chooseQuestionType(ctx)).toBe('multiple_choice');
    expect(chooseResponseFormat('open_ended', ctx)).toBe('multiple_choice');
    expect(chooseResponseFormat('open_ended', { ...ctx, targetDifficulty: 2 })).toBe('multiple_choice');
    expect(chooseResponseFormat('multiple_choice', {
      ...ctx, targetDifficulty: 5,
      blueprint: {
        order_index: 10, concept_id: 'c-1', topic: 'Safety stock', difficulty: 5,
        response_format: 'multiple_choice', question_type: 'multiple_choice',
        learning_objective: 'Evaluate', remediation_for: null,
      },
    })).toBe('multiple_choice');
  });

  it('builds grounded 4-option MCQs with unique balanced options and no mojibake', () => {
    const project = syntheticProject('payments');
    const draft = buildFallbackQuestion({
      project, mode: 'adaptive', questionIndex: 0, totalQuestions: 10, targetTopic: 'Idempotency',
      targetDifficulty: 2, history: [], seed: 'mcq:1',
    });
    expect(draft.response_format).toBe('multiple_choice');
    expect(draft.options).toHaveLength(4);
    expect(new Set(draft.options!.map((o) => o.toLowerCase())).size).toBe(4);
    expect(['A', 'B', 'C', 'D']).toContain(draft.correct_option);
    expect(draft.generation_source).toBe('deterministic_fallback');
    expect(draft.question_text).not.toMatch(/â€|âˆ|â‰/);
    expect(validateQuestionDraft(draft, { project, questionIndex: 0, totalQuestions: 10, targetDifficulty: 2 }, []).ok).toBe(true);
  });

  it('rejects invalid drafts: duplicates, length clues, ambiguous options, vague prompts', () => {
    const project = syntheticProject('inventory');
    const ctx = { project, questionIndex: 0, totalQuestions: 10, targetDifficulty: 2, history: ['Existing question about safety stock?'] };
    const valid = {
      question_text: 'Which statement explains why safety stock is computed from lead time variability?',
      options: [
        'It buffers demand during lead time variability.',
        'It sets the reorder point from supplier lead time.',
        'It estimates carrying cost for slow-moving SKUs.',
        'It replaces the forecast with a fixed order quantity.',
      ],
      correct_option: 'A' as const,
      response_format: 'multiple_choice' as const,
      explanation: 'Safety stock protects against variability in demand during lead time.',
      topic: 'Safety stock', difficulty: 2, question_type: 'multiple_choice' as const,
      source_type: 'implementation_detail' as const, evidence_status: 'resume_only' as const,
      learning_objective: 'Explain safety stock.', rubric: { expected_points: ['Lead time variability'], required_concepts: ['Safety stock'], misconception_tags: [] },
    };
    expect(validateQuestionDraft(valid, ctx).ok).toBe(true);
    expect(validateQuestionDraft(valid, { ...ctx, history: [valid.question_text] }).reason).toBe('duplicate question');
    expect(validateQuestionDraft({ ...valid, options: ['a', 'b', 'c'] }, ctx).reason).toBe('MCQ requires four options');
    expect(validateQuestionDraft({ ...valid, options: [valid.options[0], valid.options[0], valid.options[1], valid.options[2]] }, ctx).reason).toBe('duplicate options');
    expect(validateQuestionDraft({ ...valid, options: [valid.options[0], 'All of the above', valid.options[1], valid.options[2]] }, ctx).reason).toBe('ambiguous option');
    expect(validateQuestionDraft({ ...valid, options: ['Short', 'A much longer answer with many words explaining a different mechanism in detail.', valid.options[1], valid.options[2]] }, ctx).reason).toBe('option length clue');
    expect(validateQuestionDraft({ ...valid, question_text: 'Brainstorm everything you know about inventory.' }, ctx).reason).toBe('vague brainstorming prompt');
    expect(validateQuestionDraft({ ...valid, blueprint_objective: 'x' }, ctx).ok).toBe(true);
  });

  it('generates a bounded parallel batch honoring blueprint formats and deduplicating', async () => {
    const project = syntheticProject('recommendations');
    const map = buildConceptMap(project, NOW);
    const blueprint = buildQuestionBlueprint({
      project_id: project.id, session_id: 's-batch', map, questionLimit: 5, now: NOW,
    });
    const drafts = await generateQuestionBatch(blueprint.items.map((item, i) => ({
      project, mode: 'adaptive', questionIndex: i, totalQuestions: blueprint.items.length, targetTopic: item.topic,
      targetDifficulty: item.difficulty, blueprint: item, history: [], seed: `batch:${i}`,
    })), { concurrency: 3 });
    expect(drafts).toHaveLength(5);
    expect(drafts.filter((d) => d.response_format === 'multiple_choice').length / 5).toBeGreaterThanOrEqual(TARGET_MCQ_RATIO);
    expect(new Set(drafts.map((d) => d.question_text)).size).toBe(5);
    expect(drafts.every((d, i) => d.response_format === blueprint.items[i].response_format)).toBe(true);
    expect(allowsFollowUp('adaptive', { max_follow_up_depth: 5 } as never, 40, 0)).toBe(true);
    expect(allowsFollowUp('adaptive', { max_follow_up_depth: 5 } as never, 40, 1)).toBe(false);
    expect(allowsFollowUp('adaptive', { max_follow_up_depth: 5 } as never, 90, 0)).toBe(false);
  });
});
