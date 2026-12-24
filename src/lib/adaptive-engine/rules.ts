import type { ConfidenceLevel, TopicMastery } from '@/types';
import {
  DifficultyEvaluationInput,
  DifficultyEvaluationResult,
  LEVELS,
  LEVEL_NAMES,
} from './types';

export { LEVELS, LEVEL_NAMES };
export type { DifficultyEvaluationInput, DifficultyEvaluationResult };

const SCORE_CORRECT_THRESHOLD = 65;
// Strong-score threshold reserved for future confidence-weighted promotion.
const LOW_SCORE_THRESHOLD = 50;
const PROMOTE_AFTER_CORRECT = 3;
const REMEDIATE_AFTER_INCORRECT = 2;
const REMEDIATION_EXIT_STREAK = 2;

function emptyMastery(current: Partial<TopicMastery>, now: string): TopicMastery {
  return {
    id: current.id || `tm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    user_id: current.user_id || '',
    project_id: current.project_id || '',
    topic: current.topic || 'General',
    current_difficulty: Math.min(5, Math.max(1, current.current_difficulty || 1)),
    mastery_score: current.mastery_score || 0,
    correct_count: current.correct_count || 0,
    incorrect_count: current.incorrect_count || 0,
    consecutive_correct: current.consecutive_correct || 0,
    consecutive_incorrect: current.consecutive_incorrect || 0,
    accuracy: current.accuracy || 0,
    attempts: current.attempts ?? ((current.correct_count || 0) + (current.incorrect_count || 0)),
    total_score_sum: current.total_score_sum || 0,
    average_score: current.average_score || 0,
    total_time_ms: current.total_time_ms || 0,
    average_time_ms: current.average_time_ms || 0,
    confidence_sum: current.confidence_sum || 0,
    confidence_count: current.confidence_count || 0,
    remediation: current.remediation || null,
    mistake_patterns: current.mistake_patterns || [],
    score_history: current.score_history || [],
    last_practiced_at: current.last_practiced_at || null,
    updated_at: current.updated_at || now,
  };
}

export function evaluateTopicPerformance(
  current: Partial<TopicMastery>,
  isCorrectOrInput: boolean | DifficultyEvaluationInput
): DifficultyEvaluationResult {
  const input: DifficultyEvaluationInput =
    typeof isCorrectOrInput === 'boolean'
      ? { score: isCorrectOrInput ? 100 : 0, isCorrect: isCorrectOrInput }
      : isCorrectOrInput;

  const now = input.now || new Date().toISOString();
  const base = emptyMastery(current, now);
  const currentDiff = base.current_difficulty;
  const score = Math.max(0, Math.min(100, Math.round(input.score)));
  const passed =
    typeof input.isCorrect === 'boolean' ? input.isCorrect : score >= SCORE_CORRECT_THRESHOLD;

  const prevCorrect = base.correct_count;
  const prevIncorrect = base.incorrect_count;
  const prevTotal = prevCorrect + prevIncorrect;
  const prevScoreSum = base.total_score_sum || (base.average_score || 0) * prevTotal;
  const prevTimeSum = base.total_time_ms || 0;

  const new_correct_count = passed ? prevCorrect + 1 : prevCorrect;
  const new_incorrect_count = !passed ? prevIncorrect + 1 : prevIncorrect;
  const totalAttempts = new_correct_count + new_incorrect_count;
  const new_accuracy =
    totalAttempts > 0 ? Math.round((new_correct_count / totalAttempts) * 100) : 0;
  const new_score_sum = prevScoreSum + score;
  const new_average_score = totalAttempts > 0 ? Math.round(new_score_sum / totalAttempts) : 0;

  let new_consecutive_correct = passed ? base.consecutive_correct + 1 : 0;
  let new_consecutive_incorrect = !passed ? base.consecutive_incorrect + 1 : 0;

  let new_difficulty = currentDiff;
  let direction: DifficultyEvaluationResult['direction'] = 'maintained';
  let reason = passed
    ? `Correct answer recorded (${new_consecutive_correct}/${PROMOTE_AFTER_CORRECT} toward the next level).`
    : 'Incorrect answer recorded. Review the explanation before attempting a similar question.';

  let remediation = base.remediation ? { ...base.remediation } : null;

  if (passed) {
    if (remediation?.active) {
      remediation.strong_streak = (remediation.strong_streak || 0) + 1;
      if (remediation.strong_streak >= REMEDIATION_EXIT_STREAK) {
        if (new_difficulty < remediation.original_difficulty && new_difficulty < 5) {
          new_difficulty += 1;
          direction = 'promoted';
          remediation.strong_streak = 0;
          if (new_difficulty >= remediation.original_difficulty) {
            remediation.active = false;
            reason = `Remediation complete. Returned to Level ${new_difficulty}.`;
          } else {
            reason = `Prerequisite demonstrated. Stepping back up to Level ${new_difficulty}.`;
          }
        } else {
          remediation.active = false;
          direction = 'remediation_complete';
          reason = `Remediation complete. You are ready to continue at Level ${new_difficulty}.`;
        }
      } else {
        direction = 'remediation_active';
        reason = `Remedial reinforcement in progress (${remediation.strong_streak}/${REMEDIATION_EXIT_STREAK} strong answers).`;
      }
    } else if (
      new_consecutive_correct >= PROMOTE_AFTER_CORRECT &&
      currentDiff < 5
    ) {
      new_difficulty = currentDiff + 1;
      direction = 'promoted';
      new_consecutive_correct = 0;
      new_consecutive_incorrect = 0;
      reason = `Mastery demonstrated with ${PROMOTE_AFTER_CORRECT} consecutive correct answers. Promoted to Level ${new_difficulty} (${LEVEL_NAMES[new_difficulty]}).`;
    }
  } else {
    const lowQuality = score < LOW_SCORE_THRESHOLD;
    if (new_consecutive_incorrect >= REMEDIATE_AFTER_INCORRECT && (lowQuality || remediation?.active)) {
      const prerequisite =
        input.missingConcept || input.concept || remediation?.prerequisite || base.topic;
      if (!remediation?.active) {
        remediation = {
          active: true,
          original_difficulty: currentDiff,
          prerequisite,
          reason: `Two consecutive misses in ${base.topic}. Rebuilding the prerequisite "${prerequisite}" in simpler terms.`,
          started_at: now,
          strong_streak: 0,
        };
        if (currentDiff > 1) {
          new_difficulty = currentDiff - 1;
          direction = 'remediated';
          reason = `Knowledge gap in ${base.topic}. Remediating to Level ${new_difficulty} (${LEVEL_NAMES[new_difficulty]}) with a prerequisite question on "${prerequisite}".`;
        } else {
          direction = 'remediation_active';
          reason = `Repeated gap in ${base.topic}. Staying at Level 1 and rebuilding the prerequisite "${prerequisite}" from first principles.`;
        }
        new_consecutive_incorrect = 0;
      } else {
        remediation.prerequisite = prerequisite;
        direction = 'remediation_active';
        reason = `Still building the prerequisite "${prerequisite}". Focus on the simpler explanation before returning to Level ${remediation.original_difficulty}.`;
        new_consecutive_incorrect = 0;
      }
    }
  }

  const difficultyWeight = (new_difficulty / 5) * 50;
  const accuracyWeight = (new_accuracy / 100) * 20;
  const qualityWeight = (new_average_score / 100) * 30;
  const new_mastery_score = Math.min(
    100,
    Math.round(difficultyWeight + accuracyWeight + qualityWeight)
  );

  const new_total_time = prevTimeSum + Math.max(0, input.timeMs || 0);
  const new_average_time =
    totalAttempts > 0 ? Math.round(new_total_time / totalAttempts) : 0;

  const confidenceValue = confidenceToNumber(input.confidence);
  const new_confidence_sum = (base.confidence_sum || 0) + (confidenceValue ?? 0);
  const new_confidence_count = (base.confidence_count || 0) + (confidenceValue != null ? 1 : 0);

  let mistake_patterns = [...(base.mistake_patterns || [])];
  if (!passed) {
    const concept = input.missingConcept || input.concept || base.topic;
    const existing = mistake_patterns.find((m) => m.concept === concept);
    if (existing) {
      existing.count += 1;
      existing.last_at = now;
    } else {
      mistake_patterns.push({ concept, count: 1, last_at: now });
    }
    mistake_patterns = mistake_patterns.sort((a, b) => b.count - a.count).slice(0, 10);
  }

  const score_history = [
    ...(base.score_history || []),
    { date: now, score, difficulty: new_difficulty, accuracy: new_accuracy },
  ].slice(-50);

  return {
    new_difficulty,
    new_consecutive_correct,
    new_consecutive_incorrect,
    new_correct_count,
    new_incorrect_count,
    new_accuracy,
    new_mastery_score,
    direction,
    reason,
    new_attempts: totalAttempts,
    new_average_score,
    new_total_score_sum: new_score_sum,
    new_total_time_ms: new_total_time,
    new_average_time_ms: new_average_time,
    new_confidence_sum,
    new_confidence_count,
    remediation,
    mistake_patterns,
    score_history,
    last_practiced_at: now,
  };
}

export function confidenceToNumber(confidence?: ConfidenceLevel | null): number | null {
  if (confidence === 'low') return 1;
  if (confidence === 'medium') return 2;
  if (confidence === 'high') return 3;
  return null;
}

export function applyManualDifficulty(
  current: Partial<TopicMastery>,
  level: number
): TopicMastery {
  const base = emptyMastery(current, new Date().toISOString());
  const bounded = Math.max(1, Math.min(5, Math.round(level)));
  return {
    ...base,
    current_difficulty: bounded,
    consecutive_correct: 0,
    consecutive_incorrect: 0,
    remediation: base.remediation
      ? { ...base.remediation, active: false, original_difficulty: Math.min(base.remediation.original_difficulty, 5) }
      : null,
    updated_at: new Date().toISOString(),
  };
}

export function calculateStreakUpdate(
  currentStreak: number,
  longestStreak: number,
  lastActivityDateStr?: string | null,
  now: Date = new Date()
): { current_streak: number; longest_streak: number; is_new_day: boolean } {
  const today = now.toISOString().split('T')[0];

  if (!lastActivityDateStr) {
    return {
      current_streak: 1,
      longest_streak: Math.max(1, longestStreak),
      is_new_day: true,
    };
  }

  const lastDate = lastActivityDateStr.split('T')[0];
  if (lastDate === today) {
    return {
      current_streak: Math.max(1, currentStreak),
      longest_streak: Math.max(1, longestStreak, currentStreak),
      is_new_day: false,
    };
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = yesterday.toISOString().split('T')[0];

  const newCurrent = lastDate === yesterdayStr ? Math.max(1, currentStreak) + 1 : 1;

  return {
    current_streak: newCurrent,
    longest_streak: Math.max(newCurrent, longestStreak),
    is_new_day: true,
  };
}
