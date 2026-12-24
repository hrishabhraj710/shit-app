import { describe, expect, it } from 'vitest';
import { evaluateTopicPerformance, calculateStreakUpdate, applyManualDifficulty } from '../src/lib/adaptive-engine/rules';
import type { TopicMastery } from '../src/types';

function baseMastery(overrides: Partial<TopicMastery> = {}): TopicMastery {
  const now = new Date().toISOString();
  return {
    id: 't1', user_id: 'u', project_id: 'p', topic: 'React',
    current_difficulty: 1, mastery_score: 0, correct_count: 0, incorrect_count: 0,
    consecutive_correct: 0, consecutive_incorrect: 0, accuracy: 0, attempts: 0,
    average_score: 0, total_score_sum: 0, total_time_ms: 0, average_time_ms: 0,
    confidence_sum: 0, confidence_count: 0, remediation: null, mistake_patterns: [],
    score_history: [], last_practiced_at: null, updated_at: now,
    ...overrides,
  };
}
function apply(m: TopicMastery, r: ReturnType<typeof evaluateTopicPerformance>): TopicMastery {
  return { ...m,
    current_difficulty: r.new_difficulty, consecutive_correct: r.new_consecutive_correct,
    consecutive_incorrect: r.new_consecutive_incorrect, correct_count: r.new_correct_count,
    incorrect_count: r.new_incorrect_count, accuracy: r.new_accuracy, mastery_score: r.new_mastery_score,
    attempts: r.new_attempts, average_score: r.new_average_score, total_score_sum: r.new_total_score_sum,
    total_time_ms: r.new_total_time_ms, average_time_ms: r.new_average_time_ms,
    confidence_sum: r.new_confidence_sum, confidence_count: r.new_confidence_count,
    remediation: r.remediation, mistake_patterns: r.mistake_patterns, score_history: r.score_history,
    last_practiced_at: r.last_practiced_at,
  };
}

describe('adaptive engine rules', () => {
  it('starts at difficulty 1 baseline', () => {
    expect(baseMastery().current_difficulty).toBe(1);
  });

  it('promotes after 3 correct high-quality answers', () => {
    let m = baseMastery();
    m = apply(m, evaluateTopicPerformance(m, { score: 80, isCorrect: true }));
    m = apply(m, evaluateTopicPerformance(m, { score: 85, isCorrect: true }));
    const r = evaluateTopicPerformance(m, { score: 90, isCorrect: true });
    expect(r.new_difficulty).toBe(2);
    expect(r.direction).toBe('promoted');
    expect(r.new_consecutive_correct).toBe(0);
  });

  it('enters remediation after 2 low-quality incorrect answers', () => {
    let m = baseMastery({ current_difficulty: 3 });
    m = apply(m, evaluateTopicPerformance(m, { score: 20, isCorrect: false }));
    const r = evaluateTopicPerformance(m, { score: 10, isCorrect: false });
    expect(r.new_difficulty).toBe(2);
    expect(['remediated','remediation_active']).toContain(r.direction);
  });

  it('manual difficulty resets streaks', () => {
    const m = baseMastery({ consecutive_correct: 2, consecutive_incorrect: 1 });
    const next = applyManualDifficulty(m, 4);
    expect(next.current_difficulty).toBe(4);
    expect(next.consecutive_correct).toBe(0);
    expect(next.consecutive_incorrect).toBe(0);
  });

  it('streak increments on new consecutive day', () => {
    const r = calculateStreakUpdate(2, 3, '2026-04-06T00:00:00.000Z', new Date('2026-04-07T12:00:00.000Z'));
    expect(r.current_streak).toBe(3);
    expect(r.longest_streak).toBe(3);
    expect(r.is_new_day).toBe(true);
  });
});
