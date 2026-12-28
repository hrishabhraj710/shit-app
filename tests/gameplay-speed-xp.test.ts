import { describe, it, expect } from 'vitest';
import { speedBonusXp, applyGameplayAnswer, emptyGameplay } from '@/lib/adaptive-engine/gameplay';
import { DataRepository } from '@/lib/db';
import type { AnswerEvaluation, Question } from '@/types';

const q = (over: Partial<Question> = {}): Question => ({
  id:'q1', user_id:'u1', project_id:'p1', session_id:'s1', question_text:'Q', options:['A','B','C','D'],
  correct_option:'A', response_format:'multiple_choice', explanation:'e', topic:'React', difficulty:2,
  question_type:'multiple_choice', order_index:1, created_at:new Date().toISOString(), ...over
});
const ev = (score:number, correct:boolean): AnswerEvaluation => ({
  score, is_correct:correct, verdict: correct?'strong':'incorrect',
  dimension_scores:{technical_correctness:score,conceptual_understanding:score,depth:score,practical_applicability:score,quantitative_accuracy:score,reasoning_quality:score,completeness:score,clarity:score},
  correct_points:[], missing_concepts:[], incorrect_points:[], ideal_answer:'x', concept_to_revise:'', next_recommended_question:'', evaluation_source:'exact_mcq', rubric_version:'v2.0', evaluated_at:new Date().toISOString()
});

describe('speed XP bonus (MCQ only, server-validated)', () => {
  it('awards +10 for correct MCQ under 30s', () => {
    expect(speedBonusXp({ score:100, isCorrect:true, responseFormat:'multiple_choice', timeSpentMs: 12000 })).toBe(10);
  });
  it('awards +5 for correct MCQ between 30-60s', () => {
    expect(speedBonusXp({ score:100, isCorrect:true, responseFormat:'multiple_choice', timeSpentMs: 45000 })).toBe(5);
  });
  it('awards +0 for correct MCQ over 60s', () => {
    expect(speedBonusXp({ score:100, isCorrect:true, responseFormat:'multiple_choice', timeSpentMs: 61000 })).toBe(0);
  });
  it('awards +0 for incorrect answers regardless of speed', () => {
    expect(speedBonusXp({ score:0, isCorrect:false, responseFormat:'multiple_choice', timeSpentMs: 1000 })).toBe(0);
  });
  it('does not apply speed bonus to non-MCQ responses', () => {
    expect(speedBonusXp({ score:100, isCorrect:true, responseFormat:'open_text', timeSpentMs: 1000 })).toBe(0);
  });
  it('includes speed bonus in total XP and preserves base XP', () => {
    const fast = applyGameplayAnswer({ game: emptyGameplay(), projectId:'p1', conceptId:'c1', topic:'React', question:q(), evaluation:ev(100,true), difficultyAfter:2, timeSpentMs: 5000 });
    const slow = applyGameplayAnswer({ game: emptyGameplay(), projectId:'p1', conceptId:'c1', topic:'React', question:q(), evaluation:ev(100,true), difficultyAfter:2, timeSpentMs: 90000 });
    expect((fast.award.speed_bonus_xp||0)).toBe(10);
    expect((slow.award.speed_bonus_xp||0)).toBe(0);
    expect((fast.award.xp_gained||0) - (slow.award.xp_gained||0)).toBe(10);
    expect(fast.award.base_xp).toBe(slow.award.base_xp);
  });
  it('does not award speed bonus for implausibly fast clicks', () => {
    expect(speedBonusXp({ score: 100, isCorrect: true, responseFormat: 'multiple_choice', timeSpentMs: 400 })).toBe(0);
  });
});

describe('server-side timing validation', () => {
  const nowMs = Date.parse('2026-12-28T12:00:00.000Z');
  const created = '2026-12-28T11:59:40.000Z';

  it('caps reported duration to elapsed wall-clock since question was served', () => {
    expect(DataRepository.validateTimeSpentMs({
      reportedMs: 25_000,
      questionCreatedAt: created,
      priorAttempts: [],
      nowMs,
    })).toBe(22_000);
  });

  it('uses the previous attempt time as visibility lower bound', () => {
    expect(DataRepository.validateTimeSpentMs({
      reportedMs: 25_000,
      questionCreatedAt: created,
      priorAttempts: [{ answered_at: '2026-12-28T11:59:55.000Z' }],
      nowMs,
    })).toBe(7_000);
  });

  it('rejects negative and NaN durations', () => {
    expect(DataRepository.validateTimeSpentMs({ reportedMs: -500, priorAttempts: [], nowMs })).toBe(0);
    expect(DataRepository.validateTimeSpentMs({ reportedMs: Number.NaN, priorAttempts: [], nowMs })).toBe(0);
  });
});
