import type { GoldenCase } from '../dataset';
import { pct, type CaseResult, type Metric } from '../metrics/common';
import { evaluateTopicPerformance, applyManualDifficulty } from '../../adaptive-engine/rules';
import type { TopicMastery } from '../../../types';

function baseMastery(difficulty: number): TopicMastery {
  const now = new Date().toISOString();
  return {
    id: 'eval-adaptive', user_id: 'eval', project_id: 'eval', topic: 'Adaptive',
    current_difficulty: difficulty, mastery_score: 0, correct_count: 0, incorrect_count: 0,
    consecutive_correct: 0, consecutive_incorrect: 0, accuracy: 0, attempts: 0,
    average_score: 0, total_score_sum: 0, total_time_ms: 0, average_time_ms: 0,
    confidence_sum: 0, confidence_count: 0, remediation: null, mistake_patterns: [],
    score_history: [], last_practiced_at: null, updated_at: now,
  };
}
function applyResult(m: TopicMastery, r: ReturnType<typeof evaluateTopicPerformance>): TopicMastery {
  return {
    ...m, current_difficulty: r.new_difficulty, consecutive_correct: r.new_consecutive_correct,
    consecutive_incorrect: r.new_consecutive_incorrect, correct_count: r.new_correct_count,
    incorrect_count: r.new_incorrect_count, accuracy: r.new_accuracy, mastery_score: r.new_mastery_score,
    attempts: r.new_attempts, average_score: r.new_average_score, total_score_sum: r.new_total_score_sum,
    total_time_ms: r.new_total_time_ms, average_time_ms: r.new_average_time_ms,
    confidence_sum: r.new_confidence_sum, confidence_count: r.new_confidence_count,
    remediation: r.remediation, mistake_patterns: r.mistake_patterns, score_history: r.score_history,
    last_practiced_at: r.last_practiced_at,
  };
}

/**
 * Exercises difficulty progression, remediation, ceiling clamping and manual overrides
 * across every difficulty target represented in the golden dataset.
 */
export async function runDifficultyAdaptiveEval(cases: GoldenCase[]): Promise<{ cases: CaseResult[]; metrics: Metric[] }> {
  const levels = Array.from(new Set(cases.map((c) => c.difficulty_target || 3))).sort((a, b) => a - b);
  const results: CaseResult[] = [];
  let correctTransitions = 0;
  let totalTransitions = 0;
  let bounded = 0;

  for (const level of levels) {
    // Promotion path: 3 strong correct answers
    let m = baseMastery(level);
    for (const score of [80, 85, 90]) m = applyResult(m, evaluateTopicPerformance(m, { score, isCorrect: true }));
    const promoteOk = level === 5 ? m.current_difficulty === 5 : m.current_difficulty === level + 1;
    correctTransitions += promoteOk ? 1 : 0;
    totalTransitions++;
    bounded += m.current_difficulty >= 1 && m.current_difficulty <= 5 ? 1 : 0;

    // Remediation path: 2 low-quality misses
    let r = baseMastery(level);
    r = applyResult(r, evaluateTopicPerformance(r, { score: 20, isCorrect: false }));
    r = applyResult(r, evaluateTopicPerformance(r, { score: 10, isCorrect: false }));
    const remediateOk = level === 1 ? r.current_difficulty === 1 && Boolean(r.remediation?.active) : r.current_difficulty === level - 1;
    correctTransitions += remediateOk ? 1 : 0;
    totalTransitions++;

    // Manual override bounds and streak reset
    const manual = applyManualDifficulty({ ...r, consecutive_correct: 2, consecutive_incorrect: 1 }, level);
    const manualOk = manual.current_difficulty === level && manual.consecutive_correct === 0 && manual.consecutive_incorrect === 0;
    correctTransitions += manualOk ? 1 : 0;
    totalTransitions++;

    results.push({
      caseId: `difficulty-${level}`,
      suite: 'difficulty_adaptive',
      passed: promoteOk && remediateOk && manualOk,
      metrics: [
        { name: 'promoted_difficulty', value: m.current_difficulty, unit: 'level' },
        { name: 'remediated_difficulty', value: r.current_difficulty, unit: 'level' },
      ],
      notes: [promoteOk ? '' : 'Promotion failed', remediateOk ? '' : 'Remediation failed', manualOk ? '' : 'Manual override failed'].filter(Boolean),
    });
  }

  return {
    cases: results,
    metrics: [
      { name: 'difficulty_transition_accuracy', value: pct(correctTransitions, totalTransitions), unit: '%', threshold: 100, passed: correctTransitions === totalTransitions, details: `${correctTransitions}/${totalTransitions}` },
      { name: 'difficulty_bounds_compliance', value: pct(bounded, levels.length), unit: '%', threshold: 100, passed: bounded === levels.length },
      { name: 'difficulty_levels_exercised', value: levels.length, unit: 'levels', passed: levels.length >= 4, details: levels.join(',') },
    ],
  };
}
