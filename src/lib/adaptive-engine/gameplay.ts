/**
 * SH!T 2.0 — deterministic competitive gameplay & concept-specific mastery.
 *
 * AI evaluates understanding; this module alone decides XP, streaks, levels,
 * achievements, confidence, mastery states and per-concept difficulty.
 * No randomness, no paid services, no global downgrade after one mistake.
 */
import type {
  AnswerEvaluation,
  ConceptProgress,
  GameplayAward,
  GameplayState,
  MasteryState,
  Question,
} from '@/types';

export const ACHIEVEMENTS: Record<string, { title: string; description: string }> = {
  first_perfect_run: { title: 'First Perfect Run', description: 'Complete a challenge with every answer correct.' },
  five_in_a_row: { title: 'Five Correct in a Row', description: 'Reach a 5-answer correct streak.' },
  concept_conqueror: { title: 'Concept Conqueror', description: 'Master a concept with sustained evidence.' },
  analytical_thinker: { title: 'Analytical Thinker', description: 'Answer an Analytical-level challenge correctly.' },
  challenger_unlocked: { title: 'Challenger Unlocked', description: 'Reach Challenger level on a concept.' },
  expert_unlocked: { title: 'Expert Unlocked', description: 'Reach Expert level on a concept.' },
  gap_recovered: { title: 'Gap Recovered', description: 'Answer correctly after targeted remediation.' },
  mcq_sharp_shooter: { title: 'Sharp Shooter', description: 'Reach 85% accuracy across at least 10 challenges.' },
};

export const XP_PER_LEVEL = 400;
export const CORRECT_THRESHOLD = 65;
export const PARTIAL_THRESHOLD = 45;
export const MASTERY_MIN_ATTEMPTS = 4;
export const MASTERY_MIN_CONFIDENCE = 82;

export function emptyGameplay(now = new Date().toISOString()): GameplayState {
  return {
    xp_total: 0,
    xp_by_project: {},
    correct_answer_streak: 0,
    best_correct_answer_streak: 0,
    level: 1,
    achievements: [],
    concepts: {},
    updated_at: now,
  };
}

export function normalizeGameplay(raw: GameplayState | null | undefined, now = new Date().toISOString()): GameplayState {
  const base = emptyGameplay(now);
  if (!raw || typeof raw !== 'object') return base;
  return {
    xp_total: Number.isFinite(raw.xp_total) ? Math.max(0, Math.round(raw.xp_total)) : 0,
    xp_by_project: raw.xp_by_project && typeof raw.xp_by_project === 'object' ? { ...raw.xp_by_project } : {},
    correct_answer_streak: Math.max(0, Math.round(raw.correct_answer_streak || 0)),
    best_correct_answer_streak: Math.max(0, Math.round(raw.best_correct_answer_streak || 0)),
    level: Math.max(1, Math.min(20, Math.round(raw.level || 1))),
    achievements: Array.isArray(raw.achievements) ? [...new Set(raw.achievements.filter((a): a is string => typeof a === 'string'))] : [],
    concepts: raw.concepts && typeof raw.concepts === 'object' ? { ...raw.concepts } : {},
    updated_at: raw.updated_at || now,
  };
}

export function masteryStateFromProgress(progress?: Partial<ConceptProgress> | null): MasteryState {
  if (!progress || !progress.attempts || progress.attempts < 2) return 'unseen';
  const confidence = progress.confidence || 0;
  const accuracy = progress.attempts > 0 ? (progress.correct || 0) / progress.attempts : 0;
  const streak = progress.streak || 0;
  const difficulty = progress.difficulty || 1;
  if (progress.attempts >= MASTERY_MIN_ATTEMPTS && confidence >= MASTERY_MIN_CONFIDENCE && streak >= 3 && accuracy >= 0.8 && difficulty >= 3) {
    return 'mastered';
  }
  if (progress.attempts >= 3 && confidence >= 72 && accuracy >= 0.7 && streak >= 2) return 'proficient';
  if (confidence >= 55 && accuracy >= 0.5) return 'developing';
  return 'learning';
}

