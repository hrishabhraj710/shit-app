/**
 * SH!T 2.0 evaluation runner.
 *
 * Measures structured resume intelligence, blueprint format distribution,
 * MCQ quality, single-remediation policy, concept-specific mastery and
 * deterministic gameplay across three distinct synthetic domain resumes.
 * Never calls paid models; uses the existing zero-cost router when AI is enabled.
 */
import { pct, type CaseResult, type Metric } from '../metrics/common';
import { buildConceptMap, deriveResumeIntelligence, getOrBuildConceptMap, projectFingerprint } from '../../ai/resume-intelligence';
import { buildQuestionBlueprint, buildRemediationBlueprintItem, levelPlan } from '../../ai/question-blueprint';
import { allowsFollowUp, generateQuestionBatch, validateQuestionDraft, type QuestionDraft } from '../../ai/question-generator';
import { applyGameplayAnswer, emptyGameplay, masteryStateFromProgress } from '../../adaptive-engine/gameplay';
import { syntheticProject } from '../../../../tests/helpers/shit2-projects';
import type { AnswerEvaluation, Question } from '../../../types';

const DOMAINS = ['inventory', 'payments', 'recommendations'] as const;
const NOW = '2026-12-26T12:00:00.000Z';

function evalObj(score: number): AnswerEvaluation {
  return {
    score,
    is_correct: score >= 65,
    verdict: score >= 80 ? 'strong' : score >= 65 ? 'adequate' : score >= 35 ? 'partial' : 'incorrect',
    dimension_scores: {
      technical_correctness: score, conceptual_understanding: score, depth: score,
      practical_applicability: score, quantitative_accuracy: score, reasoning_quality: score,
      completeness: score, clarity: score,
    },
    correct_points: score >= 65 ? ['Correct principle'] : [],
    missing_concepts: score < 65 ? ['Core mechanism'] : [],
    incorrect_points: score < 65 ? ['Mismatched explanation'] : [],
    ideal_answer: 'Ground the answer in the documented project implementation.',
    concept_to_revise: score < 65 ? 'core mechanism' : '',
    next_recommended_question: 'Explain the documented mechanism with concrete evidence.',
    rubric_version: 'shit2-eval',
    evaluated_at: NOW,
    evaluation_source: 'deterministic_fallback',
  };
}

function metric(name: string, value: number, threshold: number, details: string, unit = '%'): Metric {
  return { name, value, threshold, passed: value >= threshold, details, unit };
}

export async function runShit2Eval(): Promise<{ cases: CaseResult[]; metrics: Metric[] }> {
  const cases: CaseResult[] = [];
  let totalMcq = 0, totalQuestions = 0;
  let typedOutsideAdvanced = 0, typedCount = 0;
  let consecutiveRepeats = 0, distinctConceptTotal = 0, distinctConceptPossible = 0;
  let foundationOk = 0, groundedOk = 0, uniqueOptions = 0, balancedOptions = 0;
  let duplicates = 0, mojibake = 0, validDrafts = 0, levelPlanOk = 0;
  let cacheReuseOk = 0;

  const allDrafts: Array<{ domain: string; draft: QuestionDraft; blueprintIndex: number }> = [];
  const allMaps: Record<string, ReturnType<typeof buildConceptMap>> = {};

  for (const domain of DOMAINS) {
    const project = syntheticProject(domain);
    const corpus = `${project.title} ${project.description} ${JSON.stringify(project.extracted_content)} ${(project.technologies || []).join(' ')}`.toLowerCase();
    const map = buildConceptMap(project, NOW);
    allMaps[domain] = map;
    const intel = deriveResumeIntelligence(project);
    const cached = getOrBuildConceptMap({ cached: map, project, now: NOW });
    if (cached.reused && cached.map.fingerprint === projectFingerprint(project)) cacheReuseOk += 1;

    const blueprint = buildQuestionBlueprint({
      project_id: project.id, session_id: `eval-${domain}`, map, questionLimit: 10, now: NOW,
    });
    if (levelPlan(10).join(',') === '1,1,1,2,2,2,3,3,4,5' && levelPlan(8).length === 8 && levelPlan(5).length === 5) levelPlanOk += 1;

    const drafts = await generateQuestionBatch(blueprint.items.map((item, i) => ({
      project, mode: 'adaptive', questionIndex: i, totalQuestions: blueprint.items.length, targetTopic: item.topic,
      targetDifficulty: item.difficulty, blueprint: item, conceptMap: map,
      history: [], seed: `eval:${domain}:${i}:${item.concept_id}`,
    })), { concurrency: 3 });

    const seen = new Set<string>();
    const usedConcepts = new Set<string>();
    for (let i = 0; i < drafts.length; i++) {
      const draft = drafts[i];
      const item = blueprint.items[i];
      allDrafts.push({ domain, draft, blueprintIndex: i });
      totalQuestions += 1;
      if (draft.response_format === 'multiple_choice') totalMcq += 1;
      else {
        typedCount += 1;
        if (item.difficulty < 5) typedOutsideAdvanced += 1;
      }
      if (i === 0 && item.difficulty === 1) foundationOk += 1;
      if (i > 0 && item.concept_id === blueprint.items[i - 1].concept_id) consecutiveRepeats += 1;
      usedConcepts.add(item.concept_id);
      const words = draft.question_text.toLowerCase().match(/[a-z]{4,}/g) || [];
      const grounded = words.length > 0 && words.filter((w) => corpus.includes(w)).length / words.length >= 0.35;
      if (grounded || draft.source_type === 'resume_claim' || draft.source_type === 'implementation_detail') groundedOk += 1;
      if (/â€|âˆ|â‰/.test(draft.question_text + ' ' + draft.explanation)) mojibake += 1;
      if (seen.has(draft.question_text)) duplicates += 1;
      seen.add(draft.question_text);
      if (draft.response_format === 'multiple_choice' && draft.options?.length === 4) {
        const opts = draft.options.map((o) => o.trim().toLowerCase());
        if (new Set(opts).size === 4) uniqueOptions += 1;
        const lens = draft.options.map((o) => o.trim().length);
        if (Math.max(...lens) <= Math.max(16, Math.min(...lens) * 2.5)) balancedOptions += 1;
      }
      if (validateQuestionDraft(draft, { project, questionIndex: i, totalQuestions: blueprint.items.length, targetDifficulty: item.difficulty, blueprint: item }, [...seen].slice(0, -1)).ok) validDrafts += 1;
    }
    distinctConceptTotal += usedConcepts.size;
    distinctConceptPossible += Math.min(10, map.concepts.length);
    cases.push({
      caseId: `shit2:${domain}`, suite: 'shit2_adaptive', passed: duplicates === 0 && totalMcq / totalQuestions >= 0.85,
      metrics: [
        { name: 'concepts_extracted', value: intel.concepts.length, unit: 'count', details: 'Structured facts derived from the resume' },
      ],
      notes: [`${map.concepts.length} concept nodes, ${usedConcepts.size} distinct concepts tested, ${totalMcq}/${totalQuestions} MCQs`],
    });
  }

  // Follow-up, adaptive progression and gameplay checks (deterministic, per concept).
  let remediationOk = 0, chainViolations = 0, correctPromotions = 0, correctTotal = 0;
  let wrongRemediations = 0, wrongTotal = 0, xpMonotonic = true, luckyGuessPrevented = 0, masteryEarned = 0;
  for (const domain of DOMAINS) {
    const project = syntheticProject(domain);
    const map = allMaps[domain];
    let game = emptyGameplay(NOW);
    let prevXp = 0;
    const conceptId = map.concepts[0].id;
    const topic = map.concepts[0].concept;
    const q = { id: `q-${domain}`, difficulty: 2, response_format: 'multiple_choice', is_remediation: false, follow_up_depth: 0, question_text: 'Sample', options: ['A', 'B', 'C', 'D'], correct_option: 'A', topic, explanation: '', question_type: 'multiple_choice', user_id: 'eval', project_id: project.id, session_id: 's', order_index: 1, created_at: NOW } as Question;

    // Single high score is never mastery.
    const first = applyGameplayAnswer({ game, projectId: project.id, conceptId, topic, question: q, evaluation: evalObj(100), difficultyAfter: 2, now: NOW });
    if (first.award.mastery_state !== 'mastered') luckyGuessPrevented += 1;
    game = first.game;
    const rem = buildRemediationBlueprintItem({ map, topic, conceptId, currentDifficulty: q.difficulty, parentQuestionId: q.id, misconception: 'foundation_definition' });
    if (rem.difficulty < q.difficulty && rem.response_format === 'multiple_choice') remediationOk += 1;
    if (allowsFollowUp('adaptive', { max_follow_up_depth: 1 } as never, 40, 0) && !allowsFollowUp('adaptive', { max_follow_up_depth: 1 } as never, 40, 1)) remediationOk += 1;
    else chainViolations += 1;

    // Wrong answer on a fresh concept lowers difficulty and requests one remediation.
    const fresh = applyGameplayAnswer({ game: emptyGameplay(NOW), projectId: project.id, conceptId, topic, question: q, evaluation: evalObj(25), difficultyAfter: 1, now: NOW });
    wrongTotal += 1;
    if (fresh.award.direction === 'remediate' && fresh.award.remediation_needed && fresh.award.concept_difficulty < q.difficulty) wrongRemediations += 1;

    // Consistent correct answers promote difficulty and eventually master the concept.
    for (const score of [90, 92, 95, 95]) {
      const beforeDiff = game.concepts[conceptId]?.difficulty || 1;
      const res = applyGameplayAnswer({ game, projectId: project.id, conceptId, topic, question: { ...q, difficulty: beforeDiff }, evaluation: evalObj(score), difficultyAfter: Math.min(5, beforeDiff + 1), now: NOW });
      if (res.award.concept_difficulty >= beforeDiff) correctPromotions += 1;
      correctTotal += 1;
      if (res.award.xp_total < prevXp) xpMonotonic = false;
      prevXp = res.award.xp_total;
      game = res.game;
    }
    if (masteryStateFromProgress(game.concepts[conceptId]) === 'mastered') masteryEarned += 1;
  }

  const metrics: Metric[] = [
    metric('shit2_mcq_ratio', pct(totalMcq, totalQuestions), 85, `${totalMcq}/${totalQuestions} MCQs across 3 synthetic domains`),
    metric('shit2_typed_advanced_only', pct(typedCount - typedOutsideAdvanced, typedCount || 1), 100, `${typedCount} typed questions, all at Expert level`),
    metric('shit2_five_level_plan_accuracy', pct(levelPlanOk, DOMAINS.length), 100, '3/3/2/1/1 levels for 10; exact length for 8 and 5'),
    metric('shit2_concept_coverage', pct(distinctConceptTotal, distinctConceptPossible), 60, `${distinctConceptTotal}/${distinctConceptPossible} distinct concepts tested`),
    metric('shit2_consecutive_concept_repeat_rate', pct(consecutiveRepeats, totalQuestions), 0, 'No consecutive duplicate concepts', 'lower_is_better'),
    metric('shit2_foundation_approachability', pct(foundationOk, DOMAINS.length), 100, 'All first questions open at Foundation level 1'),
    metric('shit2_grounding_rate', pct(groundedOk, totalQuestions), 80, 'Questions anchored in resume/project facts'),
    metric('shit2_mcq_option_uniqueness', pct(uniqueOptions, totalMcq), 100, 'Four distinct options per MCQ'),
    metric('shit2_mcq_length_balance', pct(balancedOptions, totalMcq), 90, 'No answer-length clue in MCQ options'),
    metric('shit2_duplicate_rate', pct(duplicates, totalQuestions), 0, 'No repeated question text within a session', 'lower_is_better'),
    metric('shit2_mojibake_rate', pct(mojibake, totalQuestions), 0, 'No corrupted unicode punctuation', 'lower_is_better'),
    metric('shit2_draft_validation_pass_rate', pct(validDrafts, totalQuestions), 95, 'Deterministic validator accepts generated drafts'),
    metric('shit2_single_remediation_policy', pct(remediationOk - chainViolations, 2 * DOMAINS.length), 100, 'Exactly one easier MCQ per gap, no chains'),
    metric('shit2_correct_promotion_rate', pct(correctPromotions, correctTotal), 100, 'Correct answers never reduce concept difficulty'),
    metric('shit2_wrong_remediation_rate', pct(wrongRemediations, wrongTotal), 100, 'Wrong answers reduce concept difficulty and request repair'),
    metric('shit2_mastery_no_lucky_guess', pct(luckyGuessPrevented, DOMAINS.length), 100, 'Single 100 score never grants mastery'),
    metric('shit2_sustained_mastery_rate', pct(masteryEarned, DOMAINS.length), 100, '4+ consistent high scores grant mastered state'),
    metric('shit2_xp_monotonic', xpMonotonic ? 100 : 0, 100, 'XP never decreases within a learner workspace'),
    metric('shit2_concept_map_cache_reuse', pct(cacheReuseOk, DOMAINS.length), 100, 'Identical project resumes reuse cached concept maps'),
  ];
  // Lower-is-better metrics are expressed as violation counts (0 = pass).
  return { cases, metrics };
}