export function classifyMisconception(evaluation: AnswerEvaluation, question: Question): string {
  const text = [evaluation.concept_to_revise, ...(evaluation.missing_concepts || []), ...(evaluation.incorrect_points || [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  if (/calculat|numeric|percent|metric|throughput|latency|number|formula|quantit|cost|stock/.test(text) || question.response_format === 'numerical') {
    return 'quantitative_reasoning';
  }
  if (/trade-?off|alternative|scal|architect|constraint|optimiz/.test(text) || question.difficulty >= 4) {
    return 'tradeoff_judgment';
  }
  if (/fail|error|debug|bottleneck|root cause|incident/.test(text)) return 'failure_diagnosis';
  if (/implement|apply|use|setup|configuration|workflow/.test(text)) return 'application_gap';
  if (evaluation.score >= PARTIAL_THRESHOLD && evaluation.score < CORRECT_THRESHOLD) return 'incomplete_explanation';
  return 'foundation_definition';
}

export interface GameplayInput {
  game: GameplayState;
  projectId: string;
  conceptId: string;
  topic: string;
  question: Question;
  evaluation: AnswerEvaluation;
  difficultyAfter: number;
  /** Client-measured; used only for a small speed bonus on correct MCQs. */
  timeSpentMs?: number;
  now?: string;
}

export function speedBonusXp(params: { score: number; isCorrect: boolean; responseFormat?: string; timeSpentMs?: number }): number {
  if (!params.isCorrect) return 0;
  if (params.responseFormat !== 'multiple_choice') return 0;
  const ms = typeof params.timeSpentMs === 'number' ? params.timeSpentMs : NaN;
  if (!Number.isFinite(ms) || ms < 0) return 0;
  // Anti-farm guard: implausibly fast submissions do not receive speed bonus.
  if (ms < 2000) return 0;
  // Competitive speed bonus (MCQ only). Accuracy remains primary.
  if (ms <= 30_000) return 10;
  if (ms <= 60_000) return 5;
  return 0;
}

function xpForAnswer(score: number, difficulty: number, isCorrect: boolean, isPartial: boolean, wasRemediation: boolean, responseFormat?: string, timeSpentMs?: number): number {
  if (!isCorrect) {
    // Reward genuine effort / partial credit and recovering from a gap, never random clicking.
    return isPartial ? Math.round(score * 0.35) : wasRemediation ? 0 : 5;
  }
  // Base correct XP (kept deterministic). MCQ speed bonus adjusts effective reward: <=30s => +10, 30-60s => +5, >60s => +0.
  const base = 30 + Math.round(score * 0.4);
  const difficultyBonus = (difficulty - 1) * 12;
  const recoveryBonus = wasRemediation ? 20 : 0;
  const speed = speedBonusXp({ score, isCorrect, responseFormat, timeSpentMs });
  return base + difficultyBonus + recoveryBonus + speed;
}

function updateStreak(current: number, best: number, isCorrect: boolean): { current: number; best: number } {
  if (isCorrect) {
    const next = current + 1;
    return { current: next, best: Math.max(best, next) };
  }
  // A single mistake must not erase meaningful progress: keep half of a long streak.
  const preserved = current >= 5 ? Math.floor(current / 2) : 0;
  return { current: preserved, best };
}

function unlockAchievements(params: {
  game: GameplayState;
  score: number;
  isCorrect: boolean;
  difficulty: number;
  streak: number;
  masteryState: MasteryState;
  sessionTotal: number;
  sessionCorrect: number;
  sessionComplete: boolean;
  wasRemediation: boolean;
  historyCorrect: number;
  historyTotal: number;
}): string[] {
  const unlocked: string[] = [];
  const add = (key: string, condition: boolean) => {
    if (condition && !params.game.achievements.includes(key)) unlocked.push(key);
  };
  add('five_in_a_row', params.streak >= 5);
  add('concept_conqueror', params.masteryState === 'mastered');
  add('analytical_thinker', params.isCorrect && params.difficulty >= 3);
  add('challenger_unlocked', params.difficulty >= 4);
  add('expert_unlocked', params.difficulty >= 5);
  add('gap_recovered', params.isCorrect && params.wasRemediation);
  add('first_perfect_run', params.sessionComplete && params.sessionTotal >= 5 && params.sessionCorrect === params.sessionTotal);
  add('mcq_sharp_shooter', params.historyTotal >= 10 && params.historyCorrect / params.historyTotal >= 0.85);
  return unlocked;
}

/** Pure, deterministic gameplay update: XP, streak, level, concept confidence & mastery state. */
export function applyGameplayAnswer(input: GameplayInput, context?: { sessionTotal?: number; sessionCorrect?: number; sessionComplete?: boolean; historyCorrect?: number; historyTotal?: number }): { game: GameplayState; award: GameplayAward } {
  const now = input.now || new Date().toISOString();
  const game = normalizeGameplay(input.game, now);
  const key = input.conceptId || `topic:${input.topic.toLowerCase()}`;
  const previous: ConceptProgress = game.concepts[key] || {
    confidence: 0,
    state: 'unseen',
    difficulty: Math.max(1, Math.min(5, input.question.difficulty)),
    streak: 0,
    attempts: 0,
    correct: 0,
    score_sum: 0,
    last_at: now,
  };

  const score = Math.max(0, Math.min(100, Math.round(input.evaluation.score)));
  const isCorrect = input.evaluation.is_correct || score >= CORRECT_THRESHOLD;
  const isPartial = !isCorrect && score >= PARTIAL_THRESHOLD;
  const wasRemediation = Boolean(input.question.is_remediation || (input.question.follow_up_depth || 0) > 0);
  const misconception = isCorrect ? '' : classifyMisconception(input.evaluation, input.question);

  // Confidence is smoothed (EWMA-like) so a single lucky guess never marks mastery.
  const nextAttempts = previous.attempts + 1;
  const learningRate = nextAttempts <= 2 ? 0.5 : 0.25;
  const nextConfidence = Math.max(0, Math.min(100, Math.round(previous.confidence * (1 - learningRate) + score * learningRate)));
  const nextStreak = isCorrect ? previous.streak + 1 : 0;
  let nextDifficulty = previous.difficulty;
  let direction: GameplayAward['direction'] = 'maintain';
  let reason = 'Holding steady while collecting more evidence on this concept.';

  if (isCorrect) {
    if (wasRemediation) {
      direction = 'recover';
      // Return toward (not beyond) the pre-remediation difficulty after a successful repair.
      nextDifficulty = Math.min(5, Math.max(1, Math.max(previous.difficulty, input.question.difficulty + 1)));
      reason = 'Gap repaired. Restoring difficulty for this concept only.';
    } else if (nextStreak >= 2 && (previous.confidence >= 45 || nextConfidence >= 60)) {
      direction = 'promote';
      nextDifficulty = Math.min(5, Math.max(previous.difficulty, input.difficultyAfter, previous.difficulty + 1));
      reason = `Consistent mastery: advancing ${input.topic} to level ${nextDifficulty}.`;
    } else {
      direction = 'maintain';
      nextDifficulty = Math.max(previous.difficulty, Math.min(5, input.difficultyAfter));
      reason = 'Correct answer confirmed; one more strong response unlocks the next level.';
    }
  } else if (score < PARTIAL_THRESHOLD || previous.confidence < 50) {
    direction = 'remediate';
    // Temporarily reduce difficulty for THIS concept only; never downgrade the whole learner.
    nextDifficulty = Math.max(1, Math.min(previous.difficulty, input.question.difficulty) - 1);
    reason = `${misconception.replaceAll('_', ' ')} detected. One easier ${input.topic} challenge will repair the gap before rotating on.`;
  } else {
    direction = 'maintain';
    nextDifficulty = Math.max(1, Math.min(previous.difficulty, input.question.difficulty));
    reason = `Partial credit: ${misconception.replaceAll('_', ' ')}. One focused check will reinforce the missing point.`;
  }

  const nextProgress: ConceptProgress = {
    confidence: nextConfidence,
    state: 'unseen',
    difficulty: nextDifficulty,
    streak: nextStreak,
    attempts: nextAttempts,
    correct: previous.correct + (isCorrect ? 1 : 0),
    score_sum: previous.score_sum + score,
    last_at: now,
  };
  nextProgress.state = masteryStateFromProgress(nextProgress);

  const speedBonus = speedBonusXp({ score, isCorrect, responseFormat: input.question.response_format, timeSpentMs: input.timeSpentMs });
  const baseDifficultyXp = (() => {
    if (!isCorrect) return isPartial ? Math.round(score * 0.35) : wasRemediation ? 0 : 5;
    const base = 30 + Math.round(score * 0.4);
    const difficultyBonus = (input.question.difficulty - 1) * 12;
    const recoveryBonus = wasRemediation ? 20 : 0;
    return base + difficultyBonus + recoveryBonus;
  })();
  const xpGained = baseDifficultyXp + speedBonus;
  const xpTotal = game.xp_total + xpGained;
  const level = Math.max(1, Math.floor(xpTotal / XP_PER_LEVEL) + 1);
  const streakUpdate = updateStreak(game.correct_answer_streak, game.best_correct_answer_streak, isCorrect);

  const updatedGame: GameplayState = {
    ...game,
    xp_total: xpTotal,
    xp_by_project: { ...game.xp_by_project, [input.projectId]: (game.xp_by_project[input.projectId] || 0) + xpGained },
    correct_answer_streak: streakUpdate.current,
    best_correct_answer_streak: streakUpdate.best,
    level,
    concepts: { ...game.concepts, [key]: nextProgress },
    updated_at: now,
  };

  const historyCorrect = context?.historyCorrect ?? (isCorrect ? 1 : 0);
  const historyTotal = context?.historyTotal ?? 1;
  const achievementsUnlocked = unlockAchievements({
    game,
    score,
    isCorrect,
    difficulty: input.difficultyAfter,
    streak: streakUpdate.current,
    masteryState: nextProgress.state,
    sessionTotal: context?.sessionTotal || 0,
    sessionCorrect: context?.sessionCorrect || 0,
    sessionComplete: Boolean(context?.sessionComplete),
    wasRemediation,
    historyCorrect,
    historyTotal,
  });
  updatedGame.achievements = [...game.achievements, ...achievementsUnlocked];

  const remediationNeeded = !isCorrect && !wasRemediation;
  const award: GameplayAward = {
    xp_gained: xpGained,
    xp_total: xpTotal,
    level,
    correct_answer_streak: streakUpdate.current,
    best_correct_answer_streak: streakUpdate.best,
    mastery_state: nextProgress.state,
    concept_confidence: nextConfidence,
    concept_difficulty: nextDifficulty,
    achievements_unlocked: achievementsUnlocked,
    misconception,
    remediation_needed: remediationNeeded,
    direction,
    reason,
    base_xp: baseDifficultyXp,
    speed_bonus_xp: speedBonus,
    response_time_ms: typeof input.timeSpentMs === 'number' ? Math.max(0, Math.round(input.timeSpentMs)) : undefined,
  };
  return { game: updatedGame, award };
}

/** Deterministic recommendation for the learner's next challenge. */
export function recommendNextChallenge(game: GameplayState, projectTitle?: string): string | null {
  const entries = Object.entries(game.concepts || {});
  if (entries.length === 0) return null;
  const weakest = entries
    .sort((a, b) => a[1].confidence - b[1].confidence || a[1].attempts - b[1].attempts)[0];
  const conceptName = weakest[1].state === 'unseen' ? 'new concepts' : weakest[0].replace(/^topic:/, '');
  const targetLevel = Math.min(5, Math.max(1, weakest[1].difficulty));
  const base = projectTitle ? `Targeted ${projectTitle} challenge` : 'Targeted challenge';
  return `${base}: level ${targetLevel} on ${conceptName}`;
}
